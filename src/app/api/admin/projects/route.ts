import { can } from '~/lib/permissions'
import { newProjectSchema } from '~/lib/project-schema'
import { checkedModules } from '~/modules/registry'
import { storeFiles } from '~/server/delivery'
import { adminRoute, forbiddenError, respond } from '~/server/http'
import { createProject, listEnvironments } from '~/server/repositories/projects'

export const dynamic = 'force-dynamic'

/** Adding a project takes a role held for every project: there is no other yet */
export const POST = adminRoute(
  { access: 'member', schema: newProjectSchema },
  async ({ body, db, admin, audit }) => {
    if (!can(admin.access, 'project.create', { projectId: null })) {
      throw forbiddenError()
    }
    const project = await createProject(
      db,
      { ...body, modules: checkedModules(body.modules) },
      admin
    )
    await audit({
      action: 'project.create',
      projectId: project.id,
      entityType: 'project',
      entityId: project.id,
      entityLabel: project.name,
      after: {
        slug: project.slug,
        platforms: body.platforms.map(({ platform }) => platform),
        environments: body.environments.map(({ key }) => key),
        modules: project.modules,
      },
    })
    // Empty files, so an app can tell a right address with nothing in it from a wrong one
    const environments = await listEnvironments(db, project.id)
    await Promise.all(
      environments.map((environment) => storeFiles(db, project, environment))
    )
    return respond(project, { status: 201 })
  }
)
