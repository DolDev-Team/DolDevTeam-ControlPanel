import { describe, expect, test } from 'bun:test'
import { randomFillSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { generateEnvLines } from '~/components/admin/setup/secrets'
import { expiryNotices } from '~/server/notices'
import type { Connector } from '~/server/repositories/connectors'

/** Rules of this repo that no type can hold */

const files = (pattern: string) => [...new Bun.Glob(pattern).scanSync('.')]
const textOf = (file: string) => readFileSync(file, 'utf8')

describe('pages', () => {
  test('each one in the panel checks who is asking, by itself', () => {
    const pages = files('src/app/admin/(panel)/**/page.tsx')
    expect(pages.length).toBeGreaterThan(7)
    for (const page of pages) {
      expect(textOf(page), page).toMatch(/await require(Admin|Project)\(/)
    }
  })

  test('none has a loading.tsx, which would turn a 404 into a 200', () => {
    expect(files('src/app/admin/(panel)/**/loading.tsx')).toEqual([])
  })
})

describe('words', () => {
  test('the new way to place tone marks, everywhere', () => {
    const wrong = files('src/**/*.{ts,tsx}').filter((file) =>
      /X(ó)a|x(ó)a|H(ủ)y|h(ủ)y|kh(ó)a|Kh(ó)a|h(ó)a(?![a-zà-ỹ])/.test(
        textOf(file)
      )
    )
    expect(wrong).toEqual([])
  })
})

describe('the values the setup page makes', () => {
  const make = () =>
    generateEnvLines(['APP_ENCRYPTION_KEY', 'ADMIN_PASSWORD'], (bytes) => {
      randomFillSync(bytes)
    })

  test('load from .env exactly as written', () => {
    const [key, email, password] = make().split('\n')
    expect(Buffer.from(key.split(/=(.*)/)[1], 'base64')).toHaveLength(32)
    expect(email).toBe('ADMIN_EMAIL=')
    expect(password).toMatch(/^ADMIN_PASSWORD=[A-Za-z0-9]{24}$/)
    expect(make()).not.toBe(make())
  })
})

describe('keys about to run out', () => {
  const now = Date.parse('2026-12-19T00:00:00Z')
  const DAY = 86_400_000
  const projects = [
    { id: 'a', slug: 'a', name: 'A', isArchived: false, modules: [] },
    { id: 'old', slug: 'old', name: 'Old', isArchived: true, modules: [] },
  ]
  const connector = (name: string, days: number | null, projectId = 'a') =>
    ({
      name,
      projectId,
      expiresAt:
        days === null ? null : new Date(now + days * DAY).toISOString(),
    } as Connector)

  test('come soonest first, without what is fine or archived', () => {
    const notices = expiryNotices(
      [
        connector('Còn lâu', 300),
        connector('Không hạn', null),
        connector('Sắp tới', 5),
        connector('Đã qua', -2),
        connector('Project cũ', 1, 'old'),
      ],
      projects,
      now
    )
    expect(notices.map(({ text }) => text)).toEqual([
      'Đã qua (A) đã hết hạn.',
      'Sắp tới (A) còn 5 ngày.',
    ])
    expect(notices[0].href).toBe('/admin/p/a/settings?tab=connectors')
  })

  test('lead to the guide where there is one to follow', () => {
    const apple = { ...connector('Apple', 5), type: 'apple-sign-in' }
    const hrefs = (modules: string[]) =>
      expiryNotices([apple], [{ ...projects[0], modules }], now).map(
        ({ href }) => href
      )
    expect(hrefs(['app-users'])).toEqual(['/admin/p/a/app-users/apple'])
    expect(hrefs([])).toEqual(['/admin/p/a/settings?tab=connectors'])
  })
})
