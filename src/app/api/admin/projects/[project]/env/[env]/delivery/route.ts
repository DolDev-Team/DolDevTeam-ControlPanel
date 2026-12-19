import { can } from '~/lib/permissions'
import { MODULES } from '~/modules/registry'
import { checkDelivery, deliver } from '~/server/delivery'
import { environmentRoute, forbiddenError } from '~/server/http'

export const dynamic = 'force-dynamic'

/** Whether apps and websites can read what is published here right now */
export const GET = environmentRoute(
  { permission: 'project.read' },
  ({ db, project, environment }) => checkDelivery(db, project, environment)
)

/** Sends it again, as publishing does. It changes nothing that is published */
export const POST = environmentRoute(
  { permission: 'project.read' },
  async ({ db, admin, project, environment, audit }) => {
    const mayPublish = MODULES.some(({ id }) =>
      can(admin.access, `${id}.publish`, { projectId: project.id })
    )
    if (!mayPublish) throw forbiddenError()
    const report = await deliver(db, project, environment)
    await audit({
      action: 'delivery.resend',
      environmentId: environment.id,
      entityType: 'environment',
      entityId: environment.id,
      entityLabel: environment.name,
      after: {
        stored: report.stored,
        sites: report.sites.map(({ name, ok }) => ({ name, ok })),
      },
    })
    return report
  }
)
