import { newClientKeySchema } from '~/lib/project-schema'
import { storeFiles } from '~/server/delivery'
import { notFoundError, projectRoute, respond } from '~/server/http'
import { createClientKey } from '~/server/repositories/client-keys'
import { listEnvironments } from '~/server/repositories/projects'

export const dynamic = 'force-dynamic'

/** Answers with the key's value. For a server key this is the only time */
export const POST = projectRoute(
  { permission: 'keys.manage', schema: newClientKeySchema },
  async ({ body, db, admin, project, audit }) => {
    const environments = await listEnvironments(db, project.id)
    const environment = environments.find(({ id }) => id === body.environmentId)
    if (!environment) throw notFoundError()
    const { key, value } = await createClientKey(
      db,
      { projectId: project.id, ...body },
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
