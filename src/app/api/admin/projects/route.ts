import { can } from '~/lib/permissions'
import { newProjectSchema } from '~/lib/project-schema'
import { checkedModules } from '~/modules/registry'
import { storeFiles } from '~/server/delivery'
import {
  adminRoute,
  forbiddenError,
  requireCurrentPassword,
  respond,
} from '~/server/http'
import { provisionSupabase, requireConnectAccess } from '~/server/provision'
import type { CreatedProject } from '~/server/provision'
import { createProject, listEnvironments } from '~/server/repositories/projects'

export const dynamic = 'force-dynamic'

/**
 * Adding a project takes a role held for every project: there is no other yet. With a
 * Supabase part it also connects one, which asks for the password first. From then on
 * the project exists, whatever becomes of the connection.
 */
export const POST = adminRoute(
  { access: 'member', schema: newProjectSchema },
  async ({ body, db, admin, session, audit }) => {
    if (!can(admin.access, 'project.create', { projectId: null })) {
      throw forbiddenError()
    }
    const wanted =
      body.supabase && body.supabase.source !== 'later' ? body.supabase : null
    if (wanted) {
      requireConnectAccess(admin.access, null, wanted)
      await requireCurrentPassword(db, admin, session, body.currentPassword)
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
    const environment = environments.find(
      ({ key }) => key === wanted?.environment
    )
    const provision =
      wanted && environment
        ? await provisionSupabase(
            { db, admin, project, environment, audit },
            wanted
          )
        : null
    const created: CreatedProject = { ...project, provision }
    return respond(created, { status: 201 })
  }
)
