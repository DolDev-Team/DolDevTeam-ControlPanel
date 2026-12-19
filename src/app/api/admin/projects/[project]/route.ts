import { z } from 'zod'
import { changedFields } from '~/lib/objects'
import { projectUpdateSchema } from '~/lib/project-schema'
import { checkedModules } from '~/modules/registry'
import { removeProjectFiles } from '~/server/delivery'
import {
  ApiError,
  adminRoute,
  notFoundError,
  projectRoute,
  routeId,
} from '~/server/http'
import { listClientKeys } from '~/server/repositories/client-keys'
import {
  deleteProject,
  findProject,
  listEnvironments,
  updateProject,
} from '~/server/repositories/projects'

export const dynamic = 'force-dynamic'

export const PATCH = projectRoute(
  { permission: 'project.manage', schema: projectUpdateSchema },
  async ({ body, db, admin, project, audit }) => {
    const { expectedUpdatedAt, modules, ...changes } = body
    const updated = await updateProject(
      db,
      project.id,
      { ...changes, modules: modules && checkedModules(modules) },
      { actor: admin, expectedUpdatedAt }
    )
    await audit({
      action: 'project.update',
      entityType: 'project',
      entityId: project.id,
      entityLabel: updated.name,
      ...changedFields(project, updated, [
        'name',
        'description',
        'iconUrl',
        'modules',
        'isArchived',
      ]),
    })
    return updated
  }
)

const deleteSchema = z
  .object({ currentPassword: z.string().max(256), slug: z.string().max(40) })
  .strict()

/**
 * Deletes a project with its settings, history, keys and stored secrets. Only an
 * owner, with their password, naming the project: nothing brings it back.
 */
export const DELETE = adminRoute(
  { access: 'owner', schema: deleteSchema, stepUp: true },
  async ({ params, body, db, audit }) => {
    const project = await findProject(db, routeId(params, 'project'))
    if (!project) throw notFoundError()
    if (body.slug !== project.slug) {
      throw new ApiError(422, 'slug_mismatch', 'Mã project chưa đúng', {
        fieldErrors: { slug: ['Mã project chưa đúng'] },
      })
    }
    const [keys, environments] = await Promise.all([
      listClientKeys(db, project.id),
      listEnvironments(db, project.id),
    ])
    await deleteProject(db, project.id)
    await removeProjectFiles(project, {
      keys: keys.map(({ publicValue }) => publicValue),
      environments,
    })
    await audit({
      action: 'project.delete',
      projectId: project.id,
      entityType: 'project',
      entityId: project.id,
      entityLabel: project.name,
      before: { slug: project.slug, modules: project.modules },
    })
    return { id: project.id }
  }
)
