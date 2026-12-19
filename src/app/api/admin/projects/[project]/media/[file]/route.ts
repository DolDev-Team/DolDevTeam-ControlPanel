import { projectRoute, routeId } from '~/server/http'
import { deleteMedia } from '~/server/media'

export const dynamic = 'force-dynamic'

/** Refused while a draft or a published document still shows the image */
export const DELETE = projectRoute(
  { permission: 'media.manage' },
  async ({ params, db, project, audit }) => {
    const item = await deleteMedia(db, project, routeId(params, 'file'))
    await audit({
      action: 'media.delete',
      entityType: 'media',
      entityId: item.file,
      entityLabel: item.name,
      before: { size: item.size, width: item.width, height: item.height },
    })
    return { file: item.file }
  }
)
