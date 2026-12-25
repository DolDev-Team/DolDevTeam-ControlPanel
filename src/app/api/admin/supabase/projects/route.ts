import { getServerEnv } from '~/server/env'
import { ApiError, adminRoute } from '~/server/http'
import { accountMessage, mayUseAccount } from '~/server/provision'
import type { SupabaseAccount } from '~/server/provision'
import {
  isManagementError,
  listManagedProjects,
  managementToken,
  projectRefOf,
} from '~/server/supabase-management'

export const dynamic = 'force-dynamic'

/** The projects the stored access token reaches */
export const GET = adminRoute(
  { access: 'member' },
  async ({ db, admin }): Promise<SupabaseAccount> => {
    if (!mayUseAccount(admin.access)) {
      return { state: 'not_allowed', projects: [] }
    }
    const token = await managementToken(db)
    if (!token) return { state: 'no_token', projects: [] }
    const own = projectRefOf(getServerEnv().SUPABASE_URL ?? '')
    const rows = await listManagedProjects(token).catch((error: unknown) => {
      if (!isManagementError(error)) throw error
      throw new ApiError(error.status, error.code, accountMessage(error))
    })
    return {
      state: 'ready',
      projects: rows.map(({ ref, name, region, status }) => ({
        ref,
        name,
        region,
        isActive: status === 'ACTIVE_HEALTHY',
        isPanel: ref === own,
      })),
    }
  }
)
