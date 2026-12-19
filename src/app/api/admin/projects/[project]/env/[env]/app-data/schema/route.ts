import { appData } from '~/modules/app-data/manifest'
import { appRoute } from '~/server/app-backend/route'
import { describeTables } from '~/server/app-backend/schema'

export const dynamic = 'force-dynamic'

/** Names and kinds of what the app's database has, for whoever declares tables */
export const GET = appRoute(
  { module: appData.id, action: 'write' },
  async ({ backend }) => ({ tables: await describeTables(backend) })
)
