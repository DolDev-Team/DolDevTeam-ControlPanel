import { OperatorsAdmin } from '~/components/admin/operators/operators-admin'
import { SYSTEM_ROLES } from '~/lib/permissions'
import { PERMISSION_GROUPS, systemRolePermissions } from '~/modules/registry'
import { requireAdmin } from '~/server/auth/guard'
import { toOperatorView } from '~/server/auth/session'
import { getDb } from '~/server/db'
import { listOperators } from '~/server/repositories/operators'
import { listProjects } from '~/server/repositories/projects'
import { listAssignments, listRoles } from '~/server/repositories/roles'

export const metadata = { title: 'Người vận hành' }

/** Owners only. A broken row is named by id, without its stored values */
export default async function OperatorsPage() {
  const admin = await requireAdmin({
    path: '/admin/operators',
    ownerOnly: true,
  })
  const db = await getDb()
  const [operators, assignments, roles, projects] = await Promise.all([
    listOperators(db),
    listAssignments(db),
    listRoles(db),
    listProjects(db),
  ])
  return (
    <OperatorsAdmin
      me={{ id: admin.id, email: admin.email }}
      operators={operators.rows.map((operator) => ({
        ...toOperatorView(operator),
        assignments: assignments
          .filter(({ operatorId }) => operatorId === operator.id)
          .map(({ role, projectId, platforms }) => ({
            role,
            projectId,
            platforms,
          })),
      }))}
      invalid={operators.invalid.map(({ id, issues }) => ({ id, issues }))}
      roles={roles}
      projects={projects.map(({ id, name }) => ({ id, name }))}
      permissionGroups={PERMISSION_GROUPS}
      systemPermissions={Object.fromEntries(
        SYSTEM_ROLES.map(({ key }) => [key, systemRolePermissions(key)])
      )}
    />
  )
}
