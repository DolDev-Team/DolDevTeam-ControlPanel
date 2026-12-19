import type { ModuleIcon } from '~/modules/types'

/** One environment, as far as the shell needs to know it */
export interface ShellEnvironment {
  key: string
  name: string
  isProtected: boolean
}

/** A module this person may open in a project */
export interface ShellModule {
  id: string
  name: string
  icon: ModuleIcon
}

/**
 * A project this person may see, with what they may open in it. The layout decides;
 * the shell only draws, and each page checks again for itself.
 */
export interface ShellProject {
  slug: string
  name: string
  iconUrl: string | null
  isArchived: boolean
  environments: ShellEnvironment[]
  modules: ShellModule[]
}

export interface ShellAccess {
  isOwner: boolean
  /** Holds audit.read somewhere */
  canReadActivity: boolean
  canCreateProjects: boolean
}

export type NavIcon =
  | ModuleIcon
  | 'projects'
  | 'project'
  | 'overview'
  | 'settings'
  | 'operators'
  | 'activity'
  | 'system'

export interface NavItem {
  /** The path alone: the active row is found by it */
  href: string
  /** Added when the row is clicked, to stay on the same environment */
  query?: string
  label: string
  icon: NavIcon
  /** Extra words the command palette matches, without accents */
  keywords?: string
  /** Set on a project's row, which draws its own icon */
  project?: ShellProject
}

export interface NavGroup {
  /** Absent on the first group, whose one row needs no heading */
  label?: string
  items: NavItem[]
}

export const ADMIN_HOME = '/admin'
export const ACCOUNT_HREF = '/admin/account'
export const NEW_PROJECT_HREF = '/admin/projects/new'
export const OPERATORS_HREF = '/admin/operators'
export const ACTIVITY_HREF = '/admin/activity'
export const SYSTEM_HREF = '/admin/system'

const PROJECT_PATH = /^\/admin\/p\/([^/]+)(?:\/(.*))?$/

export function projectHref(slug: string): string {
  return `/admin/p/${encodeURIComponent(slug)}`
}

export function settingsHref(slug: string, tab?: string): string {
  const path = `${projectHref(slug)}/settings`
  return tab ? `${path}?tab=${tab}` : path
}

export function moduleHref(
  slug: string,
  moduleId: string,
  environment?: string
): string {
  const path = `${projectHref(slug)}/${moduleId}`
  return environment ? `${path}?env=${encodeURIComponent(environment)}` : path
}

/** Where the API of one environment starts, for adminFetch */
export function environmentApi(slug: string, environment: string): string {
  return [
    '/projects',
    encodeURIComponent(slug),
    'env',
    encodeURIComponent(environment),
  ].join('/')
}

/** Removes a trailing slash, so both spellings of a path compare equal */
function cleanPath(pathname: string): string {
  return pathname.replace(/\/+$/, '') || '/'
}

export interface Location {
  project: ShellProject
  /** Set on a module's pages, the only ones that belong to one environment */
  module: ShellModule | null
}

/** Which project and module an address is in, or null outside every project */
export function locate(
  pathname: string,
  projects: ShellProject[]
): Location | null {
  const match = PROJECT_PATH.exec(cleanPath(pathname))
  if (!match) return null
  const project = projects.find(
    ({ slug }) => encodeURIComponent(slug) === match[1]
  )
  if (!project) return null
  const [segment] = (match[2] ?? '').split('/')
  return {
    project,
    module: project.modules.find(({ id }) => id === segment) ?? null,
  }
}

/**
 * The environment a module page shows: the one asked for, or the first. Staging comes
 * first by default, so a link that forgets to say opens where a mistake reaches nobody.
 */
export function pickEnvironment<T extends { key: string }>(
  environments: T[],
  wanted: string | null | undefined
): T | undefined {
  return environments.find(({ key }) => key === wanted) ?? environments[0]
}

function adminGroup({ isOwner, canReadActivity }: ShellAccess): NavGroup {
  const items: NavItem[] = []
  if (isOwner) {
    items.push({
      href: OPERATORS_HREF,
      label: 'Người vận hành',
      icon: 'operators',
      keywords: 'operators admin vai tro quyen tai khoan role permission user',
    })
  }
  if (canReadActivity) {
    items.push({
      href: ACTIVITY_HREF,
      label: 'Nhật ký',
      icon: 'activity',
      keywords: 'activity audit log lich su',
    })
  }
  if (isOwner) {
    items.push({
      href: SYSTEM_HREF,
      label: 'Hệ thống',
      icon: 'system',
      keywords: 'system supabase database co so du lieu bien moi truong env',
    })
  }
  return { label: 'Quản trị', items }
}

function projectGroup(
  { slug, name, modules }: ShellProject,
  environment: string | null
): NavGroup {
  return {
    label: name,
    items: [
      { href: projectHref(slug), label: 'Tổng quan', icon: 'overview' },
      ...modules.map((module) => ({
        href: moduleHref(slug, module.id),
        query: environment
          ? `?env=${encodeURIComponent(environment)}`
          : undefined,
        label: module.name,
        icon: module.icon,
      })),
      {
        href: settingsHref(slug),
        label: 'Cài đặt project',
        icon: 'settings' as const,
      },
    ],
  }
}

/**
 * The sidebar for an address. Inside a project its own pages take the middle, with
 * only the modules it has switched on; everywhere else the projects are listed there.
 */
export function buildNav(
  pathname: string,
  projects: ShellProject[],
  access: ShellAccess,
  environment: string | null = null
): NavGroup[] {
  const location = locate(pathname, projects)
  const middle: NavGroup = location
    ? projectGroup(location.project, environment)
    : {
        label: 'Project',
        items: projects
          .filter(({ isArchived }) => !isArchived)
          .map((project) => ({
            href: projectHref(project.slug),
            label: project.name,
            icon: 'project' as const,
            project,
          })),
      }
  return [
    {
      items: [{ href: ADMIN_HOME, label: 'Tất cả project', icon: 'projects' }],
    },
    middle,
    adminGroup(access),
  ].filter(({ items }) => items.length > 0) as NavGroup[]
}

/** The row an address belongs to. Home and a project's overview match only exactly */
export function activeNavHref(
  pathname: string,
  groups: NavGroup[]
): string | null {
  const path = cleanPath(pathname)
  let best: string | null = null
  for (const { href, icon } of groups.flatMap(({ items }) => items)) {
    const exactOnly = icon === 'projects' || icon === 'overview'
    const matches = path === href || (!exactOnly && path.startsWith(`${href}/`))
    if (matches && href.length > (best?.length ?? 0)) best = href
  }
  return best
}

/** The name of the page in the top bar. null where its heading says enough */
export function pageLabel(pathname: string, groups: NavGroup[]): string | null {
  const path = cleanPath(pathname)
  if (path === ACCOUNT_HREF) return 'Tài khoản'
  if (path === NEW_PROJECT_HREF) return 'Thêm project'
  const href = activeNavHref(path, groups)
  const item = groups
    .flatMap(({ items }) => items)
    .find((candidate) => candidate.href === href)
  return item?.label ?? null
}
