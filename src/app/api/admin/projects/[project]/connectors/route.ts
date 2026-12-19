import { SECRET_MAX_LENGTH, newConnectorSchema } from '~/lib/connectors'
import { projectRoute, respond } from '~/server/http'
import { createConnector } from '~/server/repositories/connectors'

export const dynamic = 'force-dynamic'

export const POST = projectRoute(
  {
    permission: 'connectors.manage',
    schema: newConnectorSchema,
    maxBody: 4 * SECRET_MAX_LENGTH,
  },
  async ({ body, db, admin, project, audit }) => {
    const connector = await createConnector(db, project.id, body, admin)
    await audit({
      action: 'connector.create',
      environmentId: connector.environmentId,
      entityType: 'connector',
      entityId: connector.id,
      entityLabel: connector.name,
      after: {
        type: connector.type,
        config: connector.config,
        expiresAt: connector.expiresAt,
      },
    })
    return respond(connector, { status: 201 })
  }
)
