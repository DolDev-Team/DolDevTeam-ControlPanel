import 'server-only'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { fold } from '~/lib/fold'
import type { AssignmentInput } from '~/lib/auth-schema'
import type { Access } from '~/lib/permissions'
import { SYSTEM_ROLES, customRoleKey, isCustomRoleKey } from '~/lib/permissions'
import { PLATFORM_SCOPES } from '~/lib/platforms'
import { isDbError } from '../db/errors'
import type { Database, Row } from '../db/types'
import {
  RepositoryError,
  conflictOrMissing,
  nextTimestamp,
  notFound,
  parseRows,
} from './shared'
import type { Actor } from './shared'

const roleRow = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable(),
  permissions: z.array(z.string()),
  updatedAt: z.string(),
})

/** A role someone made here. The built-in ones live in code */
export type CustomRole = z.output<typeof roleRow>

function parseRole(row: Row) {
  return roleRow.safeParse({
    id: row.id,
    name: row.name,
    description: row.description,
    permissions: row.permissions,
    updatedAt: row.updated_at,
  })
}

const assignmentRow = z.object({
  id: z.string().min(1),
  operatorId: z.string().min(1),
  role: z.string().min(1),
  projectId: z.string().nullable(),
  platforms: z.enum(PLATFORM_SCOPES),
})

export type Assignment = z.output<typeof assignmentRow>

function parseAssignment(row: Row) {
  return assignmentRow.safeParse({
    id: row.id,
    operatorId: row.operator_id,
    role: row.role,
    projectId: row.project_id,
    platforms: row.platforms,
  })
}

/** Custom roles by name */
export async function listRoles(db: Database): Promise<CustomRole[]> {
  const { rows } = parseRows('roles', await db.select('roles'), parseRole)
  return rows.sort((a, b) => fold(a.name).localeCompare(fold(b.name)))
}

export async function listAssignments(
  db: Database,
  operatorId?: string
): Promise<Assignment[]> {
  const rows = await db.select('role_assignments', {
    where: operatorId ? { operator_id: operatorId } : undefined,
    orderBy: [{ column: 'created_at' }],
  })
  return parseRows('role_assignments', rows, parseAssignment).rows
}

/**
 * What a person may do. An assignment whose role no longer exists, or a row this
 * code cannot read, gives nothing: access is only ever what is spelled out.
 */
export async function loadAccess(
  db: Database,
  operator: { id: string; isOwner: boolean }
): Promise<{ access: Access; roleNames: string[] }> {
  if (operator.isOwner) {
    return {
      access: { isOwner: true, grants: [] },
      roleNames: ['Chủ sở hữu'],
    }
  }
  const assignments = await listAssignments(db, operator.id)
  const needsCustom = assignments.some(({ role }) => isCustomRoleKey(role))
  const roles = new Map<string, { name: string; permissions: string[] }>(
    SYSTEM_ROLES.map((role) => [role.key, role])
  )
  for (const role of needsCustom ? await listRoles(db) : []) {
    roles.set(customRoleKey(role.id), role)
  }
  const names = new Set<string>()
  const grants: Access['grants'] = []
  for (const { role, projectId, platforms } of assignments) {
    const found = roles.get(role)
    if (!found) continue
    names.add(found.name)
    grants.push({ projectId, platforms, permissions: found.permissions })
  }
  return { access: { isOwner: false, grants }, roleNames: [...names] }
}

export interface RoleInput {
  name: string
  description?: string | null
  permissions: string[]
}

/** A name two roles share would leave nobody sure which one they are giving */
function nameTaken(error: unknown): unknown {
  return isDbError(error) && error.code === 'unique_violation'
    ? new RepositoryError('name_taken', 'Đã có vai trò mang tên này', {
        fieldErrors: { name: ['Đã có vai trò mang tên này'] },
      })
    : error
}

export async function createRole(
  db: Database,
  role: RoleInput,
  actor: Actor
): Promise<CustomRole> {
  const now = new Date().toISOString()
  try {
    const [row] = await db.insert('roles', [
      {
        id: randomUUID(),
        name: role.name,
        description: role.description || null,
        permissions: role.permissions,
        created_at: now,
        updated_at: now,
        updated_by: actor.name,
      },
    ])
    return roleRow.parse(parseRole(row).data)
  } catch (error) {
    throw nameTaken(error)
  }
}

export async function updateRole(
  db: Database,
  id: string,
  role: RoleInput,
  { actor, expectedUpdatedAt }: { actor: Actor; expectedUpdatedAt: string }
): Promise<CustomRole> {
  let rows: Row[]
  try {
    rows = await db.update(
      'roles',
      { id, updated_at: expectedUpdatedAt },
      {
        name: role.name,
        description: role.description || null,
        permissions: role.permissions,
        updated_at: nextTimestamp(expectedUpdatedAt),
        updated_by: actor.name,
      }
    )
  } catch (error) {
    throw nameTaken(error)
  }
  if (rows.length === 0) throw await conflictOrMissing(db, 'roles', { id })
  return roleRow.parse(parseRole(rows[0]).data)
}

export async function findRole(
  db: Database,
  id: string
): Promise<CustomRole | null> {
  const rows = await db.select('roles', { where: { id }, limit: 1 })
  return parseRows('roles', rows, parseRole).rows[0] ?? null
}

/** Refused while anyone holds the role, so nobody loses access without a word */
export async function deleteRole(db: Database, id: string): Promise<void> {
  const holders = await db.count('role_assignments', {
    role: customRoleKey(id),
  })
  if (holders > 0) {
    throw new RepositoryError(
      'in_use',
      'Vai trò này đang được gán. Hãy gỡ khỏi mọi người trước khi xoá'
    )
  }
  if ((await db.delete('roles', { id })) === 0) throw notFound()
}

function sameAssignment(a: AssignmentInput, b: AssignmentInput): boolean {
  return (
    a.role === b.role &&
    a.projectId === b.projectId &&
    a.platforms === b.platforms
  )
}

/**
 * Refuses a role or a project that does not exist, naming the row of the form. For
 * before anything is written, so a refusal leaves nothing half done.
 */
export async function assertAssignable(
  db: Database,
  assignments: AssignmentInput[]
): Promise<void> {
  const [roles, projects] = await Promise.all([
    listRoles(db),
    db.select('projects', { columns: ['id'] }),
  ])
  const known = new Set([
    ...SYSTEM_ROLES.map(({ key }) => key),
    ...roles.map(({ id }) => customRoleKey(id)),
  ])
  const projectIds = new Set(projects.map(({ id }) => id))
  const fieldErrors: Record<string, string[]> = {}
  assignments.forEach(({ role, projectId }, index) => {
    if (!known.has(role)) {
      fieldErrors[`assignments.${index}.role`] = ['Vai trò này không còn']
    }
    if (projectId !== null && !projectIds.has(projectId)) {
      fieldErrors[`assignments.${index}.projectId`] = ['Project này không còn']
    }
  })
  if (Object.keys(fieldErrors).length > 0) {
    throw new RepositoryError('invalid', 'Có vai trò hoặc project không còn', {
      fieldErrors,
    })
  }
}

/**
 * Makes a person's assignments exactly these, already checked by assertAssignable.
 * What goes is removed before anything is
 * added: if the second write fails, the person is left with too little, never too much.
 */
export async function setAssignments(
  db: Database,
  operatorId: string,
  assignments: AssignmentInput[],
  actor: Actor
): Promise<void> {
  const current = await listAssignments(db, operatorId)
  for (const row of current) {
    if (!assignments.some((next) => sameAssignment(next, row))) {
      await db.delete('role_assignments', { id: row.id })
    }
  }
  const added = assignments.filter(
    (next) => !current.some((row) => sameAssignment(next, row))
  )
  const now = new Date().toISOString()
  await db.insert(
    'role_assignments',
    added.map((row) => ({
      id: randomUUID(),
      operator_id: operatorId,
      role: row.role,
      project_id: row.projectId,
      platforms: row.platforms,
      created_at: now,
      created_by: actor.name,
    }))
  )
}
