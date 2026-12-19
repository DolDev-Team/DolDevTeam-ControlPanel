import { z } from 'zod'
import { configSchema, diffConfig, publishConfigSchema } from '~/lib/app-config'
import { customConfig } from '~/modules/custom-config/manifest'
import { publishVersion } from '~/server/app-backend/configs'
import { declaredConfigs } from '~/server/app-backend/declared'
import { appRoute } from '~/server/app-backend/route'
import { notFoundError, respond, routeId } from '~/server/http'

export const dynamic = 'force-dynamic'

/** Publishes a configuration to the app: one more version in the app's own table */
export const POST = appRoute(
  {
    module: customConfig.id,
    action: 'publish',
    schema: publishConfigSchema,
    stepUp: true,
  },
  async ({ backend, db, project, environment, params, body, auditApp }) => {
    const key = routeId(params, 'config')
    const configs = await declaredConfigs(db, {
      projectId: project.id,
      environmentId: environment.id,
    })
    const config = configs.find((row) => row.key === key)
    if (!config) throw notFoundError()
    const { value } = z
      .object({ value: configSchema(config) })
      .parse({ value: body.value })
    const { before, after } = await publishVersion(backend, config, {
      value,
      note: body.note,
      expectedVersion: body.expectedVersion,
    })
    await auditApp({
      action: 'app_config.publish',
      entityType: 'app_config',
      entityId: config.key,
      entityLabel: `${config.label} · ${environment.name}`,
      before: { version: before?.version ?? null },
      after: {
        version: after.version,
        ...(body.note ? { note: body.note } : {}),
        changes: diffConfig(config, before?.value, after.value),
      },
    })
    return respond({ version: after.version }, { status: 201 })
  }
)
