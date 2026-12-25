import { stepUpSchema } from '~/lib/auth-schema'
import { fileDetailsSchema, fileLayer } from '~/lib/files'
import { changedFields } from '~/lib/objects'
import { assertFilesOn, removeFile, toProjectFile } from '~/server/files'
import { projectRoute, routeId } from '~/server/http'
import { findFile, updateFile } from '~/server/repositories/files'

export const dynamic = 'force-dynamic'

/** Changes what is written about a file. Moving it to a platform needs both */
export const PATCH = projectRoute(
  { permission: 'files.data', schema: fileDetailsSchema },
  async ({ db, project, params, body, requireLayers, audit }) => {
    assertFilesOn(project)
    const file = await findFile(db, project.id, routeId(params))
    requireLayers([fileLayer(file), fileLayer(body)])
    const updated = await updateFile(db, file, body)
    await audit({
      action: 'file.update',
      module: 'files',
      entityType: 'file',
      entityId: file.id,
      entityLabel: file.name,
      ...changedFields(file, updated, ['platform', 'version', 'note']),
    })
    return toProjectFile(updated)
  }
)

/** Takes a file away for everyone who has its address, so it asks for the password */
export const DELETE = projectRoute(
  { permission: 'files.data', schema: stepUpSchema, stepUp: true },
  async ({ db, project, params, requireLayers, audit }) => {
    assertFilesOn(project)
    const file = await findFile(db, project.id, routeId(params))
    requireLayers([fileLayer(file)])
    await removeFile(db, file)
    await audit({
      action: 'file.delete',
      module: 'files',
      entityType: 'file',
      entityId: file.id,
      entityLabel: file.name,
      before: {
        size: file.size,
        platform: file.platform,
        version: file.version,
        note: file.note,
      },
    })
    return { id: file.id }
  }
)
