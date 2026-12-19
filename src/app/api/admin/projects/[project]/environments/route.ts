import { newEnvironmentSchema } from '~/lib/project-schema'
import { storeFiles } from '~/server/delivery'
import { projectRoute, respond } from '~/server/http'
import { createEnvironment } from '~/server/repositories/projects'

export const dynamic = 'force-dynamic'

export const POST = projectRoute(
  { permission: 'project.manage', schema: newEnvironmentSchema },
  async ({ body, db, admin, project, audit }) => {
    const environment = await createEnvironment(db, project.id, body, admin)
    await audit({
      action: 'environment.create',
      environmentId: environment.id,
      entityType: 'environment',
      entityId: environment.id,
      entityLabel: environment.name,
      after: { key: environment.key, isProtected: environment.isProtected },
    })
    await storeFiles(db, project, environment)
    return respond(environment, { status: 201 })
  }
)
