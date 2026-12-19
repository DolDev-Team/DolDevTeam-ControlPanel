import { z } from 'zod'
import { isSitePath } from '~/lib/links'
import { can } from '~/lib/permissions'
import { findModule } from '~/modules/registry'
import { preparePreview } from '~/server/delivery'
import { environmentRoute, forbiddenError, notFoundError } from '~/server/http'

export const dynamic = 'force-dynamic'

const schema = z
  .object({
    module: z.string().min(1).max(64),
    /** The page of the website to open */
    path: z.string().max(300).refine(isSitePath).default('/'),
  })
  .strict()

/** Links that show the saved drafts of one module on the project's websites */
export const POST = environmentRoute(
  { permission: 'project.read', schema },
  async ({ body, db, admin, project, environment }) => {
    if (!findModule(body.module) || !project.modules.includes(body.module)) {
      throw notFoundError()
    }
    const projectId = project.id
    if (!can(admin.access, `${body.module}.read`, { projectId })) {
      throw forbiddenError()
    }
    return { links: await preparePreview(db, project, environment, body) }
  }
)
