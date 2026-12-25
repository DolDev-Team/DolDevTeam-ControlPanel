import { provisionSchema } from '~/lib/project-schema'
import { ApiError, environmentRoute } from '~/server/http'
import { provisionSupabase, requireConnectAccess } from '~/server/provision'

export const dynamic = 'force-dynamic'

/** Connects one environment of a project that exists to a Supabase project */
export const POST = environmentRoute(
  { permission: 'connectors.manage', schema: provisionSchema, stepUp: true },
  async ({ body, db, admin, project, environment, audit }) => {
    if (body.supabase.environment !== environment.key) {
      const message = 'Môi trường đã chọn không khớp, hãy chọn lại'
      throw new ApiError(422, 'validation', message, {
        fieldErrors: { 'supabase.environment': [message] },
      })
    }
    requireConnectAccess(admin.access, project.id, body.supabase)
    return provisionSupabase(
      { db, admin, project, environment, audit },
      body.supabase
    )
  }
)
