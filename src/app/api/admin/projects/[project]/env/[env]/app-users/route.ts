import { newAppUserSchema } from '~/lib/app-users'
import { appUsers } from '~/modules/app-users/manifest'
import { appRoute } from '~/server/app-backend/route'
import { createAppUser } from '~/server/app-backend/users'
import { userEntity, userView } from '~/server/app-backend/user-log'
import { respond } from '~/server/http'

export const dynamic = 'force-dynamic'

/** Creates an account in the app, with a password chosen here */
export const POST = appRoute(
  {
    module: appUsers.id,
    action: 'support',
    schema: newAppUserSchema,
    stepUp: true,
  },
  async ({ backend, body, auditApp }) => {
    const user = await createAppUser(backend, body)
    await auditApp({
      action: 'app_user.create',
      ...userEntity(user),
      after: userView(user),
    })
    return respond({ user }, { status: 201 })
  }
)
