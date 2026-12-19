import { roleChangesSchema, stepUpSchema } from '~/lib/auth-schema'
import { checkedPermissions } from '~/modules/registry'
import { adminRoute, notFoundError, routeId } from '~/server/http'
import { deleteRole, findRole, updateRole } from '~/server/repositories/roles'

export const dynamic = 'force-dynamic'

/** Everyone holding the role has the new permissions from their next click */
export const PATCH = adminRoute(
  { access: 'owner', schema: roleChangesSchema, stepUp: true },
  async ({ params, body, db, admin, audit }) => {
    const id = routeId(params)
    const before = await findRole(db, id)
    if (!before) throw notFoundError()
    const role = await updateRole(
      db,
      id,
      { ...body, permissions: checkedPermissions(body.permissions) },
      { actor: admin, expectedUpdatedAt: body.expectedUpdatedAt }
    )
    await audit({
      action: 'role.update',
      entityType: 'role',
      entityId: id,
      entityLabel: role.name,
      before: { name: before.name, permissions: before.permissions },
      after: { name: role.name, permissions: role.permissions },
    })
    return role
  }
)

export const DELETE = adminRoute(
  { access: 'owner', schema: stepUpSchema, stepUp: true },
  async ({ params, db, audit }) => {
    const id = routeId(params)
    const role = await findRole(db, id)
    if (!role) throw notFoundError()
    await deleteRole(db, id)
    await audit({
      action: 'role.delete',
      entityType: 'role',
      entityId: id,
      entityLabel: role.name,
      before: { permissions: role.permissions },
    })
    return { id }
  }
)
