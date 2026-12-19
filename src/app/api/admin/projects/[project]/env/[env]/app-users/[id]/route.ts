import { appUserChangesSchema } from '~/lib/app-users'
import { stepUpSchema } from '~/lib/auth-schema'
import { appUsers } from '~/modules/app-users/manifest'
import { appRoute } from '~/server/app-backend/route'
import { deleteAppUser, updateAppUser } from '~/server/app-backend/users'
import { userEntity, userView } from '~/server/app-backend/user-log'
import { routeId } from '~/server/http'

export const dynamic = 'force-dynamic'

const access = {
  module: appUsers.id,
  action: 'support',
  stepUp: true,
} as const

/** Changes an account. The log says a password was set, never which */
export const PATCH = appRoute(
  { ...access, schema: appUserChangesSchema },
  async ({ backend, params, body, auditApp }) => {
    const { currentPassword: _password, ...changes } = body
    const { before, after } = await updateAppUser(
      backend,
      routeId(params),
      changes
    )
    await auditApp({
      action: 'app_user.update',
      ...userEntity(after),
      before: userView(before),
      after: {
        ...userView(after),
        ...(changes.password === undefined ? {} : { passwordChanged: true }),
      },
    })
    return { user: after }
  }
)

/** Deletes an account and every row of the app that belongs to it */
export const DELETE = appRoute(
  { ...access, schema: stepUpSchema },
  async ({ backend, params, auditApp }) => {
    const user = await deleteAppUser(backend, routeId(params))
    await auditApp({
      action: 'app_user.delete',
      ...userEntity(user),
      before: userView(user),
    })
    return null
  }
)
