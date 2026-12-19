import { platformsUpdateSchema } from '~/lib/project-schema'
import { projectRoute } from '~/server/http'
import { listPlatforms, setPlatforms } from '~/server/repositories/projects'
import type { ProjectPlatform } from '~/server/repositories/projects'

export const dynamic = 'force-dynamic'

/** What the log keeps of a platform */
function summary(platforms: ProjectPlatform[]) {
  return platforms.map(({ platform, identifier, storeUrl }) => ({
    platform,
    identifier,
    storeUrl,
  }))
}

export const PUT = projectRoute(
  { permission: 'project.manage', schema: platformsUpdateSchema },
  async ({ body, db, admin, project, audit }) => {
    const before = await listPlatforms(db, project.id)
    const result = await setPlatforms(db, project, body.platforms, {
      actor: admin,
      expectedUpdatedAt: body.expectedUpdatedAt,
    })
    await audit({
      action: 'project.platforms',
      entityType: 'project',
      entityId: project.id,
      entityLabel: project.name,
      before: summary(before),
      after: summary(result.platforms),
    })
    return result
  }
)
