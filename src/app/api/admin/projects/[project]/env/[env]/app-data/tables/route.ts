import { randomUUID } from 'node:crypto'
import type { ContentObject } from '~/lib/content-fields'
import { can } from '~/lib/permissions'
import {
  buildCreateTableSql,
  createTableSchema,
  toDeclaration,
} from '~/lib/table-builder'
import type { NewTable } from '~/lib/table-builder'
import { appData, tablesDocument } from '~/modules/app-data/manifest'
import { rowsOf } from '~/modules/makers'
import type { DocumentDef } from '~/modules/types'
import { appRoute } from '~/server/app-backend/route'
import { openAppSql } from '~/server/app-backend/sql'
import type { Database } from '~/server/db/types'
import { ApiError, forbiddenError, respond } from '~/server/http'
import {
  getDocument,
  publishDraft,
  saveDraft,
} from '~/server/repositories/documents'
import type { DocumentAddress } from '~/server/repositories/documents'
import { isRepositoryError } from '~/server/repositories/shared'
import type { Actor } from '~/server/repositories/shared'

export const dynamic = 'force-dynamic'

/** Someone may publish the declaration at the same moment. Then it is read again */
const ATTEMPTS = 3

/** Where the new table stands in the module's declaration */
interface Declared {
  /** The version it was published as, or null when that did not work */
  number: number | null
  /** False when changes nobody had published yet could not be put back */
  keptDraft: boolean
}

const hasTable = (value: ContentObject, name: string) =>
  rowsOf(value, 'tables').some((row) => row.name === name)

/** A declaration with one more table, unless it already has one of that name */
function withTable(value: unknown, row: ContentObject): ContentObject {
  const current = tablesDocument.read(value)
  if (hasTable(current, String(row.name))) return current
  return tablesDocument.read({
    ...current,
    tables: [...rowsOf(current, 'tables'), row],
  })
}

/**
 * Refuses before any SQL runs what could not be declared afterwards: a table nobody can
 * open from here would be left behind in the app's database.
 */
async function assertDeclarable(
  db: Database,
  address: DocumentAddress,
  row: ContentObject
): Promise<void> {
  const { published } = await getDocument(db, address)
  if (hasTable(tablesDocument.read(published), String(row.name))) {
    throw new ApiError(
      409,
      'already_declared',
      'Bảng này đã có trong Khai báo bảng, hãy chọn tên khác'
    )
  }
  if (!tablesDocument.schema.safeParse(withTable(published, row)).success) {
    throw new ApiError(
      409,
      'declaration_invalid',
      'Khai báo bảng đang có chỗ chưa hợp lệ hoặc đã đủ số bảng. Hãy sửa ở đó trước, rồi tạo bảng này'
    )
  }
}

/** Puts back the draft that publishing replaced, with the new table in it */
async function restoreDraft(
  db: Database,
  address: DocumentAddress,
  draft: ContentObject,
  write: { actor: Actor; expectedUpdatedAt: string | null }
): Promise<boolean> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    try {
      await saveDraft(db, address, draft, write)
      return true
    } catch (error) {
      // A conflict is someone's newer draft, which is not ours to replace
      if (isRepositoryError(error)) return false
    }
  }
  return false
}

/**
 * Adds the table to what is published. Changes somebody left in the draft are theirs to
 * publish: they stay a draft.
 */
async function declareTable(
  db: Database,
  address: DocumentAddress,
  actor: Actor,
  row: ContentObject
): Promise<Declared> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const found = await getDocument(db, address)
      const next = withTable(found.published, row)
      const state =
        found.id === null
          ? await saveDraft(db, address, next, {
              actor,
              expectedUpdatedAt: null,
            })
          : found
      const published = await publishDraft(
        db,
        address,
        { ...state, draft: next, hasChanges: true },
        {
          actor,
          expectedUpdatedAt: state.updatedAt ?? '',
          note: `Tạo bảng ${String(row.name)}`,
        }
      )
      const keptDraft =
        !found.hasChanges ||
        (await restoreDraft(db, address, withTable(found.draft, row), {
          actor,
          expectedUpdatedAt: published.updatedAt,
        }))
      return { number: published.publishedNumber, keptDraft }
    } catch (error) {
      const isRace = isRepositoryError(error) && error.code === 'conflict'
      if (!isRace || attempt === ATTEMPTS) throw error
    }
  }
}

/** What the log keeps of a table: its shape, never a default someone typed */
const shapeOf = ({ access, columns }: NewTable) => ({
  access,
  columns: columns.map(({ name, kind }) => `${name}: ${kind}`),
})

/** Makes a table in the app's own database, then opens it in Dữ liệu app */
export const POST = appRoute(
  {
    module: appData.id,
    action: 'data',
    schema: createTableSchema,
    stepUp: true,
  },
  async ({ backend, body, db, admin, project, environment, auditApp }) => {
    // It ends with a published declaration, so it takes the right to publish one
    const target = { projectId: project.id, layer: 'base' as const }
    if (!can(admin.access, `${appData.id}.publish`, target)) {
      throw forbiddenError()
    }
    const { table } = body
    const runAppSql = await openAppSql(db, backend)
    const address: DocumentAddress = {
      projectId: project.id,
      environmentId: environment.id,
      module: appData.id,
      definition: tablesDocument as unknown as DocumentDef,
    }
    const row = toDeclaration(randomUUID(), table)
    await assertDeclarable(db, address, row)
    await runAppSql(buildCreateTableSql(table))

    // The table exists from here on: whatever happens next, the log has to say so
    let declared: Declared = { number: null, keptDraft: true }
    try {
      declared = await declareTable(db, address, admin, row)
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(
        `Created a table but could not declare it (${
          (error as Error)?.name ?? 'unknown'
        })`
      )
    }
    await auditApp({
      action: 'app_table.create',
      entityType: 'app_table',
      entityId: table.name,
      entityLabel: table.label || table.name,
      after: { ...shapeOf(table), declaredAs: declared.number },
    })
    return respond(
      {
        name: table.name,
        declared: declared.number !== null,
        keptDraft: declared.keptDraft,
      },
      { status: 201 }
    )
  }
)
