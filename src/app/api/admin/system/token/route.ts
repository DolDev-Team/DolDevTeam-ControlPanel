import { accessTokenFormSchema, stepUpSchema } from '~/lib/auth-schema'
import { getSchemaVersion, pendingMigrations } from '~/server/db/migrations'
import { ApiError, adminRoute } from '~/server/http'
import { deleteSetting, findSetting } from '~/server/repositories/settings'
import { loadAccessTokenStatus } from '~/server/status'
import { ACCESS_TOKEN_SETTING } from '~/server/supabase-management'
import { checkAccessToken, keepAccessToken } from '../access-token'

export const dynamic = 'force-dynamic'

/** Saves the token that lets the panel run SQL and connect projects by itself */
export const PUT = adminRoute(
  { access: 'owner', schema: accessTokenFormSchema, stepUp: true },
  async ({ body, db, admin, audit }) => {
    if (pendingMigrations(await getSchemaVersion(db)).length > 0) {
      throw new ApiError(
        409,
        'schema_behind',
        'Hãy cập nhật cấu trúc dữ liệu trước, rồi mới lưu được token.'
      )
    }
    await checkAccessToken(body.accessToken)
    await keepAccessToken(db, body.accessToken, admin, audit)
    return loadAccessTokenStatus(db)
  }
)

/** Forgets the saved token. One in the environment stays, and is not ours to remove */
export const DELETE = adminRoute(
  { access: 'owner', schema: stepUpSchema, stepUp: true },
  async ({ db, audit }) => {
    if (await findSetting(db, ACCESS_TOKEN_SETTING)) {
      await deleteSetting(db, ACCESS_TOKEN_SETTING)
      await audit({
        action: 'system.token_delete',
        entityType: 'setting',
        entityId: ACCESS_TOKEN_SETTING,
      })
    }
    return loadAccessTokenStatus(db)
  }
)
