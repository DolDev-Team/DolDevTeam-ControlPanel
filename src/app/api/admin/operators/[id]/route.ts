import { operatorChangesSchema, stepUpSchema } from '~/lib/auth-schema'
import { toOperatorView } from '~/server/auth/session'
import { adminRoute, notFoundError, routeId } from '~/server/http'
import {
  deleteOperator,
  findOperator,
  updateOperator,
} from '~/server/repositories/operators'
import {
  assertAssignable,
  listAssignments,
  setAssignments,
} from '~/server/repositories/roles'

export const dynamic = 'force-dynamic'

/**
 * Demoting or locking oneself and removing the last active owner are refused by the
 * repository. An owner or active change also ends that person's sessions there. Roles
 * are read on every request, so a new set works from the person's next click.
 */
export const PATCH = adminRoute(
  { access: 'owner', schema: operatorChangesSchema, stepUp: true },
  async ({ params, body, db, admin, audit }) => {
    const id = routeId(params)
    const target = await findOperator(db, id)
    if (!target) throw notFoundError()
    const before = await listAssignments(db, id)
    const isOwner = body.isOwner ?? target.isOwner
    const assignments = isOwner ? [] : body.assignments
    if (assignments) await assertAssignable(db, assignments)
    const user = await updateOperator(
      db,
      id,
      { name: body.name, isOwner: body.isOwner, isActive: body.isActive },
      { actorId: admin.id, expectedUpdatedAt: body.expectedUpdatedAt }
    )
    if (assignments) await setAssignments(db, id, assignments, admin)
    await audit({
      action: 'operator.update',
      entityType: 'operator',
      entityId: id,
      entityLabel: user.name,
      before: {
        name: target.name,
        isOwner: target.isOwner,
        isActive: target.isActive,
        assignments: before.map(({ role, projectId, platforms }) => ({
          role,
          projectId,
          platforms,
        })),
      },
      after: {
        name: user.name,
        isOwner: user.isOwner,
        isActive: user.isActive,
        ...(assignments && { assignments }),
      },
    })
    return toOperatorView(user)
  }
)

export const DELETE = adminRoute(
  { access: 'owner', schema: stepUpSchema, stepUp: true },
  async ({ params, db, admin, audit }) => {
    const id = routeId(params)
    const target = await findOperator(db, id)
    await deleteOperator(db, id, admin.id)
    await audit({
      action: 'operator.delete',
      entityType: 'operator',
      entityId: id,
      entityLabel: target?.name,
    })
    return { id }
  }
)
