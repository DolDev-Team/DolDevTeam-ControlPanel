import 'server-only'
import type { z } from 'zod'
import type { ModuleAction } from '~/lib/permissions'
import type { Layer } from '~/lib/platforms'
import { findDocument } from '~/modules/registry'
import type { DocumentDef } from '~/modules/types'
import {
  ApiError,
  environmentRoute,
  notFoundError,
  requireCurrentPassword,
} from './http'
import type { AdminRouteHandler, EnvironmentContext } from './http'
import type { DocumentAddress } from './repositories/documents'

/** Room for a website's texts, which are the largest documents there are */
const DOCUMENT_MAX_BODY = 1_000_000

export interface DocumentContext<Body> extends EnvironmentContext<Body> {
  address: DocumentAddress
  definition: DocumentDef
  /** Fills in which document a log entry is about */
  auditDocument(
    entry: Omit<Parameters<EnvironmentContext<Body>['audit']>[0], 'module'>
  ): Promise<void>
  /** Refuses unless this person may change everything that would change */
  requireCovers(pairs: [before: unknown, after: unknown][]): void
  /** Refuses a value that breaks what is already out in the world */
  requireGuard(published: unknown, next: unknown): void
  /** Asks for the password again where a mistake reaches real users */
  confirmProtected(password: string | undefined): Promise<void>
}

/**
 * A route of one document, under
 * /api/admin/projects/[project]/env/[env]/documents/[module]/[key]. The same handlers
 * serve every module: what a module keeps, and who may touch it, comes from its
 * manifest. A module the project has switched off answers 404.
 */
export function documentRoute<
  Schema extends z.ZodTypeAny | undefined = undefined
>(
  { action, schema }: { action: ModuleAction; schema?: Schema },
  handler: (
    context: DocumentContext<
      Schema extends z.ZodTypeAny ? z.output<Schema> : undefined
    >
  ) => Promise<unknown>
): AdminRouteHandler {
  return environmentRoute(
    {
      schema,
      maxBody: DOCUMENT_MAX_BODY,
      permission: ({ module, key }) =>
        findDocument(module, key) ? `${module}.${action}` : undefined,
    },
    async (context) => {
      const { params, project, environment, db, admin, session } = context
      const definition = findDocument(params.module, params.key)
      if (!definition || !project.modules.includes(params.module)) {
        throw notFoundError()
      }
      return handler({
        ...context,
        definition,
        address: {
          projectId: project.id,
          environmentId: environment.id,
          module: params.module,
          definition,
        },
        auditDocument: (entry) =>
          context.audit({
            environmentId: environment.id,
            module: params.module,
            entityType: 'document',
            entityId: definition.key,
            entityLabel: `${definition.label} · ${environment.name}`,
            ...entry,
          }),
        requireCovers: (pairs) => {
          const layers = new Set<Layer>(
            pairs.flatMap(([before, after]) =>
              definition.changes(before, after).map(({ layer }) => layer)
            )
          )
          context.requireLayers([...layers])
          for (const [before, after] of pairs) {
            const reason = definition.refuse?.(admin, before, after)
            if (reason) throw new ApiError(403, 'forbidden_change', reason)
          }
        },
        requireGuard: (published, next) => {
          const issues =
            definition.guard?.(published ?? definition.empty, next) ?? []
          if (issues.length === 0) return
          throw new ApiError(422, 'guarded', issues[0].message, {
            fieldErrors: Object.fromEntries(
              issues.map(({ path, message }) => [`value.${path}`, [message]])
            ),
          })
        },
        confirmProtected: async (password) => {
          if (!environment.isProtected) return
          await requireCurrentPassword(db, admin, session, password)
        },
      })
    }
  )
}
