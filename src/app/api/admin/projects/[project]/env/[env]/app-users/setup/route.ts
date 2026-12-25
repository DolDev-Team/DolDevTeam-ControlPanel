import { stepUpSchema } from '~/lib/auth-schema'
import {
  APP_USERS_SQL,
  LIST_USERS_FUNCTION,
  REVOKE_SESSIONS_FUNCTION,
} from '~/lib/app-users'
import { appUsers } from '~/modules/app-users/manifest'
import { appRoute } from '~/server/app-backend/route'
import { openAppSql } from '~/server/app-backend/sql'

export const dynamic = 'force-dynamic'

/**
 * Adds the two helper functions to the app's database, with exactly the SQL the page
 * shows. The request brings only a password: no SQL ever comes from a browser.
 */
export const POST = appRoute(
  {
    module: appUsers.id,
    action: 'support',
    schema: stepUpSchema,
    stepUp: true,
  },
  async ({ backend, db, auditApp }) => {
    const runAppSql = await openAppSql(db, backend)
    await runAppSql(APP_USERS_SQL)
    await auditApp({
      action: 'app_sql.run',
      entityType: 'app_sql',
      entityId: appUsers.id,
      entityLabel: 'Hàm tìm người dùng và thu hồi phiên',
      after: { functions: [LIST_USERS_FUNCTION, REVOKE_SESSIONS_FUNCTION] },
    })
    return null
  }
)
