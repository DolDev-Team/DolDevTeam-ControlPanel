import { UPLOAD_MAX_BYTES } from '~/lib/media'
import { projectRoute, respond } from '~/server/http'
import { addMedia, listMedia } from '~/server/media'

export const dynamic = 'force-dynamic'

export const GET = projectRoute(
  { permission: 'project.read' },
  async ({ project }) => ({ items: await listMedia(project) })
)

/** The body is the image itself; its name and size travel in headers */
export const POST = projectRoute(
  { permission: 'media.manage', maxBody: UPLOAD_MAX_BYTES },
  async ({ request, readBytes, project, audit }) => {
    const { item, created } = await addMedia(
      project,
      await readBytes(),
      request.headers
    )
    if (created) {
      await audit({
        action: 'media.upload',
        entityType: 'media',
        entityId: item.file,
        entityLabel: item.name,
        after: { size: item.size, width: item.width, height: item.height },
      })
    }
    return respond({ item, created }, { status: created ? 201 : 200 })
  }
)
