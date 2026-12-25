import { migrateSchema } from '~/lib/auth-schema'
import {
  LATEST_SCHEMA_VERSION,
  getSchemaVersion,
  pendingMigrations,
} from '~/server/db/migrations'
import { isDbError } from '~/server/db'
import { ApiError, adminRoute } from '~/server/http'
import { isRepositoryError } from '~/server/repositories/shared'
import {
  clearPanelStatusCache,
  migratePanel,
  panelProjectRef,
} from '~/server/status'
import type { MigrationResult } from '~/server/status'
import { requireManagementToken } from '~/server/supabase-management'
import {
  checkAccessToken,
  keepAccessToken,
  withPastedToken,
} from '../access-token'

export const dynamic = 'force-dynamic'

export interface MigrateAnswer extends MigrationResult {
  latest: number
  /** null when nobody asked to keep the token */
  tokenSaved: boolean | null
}

/** Brings the panel's own database up to this version of the code */
export const POST = adminRoute(
  { access: 'owner', schema: migrateSchema, stepUp: true },
  async ({ body, db, admin, audit }): Promise<MigrateAnswer> => {
    const { accessToken, remember } = body
    const version = await getSchemaVersion(db)
    let result: MigrationResult = { before: version, after: version }

    if (pendingMigrations(version).length > 0) {
      const ref = panelProjectRef()
      if (!ref) {
        throw new ApiError(
          409,
          'not_hosted',
          'SUPABASE_URL không có dạng https://<ref>.supabase.co nên không chạy tự động được. Hãy sao chép SQL rồi chạy trong SQL Editor.'
        )
      }
      result = accessToken
        ? await withPastedToken(() => migratePanel(db, accessToken, ref))
        : await migratePanel(db, await requireManagementToken(db), ref)
      await audit({
        action: 'system.migrate',
        entityType: 'system',
        before: { version: result.before },
        after: { version: result.after },
      })
    } else {
      // Somebody else was faster: only this process still thinks it is behind
      clearPanelStatusCache()
      if (accessToken && remember) await checkAccessToken(accessToken)
    }

    let tokenSaved: boolean | null = null
    if (accessToken && remember) {
      try {
        await keepAccessToken(db, accessToken, admin, audit)
        tokenSaved = true
      } catch (error) {
        // The SQL has run, so the answer is still a success that says what is missing
        if (!isDbError(error) && !isRepositoryError(error)) throw error
        tokenSaved = false
      }
    }
    return { ...result, latest: LATEST_SCHEMA_VERSION, tokenSaved }
  }
)
