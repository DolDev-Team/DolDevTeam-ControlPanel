import { stepUpSchema } from '~/lib/auth-schema'
import { changedFields } from '~/lib/objects'
import { environmentUpdateSchema } from '~/lib/project-schema'
import type { Database } from '~/server/db'
import { withdraw } from '~/server/delivery'
import {
  notFoundError,
  projectRoute,
  requireCurrentPassword,
  routeId,
} from '~/server/http'
import { listClientKeys } from '~/server/repositories/client-keys'
import {
  deleteEnvironment,
  listEnvironments,
  updateEnvironment,
} from '~/server/repositories/projects'
import type { Environment } from '~/server/repositories/projects'

export const dynamic = 'force-dynamic'

async function findEnvironment(
  db: Database,
  projectId: string,
  id: string
): Promise<Environment> {
  const environment = (await listEnvironments(db, projectId)).find(
    (row) => row.id === id
  )
  if (!environment) throw notFoundError()
  return environment
}

/** Taking protection off needs the password that protection would have asked for */
export const PATCH = projectRoute(
  { permission: 'project.manage', schema: environmentUpdateSchema },
  async ({ params, body, db, admin, session, project, audit }) => {
    const before = await findEnvironment(db, project.id, routeId(params))
    if (before.isProtected && body.isProtected === false) {
      await requireCurrentPassword(db, admin, session, body.currentPassword)
    }
    const environment = await updateEnvironment(
      db,
      before,
      { name: body.name, isProtected: body.isProtected },
      body.expectedUpdatedAt
    )
    await audit({
      action: 'environment.update',
      environmentId: environment.id,
      entityType: 'environment',
      entityId: environment.id,
      entityLabel: environment.name,
      ...changedFields(before, environment, ['name', 'isProtected']),
    })
    return environment
  }
)

export const DELETE = projectRoute(
  { permission: 'project.manage', schema: stepUpSchema, stepUp: true },
  async ({ params, db, project, audit }) => {
    const environment = await findEnvironment(db, project.id, routeId(params))
    const keys = await listClientKeys(db, project.id)
    await deleteEnvironment(db, environment)
    await withdraw({
      keys: keys
        .filter(({ environmentId }) => environmentId === environment.id)
        .map(({ publicValue }) => publicValue),
      environments: [environment],
    })
    await audit({
      action: 'environment.delete',
      environmentId: environment.id,
      entityType: 'environment',
      entityId: environment.id,
      entityLabel: environment.name,
      before: { key: environment.key },
    })
    return { id: environment.id }
  }
)
