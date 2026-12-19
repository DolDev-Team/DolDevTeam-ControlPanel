import { stepUpSchema } from '~/lib/auth-schema'
import { withdraw } from '~/server/delivery'
import { projectRoute, routeId } from '~/server/http'
import { revokeClientKey } from '~/server/repositories/client-keys'

export const dynamic = 'force-dynamic'

/** Every copy of the app holding this key stops being answered: hence the password */
export const DELETE = projectRoute(
  { permission: 'keys.manage', schema: stepUpSchema, stepUp: true },
  async ({ params, db, project, audit }) => {
    const key = await revokeClientKey(db, project.id, routeId(params))
    await audit({
      action: 'key.revoke',
      environmentId: key.environmentId,
      entityType: 'client_key',
      entityId: key.id,
      entityLabel: key.name,
      before: { kind: key.kind, hint: key.hint },
    })
    await withdraw({ keys: [key.publicValue] })
    return key
  }
)
