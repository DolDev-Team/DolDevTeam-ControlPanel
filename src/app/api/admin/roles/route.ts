import { newRoleSchema } from '~/lib/auth-schema'
import { checkedPermissions } from '~/modules/registry'
import { adminRoute, respond } from '~/server/http'
import { createRole } from '~/server/repositories/roles'

export const dynamic = 'force-dynamic'

export const POST = adminRoute(
  { access: 'owner', schema: newRoleSchema, stepUp: true },
  async ({ body, db, admin, audit }) => {
    const role = await createRole(
      db,
      { ...body, permissions: checkedPermissions(body.permissions) },
      admin
    )
    await audit({
      action: 'role.create',
      entityType: 'role',
      entityId: role.id,
      entityLabel: role.name,
      after: { permissions: role.permissions },
    })
    return respond(role, { status: 201 })
  }
)
