import { stepUpSchema } from '~/lib/auth-schema'
import { generateOneTimePassword, hashPassword } from '~/server/auth/password'
import { toOperatorView } from '~/server/auth/session'
import { ApiError, adminRoute, routeId } from '~/server/http'
import { setPassword } from '~/server/repositories/operators'

export const dynamic = 'force-dynamic'

/**
 * The owner's way to help someone locked out. The new password is shown here once,
 * that person's sessions end, any lock clears, and they must replace it at login.
 */
export const POST = adminRoute(
  { access: 'owner', schema: stepUpSchema, stepUp: true },
  async ({ params, db, admin, audit }) => {
    const id = routeId(params)
    if (id === admin.id) {
      throw new ApiError(
        409,
        'self_change',
        'Hãy đổi mật khẩu của bạn ở trang Tài khoản'
      )
    }
    const oneTimePassword = generateOneTimePassword()
    const user = await setPassword(
      db,
      id,
      await hashPassword(oneTimePassword),
      { mustChange: true }
    )
    await audit({
      action: 'operator.reset',
      entityType: 'operator',
      entityId: id,
      entityLabel: user.name,
    })
    return { user: toOperatorView(user), oneTimePassword }
  }
)
