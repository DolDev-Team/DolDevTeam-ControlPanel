import { describe, expect, test } from 'bun:test'
import type { ContentObject } from '~/lib/content-fields'
import { emptyContent, tabFields } from '~/lib/content-fields'
import type { ListContent } from '~/lib/content-fields'
import type { Layered } from '~/lib/fields'
import { compareVersions, isVersion, versionOrder } from '~/lib/versions'
import {
  isActionUrl,
  messageBadge,
  messages,
} from '~/modules/announcements/manifest'
import { maintenance, update } from '~/modules/app-control/manifest'
import { flagBadges, flags } from '~/modules/feature-flags/manifest'
import type { DocumentDef } from '~/modules/types'

/** Every refusal of a value, as `path: message` */
function refusals(document: DocumentDef, value: unknown): string[] {
  const result = document.schema.safeParse(value)
  return (result.error?.issues ?? []).map(
    ({ path, message }) => `${path.join('.')}: ${message}`
  )
}

/** The fields a value is refused on */
function refused(document: DocumentDef, value: unknown): string[] {
  const result = document.schema.safeParse(value)
  return (result.error?.issues ?? []).map(({ path }) => path.join('.'))
}

/** A row of a document's list as the form starts it, with some of it filled in */
function rowOf(
  document: { tabs: Parameters<typeof tabFields>[0] },
  id: string,
  values: ContentObject
): ContentObject {
  const [list] = tabFields(document.tabs) as ListContent[]
  return { id, ...(emptyContent(list.of) as ContentObject), ...values }
}

const flag = (values: ContentObject, id = 'a') => rowOf(flags, id, values)
const message = (values: ContentObject, id = 'a') => rowOf(messages, id, values)
const both = (vi: string, en = '') => ({ vi, en })

const JAN_1 = '2027-01-01T00:00:00.000Z'
const JAN_2 = '2027-01-02T00:00:00.000Z'

describe('versions', () => {
  test('are compared number by number, and a missing part is 0', () => {
    expect(compareVersions('1.10', '1.9')).toBe(1)
    expect(compareVersions('1.9.9', '1.10')).toBe(-1)
    expect(compareVersions('1.2', '1.2.0')).toBe(0)
    expect(compareVersions('2.0', '1.99.99')).toBe(1)
    expect(compareVersions('1.2.1', '1.2')).toBe(1)
  })

  test('have two or three numbers and nothing else', () => {
    for (const good of ['1.2', '1.2.3', '0.0.1', '2026.12.25']) {
      expect(isVersion(good)).toBe(true)
    }
    for (const bad of ['', '1', '1.2.3.4', 'v1.2', '1.2-beta', '1.', '1,2']) {
      expect(isVersion(bad)).toBe(false)
    }
  })

  test('say nothing until both are versions', () => {
    expect(versionOrder('2.0', '1.0')).toBe(1)
    expect(versionOrder('', '1.0')).toBeNull()
    expect(versionOrder('2.0', undefined)).toBeNull()
    expect(versionOrder('new', '1.0')).toBeNull()
  })
})

describe('maintenance', () => {
  test('stores the names the app reads', () => {
    const base = {
      enabled: true,
      startsAt: JAN_1,
      endsAt: JAN_2,
      titleVi: 'Đang bảo trì',
      titleEn: 'Under maintenance',
      messageVi: 'Dòng một\nDòng hai',
      messageEn: 'Back soon',
      statusUrl: 'https://status.example.com',
    }
    expect(maintenance.schema.parse({ base, overrides: {} })).toEqual({
      base,
      overrides: {},
    })
  })

  test('ends after it starts', () => {
    const end = 'base.endsAt: Phải sau lúc bắt đầu'
    const window = (startsAt: string, endsAt: string) => ({
      base: { startsAt, endsAt },
      overrides: {},
    })
    expect(refusals(maintenance, window(JAN_2, JAN_1))).toEqual([end])
    expect(refusals(maintenance, window(JAN_1, JAN_1))).toEqual([end])
    expect(refusals(maintenance, window(JAN_1, JAN_2))).toEqual([])
    // Later on the clock of its own zone, and earlier as an instant
    expect(
      refusals(
        maintenance,
        window('2027-01-01T01:00:00Z', '2027-01-01T07:30:00+07:00')
      )
    ).toEqual([end])
  })

  test('is checked on what each platform ends up with', () => {
    // The common end comes before the start only iOS has
    expect(
      refused(maintenance, {
        base: { startsAt: JAN_1, endsAt: '2027-01-01T12:00:00Z' },
        overrides: { ios: { startsAt: JAN_2 }, android: { enabled: true } },
      })
    ).toEqual(['overrides.ios.endsAt'])
    // Wrong for everyone: said once, where it was typed
    expect(
      refused(maintenance, {
        base: { startsAt: JAN_2, endsAt: JAN_1 },
        overrides: { ios: { enabled: true } },
      })
    ).toEqual(['base.endsAt'])
  })

  test('opens only safe pages', () => {
    expect(
      refused(maintenance, {
        base: { statusUrl: 'http://status.example.com' },
        overrides: {},
      })
    ).toEqual(['base.statusUrl'])
  })

  test('says which platform a change reaches', () => {
    const before: Layered = { base: { enabled: false }, overrides: {} }
    const after: Layered = {
      base: { enabled: false, endsAt: JAN_1 },
      overrides: { ios: { enabled: true } },
    }
    expect(maintenance.changes(before, after)).toEqual([
      {
        layer: 'base',
        label: 'Kết thúc lúc',
        before: 'Để trống',
        after: '07:00, 01/01/2027 (giờ Việt Nam)',
      },
      {
        layer: 'ios',
        label: 'Chế độ bảo trì',
        before: 'Theo giá trị chung',
        after: 'Bật',
      },
    ])
  })
})

describe('update', () => {
  const base = (values: Record<string, string>) => ({
    base: values,
    overrides: {},
  })

  test('never asks for more than the newest version', () => {
    expect(
      refused(update, base({ minVersion: '1.10', latestVersion: '1.9' }))
    ).toEqual(['base.minVersion'])
    for (const minVersion of ['1.9', '1.10', '1.10.0']) {
      expect(
        refused(update, base({ minVersion, latestVersion: '1.10' }))
      ).toEqual([])
    }
  })

  test('checks a platform against the common value it falls back to', () => {
    expect(
      refused(update, {
        base: { minVersion: '1.5', latestVersion: '2.0' },
        overrides: {
          ios: { latestVersion: '1.4' },
          android: { minVersion: '2.1' },
          windows: { latestVersion: '1.5' },
        },
      })
    ).toEqual(['overrides.ios.minVersion', 'overrides.android.minVersion'])
  })

  test('compares builds only within one version', () => {
    const builds = { minBuild: '12', latestBuild: '9' }
    expect(
      refused(
        update,
        base({ minVersion: '1.2', latestVersion: '1.2.0', ...builds })
      )
    ).toEqual(['base.minBuild'])
    expect(
      refused(
        update,
        base({ minVersion: '1.2', latestVersion: '1.3', ...builds })
      )
    ).toEqual([])
  })

  test('takes a build as whole-number text, next to its version', () => {
    expect(refused(update, base({ minBuild: '12' }))).toEqual([
      'base.minVersion',
    ])
    expect(refused(update, base({ latestBuild: '12' }))).toEqual([
      'base.latestVersion',
    ])
    for (const minBuild of ['1.5', '-1', '012', 'abc']) {
      expect(refused(update, base({ minVersion: '1.2', minBuild }))).toEqual([
        'base.minBuild',
      ])
    }
  })

  test('refuses a mistyped version by its shape alone', () => {
    expect(
      refusals(update, base({ minVersion: 'v2', latestVersion: '1.0' }))
    ).toEqual(['base.minVersion: Phiên bản phải có dạng 1.2 hoặc 1.2.3'])
  })

  test('sends people only to a safe address', () => {
    expect(
      refused(update, base({ storeUrl: 'http://example.com/app' }))
    ).toEqual(['base.storeUrl'])
    expect(
      refused(update, base({ storeUrl: 'https://apps.apple.com/app/id1' }))
    ).toEqual([])
  })
})

describe('feature flags', () => {
  test('store the names the app reads, all text but the switch and the lists', () => {
    const stored = flags.schema.parse({ items: [flag({ key: 'newHome' })] })
    expect(stored).toEqual({
      items: [
        {
          id: 'a',
          key: 'newHome',
          description: '',
          enabled: false,
          value: '',
          platforms: [],
          minVersion: '',
          maxVersion: '',
          rollout: '',
          testers: [],
          owner: '',
          removeBy: '',
        },
      ],
    })
  })

  test('have a name of their own, in a shape every language can read', () => {
    expect(
      refused(flags, {
        items: [
          flag({ key: 'newHome' }, 'a'),
          flag({ key: 'other' }, 'b'),
          flag({ key: 'newHome' }, 'c'),
        ],
      })
    ).toEqual(['items.2.key'])
    for (const key of ['a', 'newHome', 'pay.v2', 'a_b-c', 'a'.repeat(64)]) {
      expect(refused(flags, { items: [flag({ key })] })).toEqual([])
    }
    for (const key of ['', 'New', '1a', 'có dấu', 'a b', 'a'.repeat(65)]) {
      expect(refused(flags, { items: [flag({ key })] })).toContain(
        'items.0.key'
      )
    }
  })

  test('hold valid JSON when the value looks like it', () => {
    const withValue = (value: string) => ({
      items: [flag({ key: 'a', value })],
    })
    for (const value of ['', 'blue', '12', '{"a": [1]}', '[1, 2]', ' {} ']) {
      expect(refused(flags, withValue(value))).toEqual([])
    }
    for (const value of ['{a: 1}', '[1, 2', '{"a": 1,}', ' { ']) {
      expect(refused(flags, withValue(value))).toEqual(['items.0.value'])
    }
  })

  test('reach a range of versions and a share that exist', () => {
    const only = (values: ContentObject) => ({
      items: [flag({ key: 'a', ...values })],
    })
    expect(
      refused(flags, only({ minVersion: '1.10', maxVersion: '1.9' }))
    ).toEqual(['items.0.maxVersion'])
    expect(
      refused(flags, only({ minVersion: '1.2', maxVersion: '1.2.0' }))
    ).toEqual([])
    for (const rollout of ['', '0', '5', '100']) {
      expect(refused(flags, only({ rollout }))).toEqual([])
    }
    for (const rollout of ['101', '-1', '1.5', '05', '50%']) {
      expect(refused(flags, only({ rollout }))).toEqual(['items.0.rollout'])
    }
    expect(refused(flags, only({ platforms: ['linux'] }))).toEqual([
      'items.0.platforms',
    ])
  })

  test('are everyone’s: a change is on the common layer', () => {
    const before = { items: [flag({ key: 'a', rollout: '5' })] }
    const after = { items: [flag({ key: 'a', rollout: '50', enabled: true })] }
    expect(flags.contentLayer).toBe('base')
    expect(flags.changes(before, after)).toEqual([
      {
        layer: 'base',
        label: 'Các cờ › a › Bật',
        before: 'Tắt',
        after: 'Bật',
      },
      {
        layer: 'base',
        label: 'Các cờ › a › Tỉ lệ người dùng (%)',
        before: '5%',
        after: '50%',
      },
    ])
  })

  test('say in the list whether they are on, and overdue', () => {
    const now = new Date('2027-01-01T12:00:00Z')
    const labels = (values: ContentObject) =>
      flagBadges(flag(values), now).map(({ label }) => label)
    expect(labels({ enabled: true })).toEqual(['Đang bật'])
    expect(labels({ removeBy: '2027-01-01' })).toEqual(['Tắt'])
    expect(labels({ enabled: true, removeBy: '2026-12-31' })).toEqual([
      'Đang bật',
      'Quá hạn gỡ',
    ])
  })
})

describe('announcements', () => {
  const only = (values: ContentObject) => ({ items: [message(values)] })

  test('store the names the app reads', () => {
    const [stored] = (
      messages.schema.parse(only({ dismissible: true })) as {
        items: ContentObject[]
      }
    ).items
    expect(stored).toEqual({
      id: 'a',
      title: both(''),
      body: both(''),
      image: '',
      actionLabel: both(''),
      actionUrl: '',
      style: 'banner',
      enabled: false,
      startsAt: '',
      endsAt: '',
      platforms: [],
      minVersion: '',
      maxVersion: '',
      rollout: '',
      frequency: 'once',
      priority: 'normal',
      dismissible: true,
    })
  })

  test('need a title and a body once they are on, in either language', () => {
    expect(refused(messages, only({ enabled: true }))).toEqual([
      'items.0.title',
      'items.0.body',
    ])
    expect(refused(messages, only({ enabled: false }))).toEqual([])
    expect(
      refused(
        messages,
        only({ enabled: true, title: both('Chào'), body: both('', 'Hello') })
      )
    ).toEqual([])
  })

  test('have a button with both a label and an address, or none', () => {
    const actionUrl = 'https://example.com'
    expect(refused(messages, only({ actionLabel: both('Xem') }))).toEqual([
      'items.0.actionUrl',
    ])
    expect(refused(messages, only({ actionUrl }))).toEqual([
      'items.0.actionLabel',
    ])
    expect(
      refused(messages, only({ actionUrl, actionLabel: both('', 'Open') }))
    ).toEqual([])
    expect(
      refused(
        messages,
        only({ actionUrl: 'http://example.com', actionLabel: both('Xem') })
      )
    ).toEqual(['items.0.actionUrl'])
  })

  test('open a safe page or a place in an app, never code', () => {
    for (const good of [
      'https://example.com/a?b=1',
      'dolshare://settings',
      'com.doldev.share://open/1',
      'itms-apps://apps.apple.com/app/id1',
      'market://details?id=com.doldev.share',
    ]) {
      expect(isActionUrl(good)).toBe(true)
    }
    for (const bad of [
      'http://example.com',
      'https://user:pass@example.com',
      'https://',
      'javascript://%0aalert(1)',
      'JavaScript:alert(1)',
      'data:text/html,hi',
      'file:///etc/passwd',
      'intent://scan/#Intent;end',
      'dolshare://a b',
      'dolshare:',
      '/settings',
      'settings',
    ]) {
      expect(isActionUrl(bad)).toBe(false)
    }
  })

  test('end after they start, for versions in the right order', () => {
    expect(refused(messages, only({ startsAt: JAN_2, endsAt: JAN_1 }))).toEqual(
      ['items.0.endsAt']
    )
    expect(refused(messages, only({ startsAt: JAN_1, endsAt: JAN_2 }))).toEqual(
      []
    )
    expect(refused(messages, only({ startsAt: '2027-01-01T08:00' }))).toEqual([
      'items.0.startsAt',
    ])
    expect(
      refused(messages, only({ minVersion: '2.0', maxVersion: '1.0' }))
    ).toEqual(['items.0.maxVersion'])
  })

  test('take a picture the app can load without a website', () => {
    expect(refused(messages, only({ image: '/images/a.png' }))).toEqual([
      'items.0.image',
    ])
    expect(
      refused(messages, only({ image: 'https://example.com/a.png' }))
    ).toEqual([])
  })

  test('keep one spelling of an instant, whatever zone it came in', () => {
    const { items } = messages.schema.parse(
      only({ startsAt: '2027-01-01T07:00:00+07:00' })
    ) as { items: ContentObject[] }
    expect(items[0].startsAt).toBe(JAN_1)
  })

  test('are everyone’s, with times written out in the list of changes', () => {
    expect(messages.changes(only({}), only({ startsAt: JAN_1 }))).toEqual([
      {
        layer: 'base',
        label: 'Các thông báo › Thông báo 1 › Bắt đầu lúc',
        before: 'Để trống',
        after: '07:00, 01/01/2027 (giờ Việt Nam)',
      },
    ])
  })

  test('say in the list where each one is in its life', () => {
    const now = new Date('2027-01-01T12:00:00Z')
    const label = (values: ContentObject) =>
      messageBadge(message(values), now).label
    expect(label({ enabled: false, endsAt: JAN_1 })).toBe('Tắt')
    expect(label({ enabled: true })).toBe('Đang bật')
    expect(label({ enabled: true, startsAt: JAN_2 })).toBe('Đã lên lịch')
    expect(label({ enabled: true, endsAt: JAN_1 })).toBe('Đã hết hạn')
    expect(label({ enabled: true, startsAt: JAN_1, endsAt: JAN_2 })).toBe(
      'Đang bật'
    )
  })
})
