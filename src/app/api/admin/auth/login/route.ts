import { loginSchema } from '~/lib/auth-schema'
import {
  LOGIN_FAILED_MESSAGE,
  LOGIN_LOCKED_MESSAGE,
  login,
} from '~/server/auth/login'
import { clientIp, takeLoginAttempt } from '~/server/auth/rate-limit'
import {
  deviceCookie,
  getDeviceCookieName,
  sessionCookie,
} from '~/server/auth/session'
import { getServerEnv } from '~/server/env'
import { ApiError, adminRoute, respond } from '~/server/http'
import { clearPanelStatusCache } from '~/server/status'

export const dynamic = 'force-dynamic'

/** Everything but a correct password on a locked account reads the same */
function loginFailed(message: string, code: string): ApiError {
  return new ApiError(401, code, message)
}

export const POST = adminRoute(
  {
    access: 'public',
    schema: loginSchema,
    maxBody: 8 * 1024,
    beforeBody: (request) => {
      const { allowed, retryAfterSeconds } = takeLoginAttempt(
        request.headers,
        getServerEnv(),
        request.cookies.get(getDeviceCookieName())?.value
      )
      if (allowed) return
      throw new ApiError(
        429,
        'too_many_requests',
        'Bạn đã thử quá nhiều lần, hãy thử lại sau ít phút',
        { headers: { 'Retry-After': String(retryAfterSeconds) } }
      )
    },
  },
  async ({ request, body, db }) => {
    const result = await login(db, {
      ...body,
      deviceToken: request.cookies.get(getDeviceCookieName())?.value,
      ip: clientIp(request.headers),
    })
    if (result.status === 'locked') {
      throw loginFailed(LOGIN_LOCKED_MESSAGE, 'account_locked')
    }
    if (result.status === 'invalid') {
      throw loginFailed(LOGIN_FAILED_MESSAGE, 'invalid_credentials')
    }
    // The first login creates the owner: the page it lands on must not read 'no admin'
    clearPanelStatusCache()
    return respond(
      { user: result.user },
      {
        cookies: [
          sessionCookie(result.tokens.session),
          deviceCookie(result.tokens.device),
        ],
      }
    )
  }
)
