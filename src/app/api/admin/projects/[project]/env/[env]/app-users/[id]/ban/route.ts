import { stepUpSchema } from '~/lib/auth-schema'
import { appUsers } from '~/modules/app-users/manifest'
import { appRoute } from '~/server/app-backend/route'
import { banAppUser, unbanAppUser } from '~/server/app-backend/users'
import { userEntity } from '~/server/app-backend/user-log'
import { routeId } from '~/server/http'

export const dynamic = 'force-dynamic'

const access = {
  module: appUsers.id,
  action: 'support',
  schema: stepUpSchema,
  stepUp: true,
} as const

/** Locks an account, and ends its sessions where the app's database can */
export const POST = appRoute(access, async ({ backend, params, auditApp }) => {
  const { before, after, sessionsEnded } = await banAppUser(
    backend,
    routeId(params)
  )
  await auditApp({
    action: 'app_user.ban',
    ...userEntity(after),
    before: { bannedUntil: before.bannedUntil },
    after: { bannedUntil: after.bannedUntil, sessionsEnded },
  })
  return { user: after, sessionsEnded }
})

/** Opens a locked account again */
export const DELETE = appRoute(
  access,
  async ({ backend, params, auditApp }) => {
    const { before, after } = await unbanAppUser(backend, routeId(params))
    await auditApp({
      action: 'app_user.unban',
      ...userEntity(after),
      before: { bannedUntil: before.bannedUntil },
      after: { bannedUntil: after.bannedUntil },
    })
    return { user: after }
  }
)
