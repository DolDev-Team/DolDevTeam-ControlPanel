import { checkConnector } from '~/server/connector-check'
import { projectRoute, routeId } from '~/server/http'
import {
  findConnector,
  recordConnectorCheck,
} from '~/server/repositories/connectors'

export const dynamic = 'force-dynamic'

/** Asks the service whether the stored secret works, and remembers the answer */
export const POST = projectRoute(
  { permission: 'connectors.manage' },
  async ({ params, db, project, audit }) => {
    const connector = await findConnector(db, project.id, routeId(params))
    const { ok, message } = await checkConnector(db, connector)
    const updated = await recordConnectorCheck(db, connector.id, ok)
    await audit({
      action: 'connector.test',
      environmentId: connector.environmentId,
      entityType: 'connector',
      entityId: connector.id,
      entityLabel: connector.name,
      after: { ok },
    })
    return { ok, message, connector: updated }
  }
)
