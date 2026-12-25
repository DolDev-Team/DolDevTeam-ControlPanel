import { fileLayer, finishUploadSchema } from '~/lib/files'
import {
  assertFilesOn,
  finishUpload,
  readTicket,
  toProjectFile,
} from '~/server/files'
import { projectRoute, respond } from '~/server/http'

export const dynamic = 'force-dynamic'

/** Adds the file once its bytes are on Storage, as the ticket says they should be */
export const POST = projectRoute(
  { permission: 'files.data', schema: finishUploadSchema },
  async ({ db, project, body, admin, requireLayers, audit }) => {
    assertFilesOn(project)
    const ticket = readTicket(body.ticket, {
      projectId: project.id,
      operatorId: admin.id,
    })
    // Asked again: the role may have changed while the bytes were on their way
    requireLayers([fileLayer(ticket)])
    const file = await finishUpload(db, ticket, admin)
    await audit({
      action: 'file.upload',
      module: 'files',
      entityType: 'file',
      entityId: file.id,
      entityLabel: file.name,
      after: {
        size: file.size,
        platform: file.platform,
        version: file.version,
        note: file.note,
      },
    })
    return respond(toProjectFile(file), { status: 201 })
  }
)
