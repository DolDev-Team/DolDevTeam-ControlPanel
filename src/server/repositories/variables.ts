import 'server-only'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { EnvEntry } from '~/lib/variables'
import { isDbError } from '../db/errors'
import type { Database, Row } from '../db/types'
import { decryptSecret, encryptSecret } from '../secrets'
import { hintOf } from './settings'
import {
  RepositoryError,
  conflict,
  nextTimestamp,
  notFound,
  parseRows,
} from './shared'
import type { Actor } from './shared'

/**
 * The variables of a project. Every value is encrypted, secret or not; the difference is
 * only whether the browser may see it again.
 */

const COLUMNS = [
  'id',
  'project_id',
  'environment_id',
  'name',
  'value',
  'hint',
  'is_secret',
  'note',
  'updated_at',
  'updated_by',
]

/** How many rows an import writes at once */
const IMPORT_BATCH = 10

const variableRow = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  /** null is shared by every environment */
  environmentId: z.string().nullable(),
  name: z.string().min(1),
  /** null for a secret, always, and for a value that cannot be read any more */
  value: z.string().nullable(),
  hint: z.string(),
  isSecret: z.boolean(),
  /** False when the key it was encrypted with is gone, so it has to be typed again */
  isReadable: z.boolean(),
  note: z.string().nullable(),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
})

/** A variable as the browser may see it */
export type Variable = z.output<typeof variableRow>

/** Binds an encrypted value to its own row */
const contextOf = (id: unknown) => `variable:${String(id)}`

/** The stored value, or null when it cannot be read. Must not leave the server */
function readValue(row: Row): string | null {
  return typeof row.value === 'string'
    ? decryptSecret(row.value, contextOf(row.id))
    : null
}

function parseVariable(row: Row) {
  const value = readValue(row)
  return variableRow.safeParse({
    id: row.id,
    projectId: row.project_id,
    environmentId: row.environment_id,
    name: row.name,
    // Anything but a plain "not secret" hides it
    value: row.is_secret === false ? value : null,
    hint: row.hint,
    isSecret: row.is_secret,
    isReadable: value !== null,
    note: row.note,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  })
}

/** The columns a value fills. The end of a key or of a file says nothing, so no hint */
function valueColumns(id: string, value: string): Row {
  return {
    value: encryptSecret(value, contextOf(id)),
    hint: value.includes('\n') ? '…' : hintOf(value),
  }
}

/** Every variable of a project by name, without the value of any secret */
export async function listVariables(
  db: Database,
  projectId: string
): Promise<Variable[]> {
  const rows = await db.select('variables', {
    columns: COLUMNS,
    where: { project_id: projectId },
    orderBy: [{ column: 'name' }],
  })
  return parseRows('variables', rows, parseVariable).rows
}

export async function findVariable(
  db: Database,
  projectId: string,
  id: string
): Promise<Variable> {
  const rows = await db.select('variables', {
    columns: COLUMNS,
    where: { id, project_id: projectId },
    limit: 1,
  })
  const [variable] = parseRows('variables', rows, parseVariable).rows
  if (!variable) throw notFound()
  return variable
}

/** The database only knows that an environment exists, not that it is this project's */
async function assertEnvironment(
  db: Database,
  projectId: string,
  environmentId: string | null
): Promise<void> {
  if (environmentId === null) return
  const found = await db.count('environments', {
    id: environmentId,
    project_id: projectId,
  })
  if (found === 0) {
    const message = 'Môi trường này không còn'
    throw new RepositoryError('invalid', message, {
      fieldErrors: { environmentId: [message] },
    })
  }
}

/** Runs a write, and says which name is taken instead of a bare database code */
async function writeNamed(write: () => Promise<Row[]>): Promise<Row[]> {
  try {
    return await write()
  } catch (error) {
    if (isDbError(error) && error.code === 'unique_violation') {
      const message = 'Tên này đã có ở cùng nơi'
      throw new RepositoryError('name_taken', message, {
        fieldErrors: { name: [message] },
      })
    }
    throw error
  }
}

/** The answer to a failed compare-and-set: says who got there first */
async function changedSince(db: Database, id: string): Promise<Error> {
  const [current] = await db.select('variables', {
    columns: ['updated_at', 'updated_by'],
    where: { id },
    limit: 1,
  })
  return current ? conflict(current.updated_at, current.updated_by) : notFound()
}

export interface NewVariable {
  environmentId: string | null
  name: string
  value: string
  isSecret: boolean
  note?: string | null
}

function newRow(
  projectId: string,
  input: NewVariable,
  actor: Actor,
  now: string
): Row {
  const id = randomUUID()
  return {
    id,
    project_id: projectId,
    environment_id: input.environmentId,
    name: input.name,
    is_secret: input.isSecret,
    note: input.note || null,
    created_at: now,
    updated_at: now,
    updated_by: actor.name,
    ...valueColumns(id, input.value),
  }
}

export async function createVariable(
  db: Database,
  projectId: string,
  input: NewVariable,
  actor: Actor
): Promise<Variable> {
  await assertEnvironment(db, projectId, input.environmentId)
  const row = newRow(projectId, input, actor, new Date().toISOString())
  const [created] = await writeNamed(() =>
    db.insert('variables', [row], { returning: COLUMNS })
  )
  return variableRow.parse(parseVariable(created).data)
}

export interface VariableChanges {
  name: string
  /** Empty keeps the stored one */
  value: string
  isSecret: boolean
  note?: string | null
}

/**
 * Changes a variable. One that stops being secret needs its value typed again: otherwise
 * whoever may edit could switch the mark off and read what was promised to stay hidden.
 */
export async function updateVariable(
  db: Database,
  current: Variable,
  changes: VariableChanges,
  { actor, expectedUpdatedAt }: { actor: Actor; expectedUpdatedAt: string }
): Promise<Variable> {
  if (current.isSecret && !changes.isSecret && !changes.value) {
    const message = 'Muốn bỏ chế độ bí mật, hãy nhập lại giá trị'
    throw new RepositoryError('invalid', message, {
      fieldErrors: { value: [message] },
    })
  }
  const [row] = await writeNamed(() =>
    db.update(
      'variables',
      {
        id: current.id,
        project_id: current.projectId,
        updated_at: expectedUpdatedAt,
        // What the check above relied on must still be true when this is written
        is_secret: current.isSecret,
      },
      {
        name: changes.name,
        is_secret: changes.isSecret,
        note: changes.note || null,
        updated_at: nextTimestamp(expectedUpdatedAt),
        updated_by: actor.name,
        ...(changes.value ? valueColumns(current.id, changes.value) : {}),
      },
      { returning: COLUMNS }
    )
  )
  if (!row) throw await changedSince(db, current.id)
  return variableRow.parse(parseVariable(row).data)
}

export async function deleteVariable(
  db: Database,
  projectId: string,
  id: string
): Promise<void> {
  const deleted = await db.delete('variables', { id, project_id: projectId })
  if (deleted === 0) throw notFound()
}

/** What an import did, by name only */
export interface ImportResult {
  added: string[]
  changed: string[]
  unchanged: string[]
  /** Names with nothing after `=`: an example file must not wipe real values */
  skipped: string[]
}

/**
 * Saves many variables of one place at once. Names already there get the new value and
 * keep their note and whether they are secret. Safe to run again after a failure: what
 * was saved is then found unchanged.
 */
export async function importVariables(
  db: Database,
  projectId: string,
  environmentId: string | null,
  entries: EnvEntry[],
  { isSecret, actor }: { isSecret: boolean; actor: Actor }
): Promise<ImportResult> {
  await assertEnvironment(db, projectId, environmentId)
  const stored = new Map(
    (
      await db.select('variables', {
        columns: COLUMNS,
        where: { project_id: projectId, environment_id: environmentId },
      })
    ).map((row) => [String(row.name), row])
  )
  const result: ImportResult = {
    added: [],
    changed: [],
    unchanged: [],
    skipped: [],
  }
  const now = new Date().toISOString()
  const added: Row[] = []
  const changed: { row: Row; value: string }[] = []
  for (const { name, value } of entries) {
    const row = stored.get(name)
    if (!value) {
      result.skipped.push(name)
    } else if (!row) {
      result.added.push(name)
      added.push(
        newRow(projectId, { environmentId, name, value, isSecret }, actor, now)
      )
    } else if (readValue(row) === value) {
      result.unchanged.push(name)
    } else {
      result.changed.push(name)
      changed.push({ row, value })
    }
  }

  if (added.length > 0) {
    await writeNamed(() => db.insert('variables', added, { returning: ['id'] }))
  }
  for (let start = 0; start < changed.length; start += IMPORT_BATCH) {
    await Promise.all(
      changed.slice(start, start + IMPORT_BATCH).map(async ({ row, value }) => {
        const id = String(row.id)
        const [saved] = await db.update(
          'variables',
          { id, updated_at: String(row.updated_at) },
          {
            updated_at: nextTimestamp(row.updated_at),
            updated_by: actor.name,
            ...valueColumns(id, value),
          },
          { returning: ['id'] }
        )
        if (!saved) throw await changedSince(db, id)
      })
    )
  }
  return result
}

export interface ResolvedVariables {
  /** By name, sorted. Real values: only for whoever proved to be the build machine */
  values: Record<string, string>
  /** Names whose value cannot be read. A build must stop rather than go without them */
  unreadable: string[]
}

/**
 * What a build for one environment gets: the shared variables, with the environment's own
 * winning. One of its own that cannot be read never falls back to the shared one, which
 * would be a different value under the same name.
 */
export async function resolveVariables(
  db: Database,
  projectId: string,
  environmentId: string
): Promise<ResolvedVariables> {
  const [shared, own] = await Promise.all(
    [null, environmentId].map((environment) =>
      db.select('variables', {
        columns: ['id', 'name', 'value'],
        where: { project_id: projectId, environment_id: environment },
      })
    )
  )
  const merged = new Map(
    [...shared, ...own].map((row) => [String(row.name), readValue(row)])
  )
  const sorted = [...merged].sort(([a], [b]) => (a < b ? -1 : 1))
  return {
    // fromEntries, because a name may be anything a variable can be, even __proto__
    values: Object.fromEntries(
      sorted.filter((entry): entry is [string, string] => entry[1] !== null)
    ),
    unreadable: sorted.flatMap(([name, value]) =>
      value === null ? [name] : []
    ),
  }
}
