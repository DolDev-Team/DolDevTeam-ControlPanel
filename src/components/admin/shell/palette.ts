import { fold } from '~/lib/fold'
import {
  ACCOUNT_HREF,
  ADMIN_HOME,
  NEW_PROJECT_HREF,
  buildNav,
  locate,
  moduleHref,
  projectHref,
  settingsHref,
} from './nav'
import type { NavIcon, ShellAccess, ShellProject } from './nav'

export type PaletteKind = 'here' | 'project' | 'page' | 'action' | 'inside'

export type PaletteIcon = NavIcon | 'plus' | 'account' | 'logout'

/** One row of the command palette */
export interface PaletteEntry {
  id: string
  kind: PaletteKind
  label: string
  /** Quiet text after the label, such as the project a module belongs to */
  hint?: string
  /** Extra text to match, such as a slug */
  keywords?: string
  icon: PaletteIcon
  href?: string
  /** Runs instead of navigating */
  action?: 'logout'
  /** Appears only once someone types, to keep the opening list short */
  searchOnly?: boolean
}

const KIND_LABELS: Record<PaletteKind, string> = {
  here: 'Trong project này',
  project: 'Project',
  page: 'Trang',
  action: 'Tác vụ',
  inside: 'Trang trong project',
}

const SETTINGS_TABS = [
  {
    tab: 'general',
    label: 'Thông tin',
    keywords: 'ten mo ta icon luu tru xoa',
  },
  { tab: 'platforms', label: 'Nền tảng', keywords: 'ios android macos bundle' },
  {
    tab: 'environments',
    label: 'Môi trường',
    keywords: 'staging production environment bao ve',
  },
  { tab: 'keys', label: 'Khoá', keywords: 'client key api sdk' },
  {
    tab: 'connectors',
    label: 'Kết nối',
    keywords: 'connector supabase apple p8 chung chi bi mat secret',
  },
  { tab: 'modules', label: 'Module', keywords: 'bat tat tinh nang' },
]

/** Every page of one project. `kind` says whether it is the one on screen */
function projectEntries(
  project: ShellProject,
  kind: 'here' | 'inside',
  environment: string | null
): PaletteEntry[] {
  const { slug, name, modules } = project
  const hint = kind === 'here' ? undefined : name
  const searchOnly = kind === 'inside'
  return [
    ...(kind === 'here'
      ? [
          {
            id: `overview:${slug}`,
            kind,
            label: 'Tổng quan',
            icon: 'overview' as const,
            href: projectHref(slug),
          },
        ]
      : []),
    ...modules.map((module) => ({
      id: `module:${slug}:${module.id}`,
      kind,
      label: module.name,
      hint,
      keywords: `${slug} ${module.id}`,
      icon: module.icon,
      href: moduleHref(slug, module.id, environment ?? undefined),
      searchOnly,
    })),
    ...SETTINGS_TABS.map(({ tab, label, keywords }) => ({
      id: `settings:${slug}:${tab}`,
      kind,
      label: `Cài đặt: ${label}`,
      hint,
      keywords: `${slug} ${keywords}`,
      icon: 'settings' as const,
      href: settingsHref(slug, tab),
      searchOnly: true,
    })),
  ]
}

/** Every row for this person, with the project on screen first */
export function buildPaletteEntries(
  pathname: string,
  projects: ShellProject[],
  access: ShellAccess,
  environment: string | null = null
): PaletteEntry[] {
  const here = locate(pathname, projects)?.project
  const others = projects.filter((project) => project !== here)
  const pages = buildNav(ADMIN_HOME, [], access).flatMap(({ items }) => items)
  return [
    ...(here ? projectEntries(here, 'here', environment) : []),
    ...others.map(
      (project): PaletteEntry => ({
        id: `project:${project.slug}`,
        kind: 'project',
        label: project.name,
        hint: project.isArchived ? 'Đã lưu trữ' : undefined,
        keywords: project.slug,
        icon: 'project',
        href: projectHref(project.slug),
        searchOnly: project.isArchived,
      })
    ),
    ...pages.map(
      (item): PaletteEntry => ({
        id: `page:${item.href}`,
        kind: 'page',
        label: item.label,
        keywords: item.keywords,
        icon: item.icon,
        href: item.href,
      })
    ),
    ...(access.canCreateProjects
      ? [
          {
            id: 'action:new-project',
            kind: 'action' as const,
            label: 'Thêm project',
            keywords: 'tao moi new app ung dung',
            icon: 'plus' as const,
            href: NEW_PROJECT_HREF,
          },
        ]
      : []),
    {
      id: 'action:password',
      kind: 'action',
      label: 'Đổi mật khẩu',
      keywords: 'tai khoan account password',
      icon: 'account',
      href: ACCOUNT_HREF,
    },
    {
      id: 'action:logout',
      kind: 'action',
      label: 'Đăng xuất',
      keywords: 'logout sign out thoat',
      icon: 'logout',
      action: 'logout',
      searchOnly: true,
    },
    ...others
      .filter(({ isArchived }) => !isArchived)
      .flatMap((project) => projectEntries(project, 'inside', null)),
  ]
}

const MAX_RESULTS = 60

/**
 * How well one entry matches, lower is better, or null for no match. The phrase matches
 * anywhere in the label. Elsewhere each token has to be a word, the last one maybe half
 * typed, so `ung` does not find every page whose keywords contain `dung`.
 */
function matchScore(entry: PaletteEntry, tokens: string[]): number | null {
  const label = fold(entry.label)
  const words = fold(
    [entry.label, entry.hint, entry.keywords].filter(Boolean).join(' ')
  ).split(/\s+/)
  const phrase = tokens.join(' ')
  const lastToken = tokens.length - 1
  const found =
    label.includes(phrase) ||
    tokens.every((token, index) =>
      words.some((word) =>
        index === lastToken ? word.startsWith(token) : word === token
      )
    )
  if (!found) return null
  if (label === phrase) return 0
  if (label.startsWith(phrase)) return 1
  if (label.includes(` ${phrase}`)) return 2
  if (tokens.every((token) => label.includes(token))) return 3
  return 4
}

/**
 * Accent-insensitive search: `nhat ky` finds `Nhật ký` and `d` finds `Đ`. An empty
 * query gives the opening list.
 */
export function searchPalette(
  entries: PaletteEntry[],
  query: string
): PaletteEntry[] {
  const tokens = fold(query).split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return entries.filter((entry) => !entry.searchOnly)
  return entries
    .flatMap((entry, index) => {
      const score = matchScore(entry, tokens)
      return score === null ? [] : [{ entry, index, score }]
    })
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, MAX_RESULTS)
    .map(({ entry }) => entry)
}

export interface PaletteSection {
  kind: PaletteKind
  label: string
  entries: PaletteEntry[]
}

/** Groups results under headings, in the order their best match appears */
export function groupPaletteResults(results: PaletteEntry[]): PaletteSection[] {
  const sections = new Map<PaletteKind, PaletteSection>()
  for (const entry of results) {
    const section = sections.get(entry.kind)
    if (section) section.entries.push(entry)
    else {
      sections.set(entry.kind, {
        kind: entry.kind,
        label: KIND_LABELS[entry.kind],
        entries: [entry],
      })
    }
  }
  return [...sections.values()]
}
