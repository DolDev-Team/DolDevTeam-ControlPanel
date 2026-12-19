import { clearedSessionCookie } from '~/server/auth/session'
import { adminRoute, respond } from '~/server/http'
import { bumpSessionVersion } from '~/server/repositories/operators'

export const dynamic = 'force-dynamic'

/**
 * Signs this person out everywhere: a copied cookie stops working too, which
 * clearing one browser's cookie could not do. The device cookie stays, so this
 * browser is still known at the next login.
 */
export const POST = adminRoute(
  { access: 'member', allowMustChange: true },
  async ({ db, admin, audit }) => {
    await bumpSessionVersion(db, admin.id)
    await audit({ action: 'auth.logout' })
    return respond(null, { cookies: [clearedSessionCookie()] })
  }
)
