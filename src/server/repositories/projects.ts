import 'server-only'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { fold } from '~/lib/fold'
import { PLATFORMS, sortPlatforms } from '~/lib/platforms'
import type {
  EnvironmentInput,
  NewProject,
  PlatformInput,
} from '~/lib/project-schema'
import { isDbError } from '../db/errors'
import type { Database, Row } from '../db/types'
import { buildClientKey } from './client-keys'
import {
  RepositoryError,
  conflictOrMissing,
  nextTimestamp,
  notFound,
  parseRows,
} from './shared'
import type { Actor } from './shared'

const projectRow = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable(),
  iconUrl: z.string().nullable(),
  modules: z.array(z.string()),
  isArchived: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
})

export type Project = z.output<typeof projectRow>

function parseProject(row: Row) {
  return projectRow.safeParse({
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    iconUrl: row.icon_url,
    modules: row.modules,
    isArchived: row.is_archived,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  })
}

const platformRow = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  platform: z.enum(PLATFORMS),
  identifier: z.string().nullable(),
  storeUrl: z.string().nullable(),
})

export type ProjectPlatform = z.output<typeof platformRow>

function parsePlatform(row: Row) {
  return platformRow.safeParse({
    id: row.id,
    projectId: row.project_id,
    platform: row.platform,
    identifier: row.identifier,
    storeUrl: row.store_url,
  })
}

const environmentRow = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  key: z.string().min(1),
  name: z.string().min(1),
  isProtected: z.boolean(),
  sortOrder: z.number().int(),
  updatedAt: z.string(),
})

export type Environment = z.output<typeof environmentRow>

function parseEnvironment(row: Row) {
  return environmentRow.safeParse({
    id: row.id,
    projectId: row.project_id,
    key: row.key,
    name: row.name,
    isProtected: row.is_protected,
    sortOrder: row.sort_order,
    updatedAt: row.updated_at,
  })
}

/** Every project by name, archived ones last */
export async function listProjects(db: Database): Promise<Project[]> {
  const { rows } = parseRows(
    'projects',
    await db.select('projects'),
    parseProject
  )
  return rows.sort(
    (a, b) =>
      Number(a.isArchived) - Number(b.isArchived) ||
      fold(a.name).localeCompare(fold(b.name))
  )
}

export async function findProject(
  db: Database,
  slug: string
): Promise<Project | null> {
  const rows = await db.select('projects', { where: { slug }, limit: 1 })
  return parseRows('projects', rows, parseProject).rows[0] ?? null
}

export async function listPlatforms(
  db: Database,
  projectId?: string
): Promise<ProjectPlatform[]> {
  const rows = await db.select('project_platforms', {
    where: projectId ? { project_id: projectId } : undefined,
  })
  return sortPlatforms(parseRows('project_platforms', rows, parsePlatform).rows)
}

export async function listEnvironments(
  db: Database,
  projectId?: string
): Promise<Environment[]> {
  const rows = await db.select('environments', {
    where: projectId ? { project_id: projectId } : undefined,
    orderBy: [{ column: 'sort_order' }, { column: 'created_at' }],
  })
  return parseRows('environments', rows, parseEnvironment).rows
}

function environmentValues(
  projectId: string,
  input: EnvironmentInput,
  sortOrder: number,
  now: string
): Row {
  return {
    id: randomUUID(),
    project_id: projectId,
    key: input.key,
    name: input.name,
    is_protected: input.isProtected,
    sort_order: sortOrder,
    created_at: now,
    updated_at: now,
  }
}

function platformValues(
  projectId: string,
  input: PlatformInput,
  now: string
): Row {
  return {
    id: randomUUID(),
    project_id: projectId,
    platform: input.platform,
    identifier: input.identifier || null,
    store_url: input.storeUrl || null,
    created_at: now,
    updated_at: now,
  }
}

/**
 * Creates a project with its platforms, its environments and a public key for each
 * environment, all in one step: a half-made project cannot exist.
 */
export async function createProject(
  db: Database,
  input: NewProject,
  actor: Actor
): Promise<Project> {
  const now = new Date().toISOString()
  const id = randomUUID()
  const environments = input.environments.map((environment, index) =>
    environmentValues(id, environment, index, now)
  )
  try {
    await db.call('create_project', {
      project: {
        id,
        slug: input.slug,
        name: input.name,
        description: input.description || null,
        icon_url: input.iconUrl || null,
        modules: input.modules,
        is_archived: false,
        created_at: now,
        updated_at: now,
        updated_by: actor.name,
      },
      platforms: input.platforms.map((row) => platformValues(id, row, now)),
      environments,
      client_keys: environments.map(
        (environment) =>
          buildClientKey(
            {
              projectId: id,
              environmentId: String(environment.id),
              kind: 'public',
              name: 'Khoá của app',
            },
            actor,
            now
          ).row
      ),
    })
  } catch (error) {
    if (
      isDbError(error) &&
      error.code === 'unique_violation' &&
      error.constraint === 'cp_projects_slug_key'
    ) {
      throw new RepositoryError('slug_taken', 'Mã này đã có project dùng', {
        fieldErrors: { slug: ['Mã này đã có project dùng'] },
      })
    }
    throw error
  }
  const created = await findProject(db, input.slug)
  if (!created) throw notFound()
  return created
}

export interface ProjectChanges {
  name?: string
  description?: string | null
  iconUrl?: string | null
  modules?: string[]
  isArchived?: boolean
}

interface ProjectWrite {
  actor: Actor
  expectedUpdatedAt: string
}

/** Changes a project. The slug is not among the changes: shipped apps remember it */
export async function updateProject(
  db: Database,
  id: string,
  changes: ProjectChanges,
  { actor, expectedUpdatedAt }: ProjectWrite
): Promise<Project> {
  const [row] = await db.update(
    'projects',
    { id, updated_at: expectedUpdatedAt },
    {
      name: changes.name,
      description:
        changes.description === undefined
          ? undefined
          : changes.description || null,
      icon_url:
        changes.iconUrl === undefined ? undefined : changes.iconUrl || null,
      modules: changes.modules,
      is_archived: changes.isArchived,
      updated_at: nextTimestamp(expectedUpdatedAt),
      updated_by: actor.name,
    }
  )
  if (!row) throw await conflictOrMissing(db, 'projects', { id })
  return projectRow.parse(parseProject(row).data)
}

/**
 * Makes a project's platforms exactly these. The project's own stamp moves first, so
 * of two people saving at once the second is told. Values a module keeps for a
 * platform that goes are left alone: choosing it again brings them back.
 */
export async function setPlatforms(
  db: Database,
  project: Project,
  platforms: PlatformInput[],
  write: ProjectWrite
): Promise<{ project: Project; platforms: ProjectPlatform[] }> {
  const updated = await updateProject(db, project.id, {}, write)
  const current = await listPlatforms(db, project.id)
  const now = new Date().toISOString()
  for (const row of current) {
    const next = platforms.find(({ platform }) => platform === row.platform)
    if (next) {
      await db.update(
        'project_platforms',
        { id: row.id },
        {
          identifier: next.identifier || null,
          store_url: next.storeUrl || null,
          updated_at: now,
        }
      )
    } else {
      await db.delete('project_platforms', { id: row.id })
    }
  }
  await db.insert(
    'project_platforms',
    platforms
      .filter(
        ({ platform }) => !current.some((row) => row.platform === platform)
      )
      .map((row) => platformValues(project.id, row, now))
  )
  return { project: updated, platforms: await listPlatforms(db, project.id) }
}

/** Removes a project and everything under it. The log keeps its name */
export async function deleteProject(db: Database, id: string): Promise<void> {
  if ((await db.delete('projects', { id })) === 0) throw notFound()
}

const KEY_TAKEN = 'Mã này đã có ở môi trường khác'

/** Adds an environment at the end, with its own public key */
export async function createEnvironment(
  db: Database,
  projectId: string,
  input: EnvironmentInput,
  actor: Actor
): Promise<Environment> {
  const current = await listEnvironments(db, projectId)
  const now = new Date().toISOString()
  const last = Math.max(-1, ...current.map(({ sortOrder }) => sortOrder))
  const row = environmentValues(projectId, input, last + 1, now)
  let created: Row
  try {
    ;[created] = await db.insert('environments', [row])
  } catch (error) {
    if (isDbError(error) && error.code === 'unique_violation') {
      throw new RepositoryError('name_taken', KEY_TAKEN, {
        fieldErrors: { key: [KEY_TAKEN] },
      })
    }
    throw error
  }
  await db.insert('client_keys', [
    buildClientKey(
      {
        projectId,
        environmentId: String(row.id),
        kind: 'public',
        name: 'Khoá của app',
      },
      actor,
      now
    ).row,
  ])
  return environmentRow.parse(parseEnvironment(created).data)
}

/** Renames or protects an environment. The key stays: shipped apps remember it */
export async function updateEnvironment(
  db: Database,
  environment: Environment,
  changes: { name?: string; isProtected?: boolean },
  expectedUpdatedAt: string
): Promise<Environment> {
  const where = { id: environment.id, project_id: environment.projectId }
  const [row] = await db.update(
    'environments',
    { ...where, updated_at: expectedUpdatedAt },
    {
      name: changes.name,
      is_protected: changes.isProtected,
      updated_at: nextTimestamp(expectedUpdatedAt),
    }
  )
  if (!row) throw await conflictOrMissing(db, 'environments', where)
  return environmentRow.parse(parseEnvironment(row).data)
}

/**
 * Removes an environment with its keys, its settings and their history. A protected
 * one has to be unprotected first, which takes a password, and a project always keeps
 * at least one.
 */
export async function deleteEnvironment(
  db: Database,
  environment: Environment
): Promise<void> {
  if (environment.isProtected) {
    throw new RepositoryError(
      'not_deletable',
      'Môi trường này đang được bảo vệ. Hãy tắt bảo vệ trước khi xoá'
    )
  }
  const siblings = await db.count('environments', {
    project_id: environment.projectId,
  })
  if (siblings <= 1) {
    throw new RepositoryError(
      'not_deletable',
      'Project phải còn ít nhất một môi trường'
    )
  }
  await db.delete('environments', { id: environment.id, is_protected: false })
}
