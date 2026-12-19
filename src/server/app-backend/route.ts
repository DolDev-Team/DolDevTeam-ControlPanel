import 'server-only'
import type { z } from 'zod'
import type { AppTable } from '~/lib/app-tables'
import type { ModuleAction } from '~/lib/permissions'
import { appData } from '~/modules/app-data/manifest'
import {
  environmentRoute,
  forbiddenError,
  notFoundError,
  routeId,
} from '../http'
import type { AdminRouteHandler, EnvironmentContext } from '../http'
import { openAppBackend } from './connection'
import type { OpenAppBackend } from './connection'
import { declaredTables } from './declared'

export interface AppContext<Body> extends EnvironmentContext<Body> {
  backend: OpenAppBackend
  /** Fills in the module and the environment of a log entry */
  auditApp(
    entry: Omit<
      Parameters<EnvironmentContext<Body>['audit']>[0],
      'module' | 'environmentId'
    >
  ): Promise<void>
}

interface AppRouteOptions<Schema> {
  module: string
  action: ModuleAction
  schema?: Schema
  /** Every route that changes an app asks for the password again */
  stepUp?: boolean
}

/**
 * A route that reaches into the app's own Supabase project, under
 * /api/admin/projects/[project]/env/[env]. A module the project has switched off
 * answers 404. An app has one set of data for all its platforms, so a role that covers
 * only some of them may look but not change anything.
 */
export function appRoute<Schema extends z.ZodTypeAny | undefined = undefined>(
  { module, action, schema, stepUp = false }: AppRouteOptions<Schema>,
  handler: (
    context: AppContext<
      Schema extends z.ZodTypeAny ? z.output<Schema> : undefined
    >
  ) => Promise<unknown>
): AdminRouteHandler {
  return environmentRoute(
    { schema, stepUp, permission: `${module}.${action}` },
    async (context) => {
      const { db, project, environment, request } = context
      if (!project.modules.includes(module)) throw notFoundError()
      if (request.method !== 'GET') context.requireLayers(['base'])
      return handler({
        ...context,
        backend: await openAppBackend(db, project.id, environment.id),
        auditApp: (entry) =>
          context.audit({ environmentId: environment.id, module, ...entry }),
      })
    }
  )
}

export interface TableContext<Body> extends AppContext<Body> {
  table: AppTable
}

/** A change to rows of one declared table, only where the declaration allows it */
export function tableRoute<Schema extends z.ZodTypeAny>(
  {
    schema,
    allows,
  }: { schema: Schema; allows: 'canInsert' | 'canUpdate' | 'canDelete' },
  handler: (context: TableContext<z.output<Schema>>) => Promise<unknown>
): AdminRouteHandler {
  return appRoute(
    { module: appData.id, action: 'data', schema, stepUp: true },
    async (context) => {
      const { db, project, environment, admin, params } = context
      const name = routeId(params, 'table')
      const tables = await declaredTables(
        db,
        { projectId: project.id, environmentId: environment.id },
        admin
      )
      const table = tables.find((row) => row.name === name)
      if (!table) throw notFoundError()
      if (!table[allows]) throw forbiddenError()
      return handler({ ...context, table } as TableContext<z.output<Schema>>)
    }
  )
}
