import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { ContentEditor } from '~/components/admin/documents/content-editor'
import { DocumentEditor } from '~/components/admin/documents/document-editor'
import { moduleHref } from '~/components/admin/shell/nav'
import { can, coveredLayers } from '~/lib/permissions'
import type { Layer } from '~/lib/platforms'
import { listConnectors } from '~/server/repositories/connectors'
import { getDocument } from '~/server/repositories/documents'
import { siteOrigin } from '~/server/sites'
import type { ModulePageProps } from './pages'
import { findDocument } from './registry'

export interface ModuleLink {
  /** What follows the module's id in the address. Empty for its first page */
  segment: string
  label: string
}

/** One page of a module, on the environment that is open */
export function modulePageHref(
  {
    project,
    environment,
    module,
  }: Pick<ModulePageProps, 'project' | 'environment' | 'module'>,
  segment = '',
  query: Record<string, string> = {}
): string {
  const path = moduleHref(project.slug, module.id)
  const search = new URLSearchParams({ env: environment.key, ...query })
  return `${path}${segment && `/${segment}`}?${search}`
}

/** Pages a module draws itself, before and after the ones of its documents */
interface OwnPages {
  before?: ModuleLink[]
  extra?: ModuleLink[]
}

/** The pages of one module, above the one that is open */
export function ModuleNav({
  project,
  environment,
  module,
  current,
  before = [],
  extra = [],
}: Pick<ModulePageProps, 'project' | 'environment' | 'module'> & {
  current: string
} & OwnPages) {
  const links: ModuleLink[] = [
    ...before,
    ...module.documents.map(({ key, label }) => ({ segment: key, label })),
    ...extra,
  ]
  if (links.length < 2) return null
  return (
    <nav aria-label={module.name} className='mb-6 flex flex-wrap gap-2'>
      {links.map(({ segment, label }) => (
        <Link
          key={segment}
          href={modulePageHref({ project, environment, module }, segment)}
          aria-current={segment === current ? 'page' : undefined}
          className='adm-btn adm-btn--sm adm-btn--ghost'
        >
          {label}
        </Link>
      ))}
    </nav>
  )
}

/** The websites that read this environment, the one meant for it alone first */
export async function listSites({
  db,
  project,
  environment,
}: Pick<ModulePageProps, 'db' | 'project' | 'environment'>) {
  const connectors = await listConnectors(db, project.id)
  return connectors
    .filter(
      ({ type, environmentId }) =>
        type === 'website' &&
        (environmentId === null || environmentId === environment.id)
    )
    .sort(
      (a, b) =>
        Number(a.environmentId === null) - Number(b.environmentId === null)
    )
}

/**
 * One document of a module: the first, or the one named. What it is made of, declared
 * settings or structured content, decides the editor.
 */
export async function DocumentsModulePage({
  before,
  extra,
  children,
  ...page
}: ModulePageProps &
  OwnPages & {
    /** Drawn under the title of the document, inside its form */
    children?: ReactNode
  }) {
  const { admin, db, project, platforms, environment, module, segments } = page
  const key = segments[0] ?? module.documents[0]?.key
  const definition = findDocument(module.id, key)
  if (!definition || segments.length > 1) notFound()

  const [state, sites] = await Promise.all([
    getDocument(db, {
      projectId: project.id,
      environmentId: environment.id,
      module: module.id,
      definition,
    }),
    // Only a website can preview: content for every platform is read by apps
    definition.tabs &&
    !definition.isInternal &&
    definition.contentLayer !== 'base'
      ? listSites(page)
      : [],
  ])
  // Content has no value per platform: it is the web's, or it is everyone's
  const only = definition.contentLayer ?? 'web'
  const layersFor = (action: 'write' | 'publish'): Layer[] =>
    coveredLayers(admin.access, `${module.id}.${action}`, project.id).filter(
      (layer) => !definition.tabs || layer === only
    )
  const editor = {
    projectSlug: project.slug,
    environment: {
      key: environment.key,
      name: environment.name,
      isProtected: environment.isProtected,
    },
    moduleId: module.id,
    documentKey: key,
    description: definition.description ?? module.description,
    state,
    writable: layersFor('write'),
    publishable: layersFor('publish'),
    actorEmail: admin.email,
    intro: children,
  }
  // A form belongs to one document of one environment; another one starts fresh
  const formKey = `${environment.id}/${key}`
  return (
    <>
      <ModuleNav {...page} current={key} before={before} extra={extra} />
      {definition.tabs ? (
        <ContentEditor
          key={formKey}
          {...editor}
          siteOrigin={siteOrigin(sites[0]?.config.url ?? '')}
          canUpload={can(admin.access, 'media.manage', {
            projectId: project.id,
          })}
          canPreview={sites.some(({ secretHint }) => secretHint !== null)}
        />
      ) : (
        <DocumentEditor
          key={formKey}
          {...editor}
          platforms={platforms.map(({ platform }) => platform)}
        />
      )}
    </>
  )
}
