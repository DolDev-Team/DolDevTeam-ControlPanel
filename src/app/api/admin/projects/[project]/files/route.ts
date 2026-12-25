import { fileLayer, newFileSchema } from '~/lib/files'
import { assertFilesOn, startUpload } from '~/server/files'
import { projectRoute, respond } from '~/server/http'

export const dynamic = 'force-dynamic'

/**
 * Begins an upload: the browser then sends the bytes to Storage itself. Nothing is
 * listed or logged until ./complete has seen them arrive.
 */
export const POST = projectRoute(
  { permission: 'files.data', schema: newFileSchema },
  async ({ project, body, admin, requireLayers }) => {
    assertFilesOn(project)
    requireLayers([fileLayer(body)])
    return respond(await startUpload(project, body, admin), { status: 201 })
  }
)
