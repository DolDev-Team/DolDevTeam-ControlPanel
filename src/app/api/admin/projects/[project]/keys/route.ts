import { can } from '~/lib/permissions'
import { newClientKeySchema } from '~/lib/project-schema'
import { storeFiles } from '~/server/delivery'
import {
  forbiddenError,
  notFoundError,
  projectRoute,
  requireCurrentPassword,
  respond,
} from '~/server/http'
import { createClientKey } from '~/server/repositories/client-keys'
import { listEnvironments } from '~/server/repositories/projects'
import { CHANGE_VARIABLES } from '../variables/access'

export const dynamic = 'force-dynamic'

/**
 * Answers with the key's value. For a server key this is the only time. That kind reads
 * every variable of its environment, secrets included, so making one takes the right to
 * change them and the password.
 */
export const POST = projectRoute(
  { permission: 'keys.manage', schema: newClientKeySchema },
  async ({ body, db, admin, session, project, audit }) => {
    const { currentPassword, ...input } = body
    if (input.kind === 'server') {
      const target = { projectId: project.id, layer: 'base' } as const
      if (!can(admin.access, CHANGE_VARIABLES, target)) throw forbiddenError()
      await requireCurrentPassword(db, admin, session, currentPassword)
    }
    const environments = await listEnvironments(db, project.id)
    const environment = environments.find(
      ({ id }) => id === input.environmentId
    )
    if (!environment) throw notFoundError()
    const { key, value } = await createClientKey(
      db,
      { projectId: project.id, ...input },
      admin
    )
    await audit({
      action: 'key.create',
      environmentId: key.environmentId,
      entityType: 'client_key',
      entityId: key.id,
      entityLabel: key.name,
      after: { kind: key.kind, hint: key.hint },
    })
    // What is already published, under the new key's own address
    if (key.kind === 'public') await storeFiles(db, project, environment)
    return respond({ key, value }, { status: 201 })
  }
)
