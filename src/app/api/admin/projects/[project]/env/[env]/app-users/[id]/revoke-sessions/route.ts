import { stepUpSchema } from '~/lib/auth-schema'
import { appUsers } from '~/modules/app-users/manifest'
import { isAppBackendError } from '~/server/app-backend/client'
import { appRoute } from '~/server/app-backend/route'
import { getAppUser, revokeSessions } from '~/server/app-backend/users'
import { userEntity } from '~/server/app-backend/user-log'
import { ApiError, routeId } from '~/server/http'

export const dynamic = 'force-dynamic'

/** Signs a person out everywhere. They can sign in again */
export const POST = appRoute(
  {
    module: appUsers.id,
    action: 'support',
    schema: stepUpSchema,
    stepUp: true,
  },
  async ({ backend, params, auditApp }) => {
    const user = await getAppUser(backend, routeId(params))
    const sessionsEnded = await revokeSessions(backend, user.id).catch(
      (error: unknown) => {
        if (!isAppBackendError(error) || error.code !== 'missing_backend') {
          throw error
        }
        throw new ApiError(
          409,
          'missing_function',
          'Cơ sở dữ liệu của app chưa có hàm thu hồi phiên. Đoạn SQL tạo hàm nằm ở cuối trang Người dùng app'
        )
      }
    )
    await auditApp({
      action: 'app_user.revoke',
      ...userEntity(user),
      after: { sessionsEnded },
    })
    return { sessionsEnded }
  }
)
