import { accountSchema } from '~/lib/auth-schema'
import { hashPassword } from '~/server/auth/password'
import {
  createDeviceToken,
  createSessionToken,
  deviceCookie,
  sessionCookie,
  toOperatorView,
} from '~/server/auth/session'
import type { CookieSpec, SessionPayload } from '~/server/auth/session'
import {
  adminRoute,
  notFoundError,
  requireCurrentPassword,
  respond,
} from '~/server/http'
import {
  findOperator,
  setPassword,
  updateOperator,
} from '~/server/repositories/operators'
import type { Operator } from '~/server/repositories/operators'

export const dynamic = 'force-dynamic'

/**
 * A new password ends every other session of this person. This browser stays
 * signed in until its original expiry, with cookies signed for the new state.
 */
function freshCookies(
  user: Operator,
  passwordHash: string,
  session: SessionPayload
): CookieSpec[] {
  return [
    sessionCookie(createSessionToken(user, { expiresAt: session.exp })),
    deviceCookie(createDeviceToken({ id: user.id, passwordHash })),
  ]
}

/** The one route a session that must change its password can still read */
export const GET = adminRoute(
  { access: 'member', allowMustChange: true },
  async ({ db, admin }) => {
    const user = await findOperator(db, admin.id)
    if (!user) throw notFoundError()
    return { user: toOperatorView(user) }
  }
)

/** Own name and own password. Failed password checks count like failed logins */
export const PATCH = adminRoute(
  { access: 'member', schema: accountSchema, allowMustChange: true },
  async ({ body, db, admin, session, audit }) => {
    let user = await findOperator(db, admin.id)
    if (!user) throw notFoundError()
    let cookies: CookieSpec[] = []

    if (body.newPassword) {
      await requireCurrentPassword(db, admin, session, body.currentPassword)
      const passwordHash = await hashPassword(body.newPassword)
      user = await setPassword(db, admin.id, passwordHash, {
        mustChange: false,
      })
      cookies = freshCookies(user, passwordHash, session)
      await audit({
        action: 'account.password',
        entityType: 'operator',
        entityId: admin.id,
      })
    }
    if (body.name !== undefined && body.name !== user.name) {
      user = await updateOperator(
        db,
        admin.id,
        { name: body.name },
        { actorId: admin.id, expectedUpdatedAt: user.updatedAt }
      )
      await audit({
        action: 'account.update',
        entityType: 'operator',
        entityId: admin.id,
      })
    }
    return respond({ user: toOperatorView(user) }, { cookies })
  }
)
