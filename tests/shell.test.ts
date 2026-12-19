import { describe, expect, test } from 'bun:test'
import {
  activeNavHref,
  buildNav,
  locate,
  pageLabel,
  pickEnvironment,
} from '~/components/admin/shell/nav'
import type { ShellProject } from '~/components/admin/shell/nav'
import {
  buildPaletteEntries,
  searchPalette,
} from '~/components/admin/shell/palette'

const project = (slug: string, extra: Partial<ShellProject> = {}) => ({
  slug,
  name: slug,
  iconUrl: null,
  isArchived: false,
  environments: [
    { key: 'staging', name: 'Staging', isProtected: false },
    { key: 'production', name: 'Production', isProtected: true },
  ],
  modules: [
    { id: 'remote-config', name: 'Cấu hình từ xa', icon: 'sliders' as const },
  ],
  ...extra,
})

const share = project('dol-share', { name: 'Dol Share' })
const bare = project('moi', { name: 'App mới', modules: [] })
const old = project('cu', { name: 'App cũ', isArchived: true })
const projects = [share, bare, old]
const owner = { isOwner: true, canReadActivity: true, canCreateProjects: true }
const member = {
  isOwner: false,
  canReadActivity: false,
  canCreateProjects: false,
}

const labels = (pathname: string, access = owner) =>
  buildNav(pathname, projects, access).map(({ items }) =>
    items.map(({ label }) => label)
  )

describe('the sidebar', () => {
  test('lists live projects outside of one', () => {
    expect(labels('/admin')[1]).toEqual(['Dol Share', 'App mới'])
  })

  test('shows only the modules a project has switched on', () => {
    expect(labels('/admin/p/dol-share')[1]).toEqual([
      'Tổng quan',
      'Cấu hình từ xa',
      'Cài đặt project',
    ])
    expect(labels('/admin/p/moi/settings')[1]).toEqual([
      'Tổng quan',
      'Cài đặt project',
    ])
  })

  test('leaves out what this person may not open', () => {
    expect(labels('/admin', member)).toEqual([
      ['Tất cả project'],
      ['Dol Share', 'App mới'],
    ])
  })

  test('marks one row, the closest', () => {
    const groups = buildNav('/admin/p/dol-share', projects, owner)
    const active = (path: string) => activeNavHref(path, groups)
    expect(active('/admin/p/dol-share/')).toBe('/admin/p/dol-share')
    expect(active('/admin/p/dol-share/remote-config/system')).toBe(
      '/admin/p/dol-share/remote-config'
    )
    expect(active('/admin/account')).toBeNull()
    expect(pageLabel('/admin/account', groups)).toBe('Tài khoản')
  })

  test('a project nobody showed you is not located', () => {
    expect(locate('/admin/p/khac', projects)).toBeNull()
    expect(locate('/admin/p/dol-share/nope', projects)?.module).toBeNull()
  })

  test('a link that forgets the environment opens the first', () => {
    const { environments } = share
    expect(pickEnvironment(environments, 'production')?.key).toBe('production')
    expect(pickEnvironment(environments, 'khac')?.key).toBe('staging')
    expect(pickEnvironment([], 'staging')).toBeUndefined()
  })
})

describe('quick search', () => {
  const entries = buildPaletteEntries('/admin', projects, owner)
  const first = (query: string) => searchPalette(entries, query)[0]?.href

  test('needs no accents', () => {
    expect(first('nhat ky')).toBe('/admin/activity')
    expect(first('cau hinh')).toBe('/admin/p/dol-share/remote-config')
    expect(first('moi truong')).toBe(
      '/admin/p/dol-share/settings?tab=environments'
    )
  })

  test('opens short, and finds an archived project by name only', () => {
    const opening = searchPalette(entries, '').map(({ label }) => label)
    expect(opening).not.toContain('App cũ')
    expect(first('app cu')).toBe('/admin/p/cu')
    expect(entries.some(({ hint }) => hint === 'App cũ')).toBe(false)
  })

  test('offers nothing this person may not open', () => {
    const hrefs = buildPaletteEntries('/admin', projects, member).map(
      ({ href }) => href
    )
    for (const href of [
      '/admin/operators',
      '/admin/system',
      '/admin/activity',
      '/admin/projects/new',
    ]) {
      expect(hrefs).not.toContain(href)
    }
  })
})
