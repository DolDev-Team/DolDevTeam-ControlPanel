import { stepUpSchema } from '~/lib/auth-schema'
import { SECRET_MAX_LENGTH, connectorUpdateSchema } from '~/lib/connectors'
import { changedFields } from '~/lib/objects'
import { projectRoute, routeId } from '~/server/http'
import {
  deleteConnector,
  findConnector,
  updateConnector,
} from '~/server/repositories/connectors'

export const dynamic = 'force-dynamic'

export const PATCH = projectRoute(
  {
    permission: 'connectors.manage',
    schema: connectorUpdateSchema,
    maxBody: 4 * SECRET_MAX_LENGTH,
  },
  async ({ params, body, db, admin, project, audit }) => {
    const before = await findConnector(db, project.id, routeId(params))
    const { expectedUpdatedAt, ...input } = body
    const connector = await updateConnector(db, before, input, {
      actor: admin,
      expectedUpdatedAt,
    })
    const changes = changedFields(before, connector, [
      'name',
      'environmentId',
      'config',
      'expiresAt',
    ])
    await audit({
      action: 'connector.update',
      environmentId: connector.environmentId,
      entityType: 'connector',
      entityId: connector.id,
      entityLabel: connector.name,
      before: changes.before,
      // That the secret changed is worth knowing; what it is never leaves its column
      after: {
        ...changes.after,
        secretReplaced: Boolean(input.secret?.trim()),
      },
    })
    return connector
  }
)

export const DELETE = projectRoute(
  { permission: 'connectors.manage', schema: stepUpSchema, stepUp: true },
  async ({ params, db, project, audit }) => {
    const connector = await findConnector(db, project.id, routeId(params))
    await deleteConnector(db, connector.id)
    await audit({
      action: 'connector.delete',
      environmentId: connector.environmentId,
      entityType: 'connector',
      entityId: connector.id,
      entityLabel: connector.name,
      before: { type: connector.type, config: connector.config },
    })
    return { id: connector.id }
  }
)
