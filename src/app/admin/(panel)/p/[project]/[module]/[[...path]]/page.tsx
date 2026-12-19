import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { moduleHref, pickEnvironment } from '~/components/admin/shell/nav'
import { MODULE_PAGES } from '~/modules/pages'
import { findModule } from '~/modules/registry'
import { requireProject } from '~/server/auth/guard'

interface Props {
  params: Promise<{ project: string; module: string; path?: string[] }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

/** Reads the registry only, so it says nothing about the project to anyone */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: findModule((await params).module)?.name ?? 'Không tìm thấy' }
}

/** What the address asks for. A name given twice counts as not given */
function readQuery(
  raw: Record<string, string | string[] | undefined>
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(raw).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string'
    )
  )
}

/**
 * Every module's page. A module that does not exist, is switched off for the project or
 * is not this person's to see gives the same 404.
 */
export default async function ProjectModulePage({
  params,
  searchParams,
}: Props) {
  const { project: slug, module: moduleId, path = [] } = await params
  const asked = readQuery(await searchParams)
  const { env: wanted, ...query } = asked
  const search = new URLSearchParams(asked).toString()
  const page = await requireProject({
    slug,
    path: [moduleHref(slug, moduleId), ...path.map(encodeURIComponent)]
      .join('/')
      .concat(search && `?${search}`),
    permission: `${moduleId}.read`,
  })
  const manifest = findModule(moduleId)
  const Page = MODULE_PAGES[moduleId]
  const environment = pickEnvironment(page.environments, wanted)
  if (
    !manifest ||
    !Page ||
    !environment ||
    !page.project.modules.includes(moduleId)
  ) {
    notFound()
  }
  return (
    <Page
      {...page}
      module={manifest}
      environment={environment}
      segments={path}
      query={query}
    />
  )
}
