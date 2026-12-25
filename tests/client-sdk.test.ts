import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'
import { SAMPLE_IDS, samplesFor } from '~/components/admin/integration/samples'
import { integration } from '~/modules/integration/manifest'
import { IntegrationModulePage } from '~/modules/integration/page'
import { findDocument } from '~/modules/registry'
import { deliver } from '~/server/delivery'
import { createClientKey } from '~/server/repositories/client-keys'
import { publishDraft, saveDraft } from '~/server/repositories/documents'
import { listEnvironments, listPlatforms } from '~/server/repositories/projects'
import { loadAccess } from '~/server/repositories/roles'
import { createDolConfig } from '../public/sdk/dol-config'
import type {
  DolConfigOptions,
  DolFetch,
  DolStorage,
} from '../public/sdk/dol-config'
import { addPerson, addProject, startPanel } from './helpers/panel'
import type { Panel } from './helpers/panel'

/** The file every app copies: what it answers, and that nothing makes it throw */

const URL =
  'https://db.example.com/storage/v1/object/public/cp-config/v1/k.json'
const START = Date.parse('2026-12-25T03:00:00Z')
const MINUTE = 60_000
const HOUR = 60 * MINUTE

type Documents = Record<string, Record<string, unknown>>

/** The published file around these values */
function fileOf(documents: Documents) {
  return {
    format: 1,
    project: 'dol-share',
    environment: 'production',
    exportedAt: '2026-12-25T02:00:00.000Z',
    documents: Object.fromEntries(
      Object.entries(documents).map(([module, values]) => [
        module,
        Object.fromEntries(
          Object.entries(values).map(([key, value]) => [
            key,
            { number: 1, publishedAt: '2026-12-25T02:00:00.000Z', value },
          ])
        ),
      ])
    ),
  }
}

/** A store that can be filled before, and read after */
function memory(): DolStorage & { values: Map<string, string> } {
  const values = new Map<string, string>()
  return {
    values,
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => {
      values.set(key, value)
    },
  }
}

/** A network, a clock and a store the test holds in its hand */
function world(documents: Documents = {}) {
  const state = {
    time: START,
    body: JSON.stringify(fileOf(documents)),
    status: 200,
    etag: '"one"' as string | null,
    online: true,
    sent: [] as Record<string, string>[],
  }
  const storage = memory()
  const fetch: DolFetch = async (_url, { headers }) => {
    state.sent.push(headers)
    if (!state.online) throw new TypeError('Network request failed')
    const isSame =
      state.etag !== null && headers['If-None-Match'] === state.etag
    const status = isSame ? 304 : state.status
    return {
      ok: status === 200,
      status,
      headers: { get: (name) => (name === 'etag' ? state.etag : null) },
      text: async () => (isSame ? '' : state.body),
    }
  }
  return {
    state,
    storage,
    publish: (next: Documents, etag = '"two"') => {
      state.body = JSON.stringify(fileOf(next))
      state.etag = etag
    },
    /** One start of the app. The store survives from one to the next */
    open: (options: Partial<DolConfigOptions> = {}) =>
      createDolConfig({
        url: URL,
        platform: 'ios',
        version: '1.4.0',
        installId: 'install-1',
        language: 'vi',
        storage,
        fetch,
        now: () => state.time,
        ...options,
      }),
  }
}

const maintenanceOf = (base: object, overrides: object = {}): Documents => ({
  'app-control': { maintenance: { base, overrides } },
})
const updateOf = (base: object, overrides: object = {}): Documents => ({
  'app-control': { update: { base, overrides } },
})
const flagsOf = (...items: object[]): Documents => ({
  'feature-flags': { flags: { items } },
})
const messagesOf = (...items: object[]): Documents => ({
  announcements: { messages: { items } },
})

const NOTHING: ReturnType<typeof answers> = {
  active: false,
  kind: 'none',
  announcements: [],
  settings: {},
}

/** Everything an app would act on, when there is nothing to act on */
function answers(config: ReturnType<typeof createDolConfig>) {
  return {
    active: config.maintenance().active,
    kind: config.update().kind,
    announcements: config.announcements(),
    settings: config.settings(),
  }
}

describe('reading the file', () => {
  test('nothing published, no network or no fetch means nothing to do', async () => {
    const { state, open } = world()
    const config = open()
    expect(answers(config)).toEqual(NOTHING)
    expect(await config.load()).toBe(true)
    expect(answers(config)).toEqual(NOTHING)

    state.online = false
    const offline = open({ storage: undefined })
    expect(await offline.load()).toBe(false)
    expect(answers(offline)).toEqual(NOTHING)
    expect(offline.isEnabled('any')).toBe(false)
    expect(offline.isEnabled('any', true)).toBe(true)
    expect(offline.flagValue('any', 'own')).toBe('own')
  })

  test('offline, the last copy still answers', async () => {
    const { state, open } = world({
      ...flagsOf({ key: 'player', enabled: true }),
      'remote-config': {
        system: {
          base: { apiBaseUrl: 'https://a.example', uploadMaxMb: 5 },
          overrides: { ios: { uploadMaxMb: 9 }, android: { uploadMaxMb: 1 } },
        },
      },
    })
    expect(await open().load()).toBe(true)
    state.online = false
    const next = open()
    expect(await next.load()).toBe(false)
    expect(next.isEnabled('player')).toBe(true)
    expect(next.settings()).toEqual({
      apiBaseUrl: 'https://a.example',
      uploadMaxMb: 9,
    })
  })

  test('the cache is shown before the network answers', async () => {
    const { open, publish } = world(flagsOf({ key: 'a', enabled: true }))
    await open().load()
    publish(flagsOf({ key: 'a', enabled: false }))
    const config = open()
    const seen: boolean[] = []
    const stop = config.subscribe(() => seen.push(config.isEnabled('a')))
    await config.load()
    expect(seen).toEqual([true, false])
    stop()
    await config.refresh()
    expect(seen).toHaveLength(2)
  })

  test('an unchanged file costs a 304, and only outside a browser', async () => {
    const { state, open } = world(flagsOf({ key: 'a', enabled: true }))
    const config = open()
    await config.load()
    expect(await config.refresh()).toBe(true)
    expect(state.sent).toEqual([{}, { 'If-None-Match': '"one"' }])
    expect(config.isEnabled('a')).toBe(true)

    state.sent = []
    const web = open({ platform: 'web' })
    await web.load()
    await web.refresh()
    expect(state.sent).toEqual([{}, {}])
  })

  test('callers at the same moment share one request', async () => {
    const { state, open } = world()
    const config = open()
    await Promise.all([config.load(), config.refresh(), config.refresh()])
    expect(state.sent).toHaveLength(1)
  })

  test('a broken answer keeps the copy in hand', async () => {
    const { state, open } = world(flagsOf({ key: 'a', enabled: true }))
    const config = open()
    await config.load()
    state.etag = '"broken"'
    const bodies = [
      '',
      '<html>',
      'null',
      '[]',
      '{"format":2,"documents":{}}',
      '{"format":1,"documents":[]}',
    ]
    for (const body of bodies) {
      state.body = body
      expect(await config.refresh(), body).toBe(false)
      expect(config.isEnabled('a'), body).toBe(true)
    }
    state.status = 400
    expect(await config.refresh()).toBe(false)
    expect(config.isEnabled('a')).toBe(true)
  })

  test('wrong shapes inside a good file are nothing to do', async () => {
    const odd = [null, 7, 'text', [], { items: 'x' }, { items: [null, 3, {}] }]
    for (const value of odd) {
      const { open } = world({
        'app-control': { maintenance: value, update: value },
        'feature-flags': { flags: value },
        announcements: { messages: value },
        'remote-config': { system: value },
      })
      const config = open()
      await config.load()
      expect(answers(config)).toEqual(NOTHING)
      expect(config.isEnabled('a', true)).toBe(true)
    }
  })

  test('a store that fails, or holds rubbish, costs only the cache', async () => {
    const { open, storage } = world(flagsOf({ key: 'a', enabled: true }))
    const failing: DolStorage = {
      getItem: () => {
        throw new Error('locked')
      },
      setItem: () => Promise.reject(new Error('full')),
    }
    const config = open({ storage: failing })
    expect(await config.load()).toBe(true)
    expect(config.isEnabled('a')).toBe(true)

    await open().load()
    for (const key of storage.values.keys()) storage.values.set(key, '{oops')
    expect(await open().load()).toBe(true)
  })

  test('two environments on one device do not share a cache', async () => {
    const { state, open } = world(flagsOf({ key: 'a', enabled: true }))
    await open().load()
    state.online = false
    const staging = open({ url: `${URL}?staging` })
    await staging.load()
    expect(staging.isEnabled('a')).toBe(false)
  })

  test('a server that never answers does not hold the app', async () => {
    const { open } = world()
    const config = open({
      timeoutMs: 20,
      fetch: () => new Promise(() => undefined),
    })
    expect(await config.load()).toBe(false)
  })

  test('a listener that throws does not stop the others', async () => {
    const config = world().open()
    let calls = 0
    config.subscribe(() => {
      throw new Error('mistake in the app')
    })
    config.subscribe(() => {
      calls += 1
    })
    await config.load()
    expect(calls).toBeGreaterThan(0)
  })
})

describe('maintenance', () => {
  const on = {
    enabled: true,
    titleVi: 'Đang bảo trì',
    titleEn: 'Maintenance',
    messageVi: 'Quay lại sau nhé',
  }

  test('starts and ends by the clock, without a new file', async () => {
    const { state, open } = world(
      maintenanceOf({
        ...on,
        startsAt: '2026-12-25T10:10:00+07:00',
        endsAt: '2026-12-25T10:30:00+07:00',
      })
    )
    const config = open()
    await config.load()
    expect(config.maintenance().active).toBe(false)
    state.time = START + 10 * MINUTE
    expect(config.maintenance()).toEqual({
      active: true,
      title: 'Đang bảo trì',
      message: 'Quay lại sau nhé',
      statusUrl: null,
      endsAt: '2026-12-25T10:30:00+07:00',
    })
    state.time = START + 30 * MINUTE
    expect(config.maintenance().active).toBe(false)
  })

  test('one platform can differ from the common value', async () => {
    const { open } = world(
      maintenanceOf(on, { android: { enabled: false }, macos: {} })
    )
    const active = async (platform: DolConfigOptions['platform']) => {
      const config = open({ platform })
      await config.load()
      return config.maintenance().active
    }
    expect(await active('ios')).toBe(true)
    expect(await active('macos')).toBe(true)
    expect(await active('android')).toBe(false)
  })

  test('without an end it lets go of a phone that stays offline', async () => {
    const { state, open } = world(maintenanceOf(on))
    await open().load()
    state.online = false
    const config = open()
    await config.load()
    expect(config.maintenance().active).toBe(true)
    state.time = START + HOUR + 1
    expect(config.maintenance().active).toBe(false)
    // Nor does a clock somebody moved back hold it
    state.time = START - 2 * HOUR
    expect(config.maintenance().active).toBe(false)
  })

  test('every confirmation, a 304 too, starts the hour again', async () => {
    const { state, open } = world(maintenanceOf(on))
    const config = open()
    await config.load()
    state.time = START + 50 * MINUTE
    await config.refresh()
    state.time = START + 100 * MINUTE
    expect(config.maintenance().active).toBe(true)
    // It is remembered across a restart as well
    state.online = false
    const next = open()
    await next.load()
    expect(next.maintenance().active).toBe(true)
  })

  test('texts: Vietnamese for vi, English for the rest, or what there is', async () => {
    const { open } = world(maintenanceOf(on))
    let language = 'vi-VN'
    const config = open({ language: () => language })
    await config.load()
    expect(config.maintenance().title).toBe('Đang bảo trì')
    for (language of ['en', 'ja-JP', '']) {
      expect(config.maintenance().title).toBe('Maintenance')
      expect(config.maintenance().message).toBe('Quay lại sau nhé')
    }
  })
})

describe('update', () => {
  const rule = {
    minVersion: '1.9',
    latestVersion: '1.10.0',
    storeUrl: 'https://apps.apple.com/app/id1',
    messageVi: 'Có bản mới',
  }

  /** What one app is told */
  async function kindOf(
    documents: Documents,
    options: Partial<DolConfigOptions>
  ) {
    const config = world(documents).open(options)
    await config.load()
    return config.update().kind
  }

  test('required below the lowest, optional below the newest', async () => {
    const kinds = {
      '1.8.9': 'required',
      '1.9': 'optional',
      '1.9.0': 'optional',
      '1.10': 'none',
      '1.11.0': 'none',
      'v1.2.0-beta.1': 'required',
      dev: 'none',
    }
    for (const [version, kind] of Object.entries(kinds)) {
      expect(await kindOf(updateOf(rule), { version }), version).toBe(
        kind as 'none'
      )
    }
  })

  test('builds count only when the version is the same', async () => {
    const documents = updateOf({
      minVersion: '1.4.0',
      minBuild: '40',
      latestVersion: '1.4.0',
      latestBuild: '42',
    })
    const kind = (version: string, build?: string | number) =>
      kindOf(documents, { version, build })
    expect(await kind('1.4.0', 39)).toBe('required')
    expect(await kind('1.4', '41')).toBe('optional')
    expect(await kind('1.4.0', 42)).toBe('none')
    expect(await kind('1.4.0')).toBe('none')
    expect(await kind('1.3.9', 99)).toBe('required')
    expect(await kind('1.5.0', 1)).toBe('none')
  })

  test('a required one becomes optional once nobody can confirm it', async () => {
    const { state, open } = world(updateOf(rule))
    const config = open({ version: '1.0.0' })
    await config.load()
    expect(config.update()).toEqual({
      kind: 'required',
      message: 'Có bản mới',
      storeUrl: rule.storeUrl,
      latestVersion: '1.10.0',
    })
    state.time = START + 2 * HOUR
    expect(config.update().kind).toBe('optional')
  })

  test('an address that could run code is not handed over', async () => {
    const { open } = world(
      updateOf({ ...rule, storeUrl: 'javascript:alert(1)' })
    )
    const config = open()
    await config.load()
    expect(config.update().storeUrl).toBeNull()
  })
})

describe('flags', () => {
  test('a share reaches about that many, always the same ones, and only grows', async () => {
    const ids = Array.from({ length: 2000 }, (_, i) => `install-${i}`)
    const reached = async (key: string, rollout: string) => {
      const { open } = world(flagsOf({ key, enabled: true, rollout }))
      const found = await Promise.all(
        ids.map(async (installId) => {
          const config = open({ installId, storage: undefined })
          await config.load()
          return config.isEnabled(key)
        })
      )
      return new Set(ids.filter((_, i) => found[i]))
    }
    const quarter = await reached('new-player', '25')
    expect(quarter.size).toBeGreaterThan(2000 * 0.21)
    expect(quarter.size).toBeLessThan(2000 * 0.29)
    expect(await reached('new-player', '25')).toEqual(quarter)

    const half = await reached('new-player', '50')
    expect([...quarter].every((id) => half.has(id))).toBe(true)

    // Another flag picks other people: about a quarter of them are in both
    const other = await reached('other-flag', '25')
    const both = [...quarter].filter((id) => other.has(id)).length
    expect(both / quarter.size).toBeLessThan(0.35)

    expect((await reached('none', '0')).size).toBe(0)
    expect((await reached('all', '100')).size).toBe(2000)
    expect((await reached('everyone', '')).size).toBe(2000)
    expect((await reached('typo', 'abc')).size).toBe(0)
  })

  test('testers are in whatever the share, but not when it is off', async () => {
    const flag = { key: 'a', enabled: true, rollout: '0', testers: ['me'] }
    const isOn = async (item: object, installId: string) => {
      const config = world(flagsOf(item)).open({ installId })
      await config.load()
      return config.isEnabled('a', true)
    }
    expect(await isOn(flag, 'me')).toBe(true)
    expect(await isOn(flag, 'you')).toBe(false)
    expect(await isOn({ ...flag, enabled: false }, 'me')).toBe(false)
    expect(await isOn({ ...flag, platforms: ['android'] }, 'me')).toBe(false)
  })

  test('platforms and versions', async () => {
    const { open } = world(
      flagsOf({
        key: 'a',
        enabled: true,
        platforms: ['ios', 'macos'],
        minVersion: '1.2',
        maxVersion: '1.10',
      })
    )
    const isOn = async (options: Partial<DolConfigOptions>) => {
      const config = open(options)
      await config.load()
      return config.isEnabled('a')
    }
    expect(await isOn({ version: '1.2.0' })).toBe(true)
    expect(await isOn({ version: '1.10.0' })).toBe(true)
    expect(await isOn({ version: '1.1.9' })).toBe(false)
    expect(await isOn({ version: '1.10.1' })).toBe(false)
    expect(await isOn({ version: 'dev' })).toBe(false)
    expect(await isOn({ platform: 'android' })).toBe(false)
  })

  test('a value comes in the shape the app expects, or not at all', async () => {
    const on = { enabled: true }
    const config = world(
      flagsOf(
        { ...on, key: 'text', value: 'blue' },
        { ...on, key: 'number', value: '12' },
        { ...on, key: 'json', value: '{"size":3}' },
        { ...on, key: 'broken', value: '{"size":' },
        { ...on, key: 'empty', value: '' },
        { key: 'off', enabled: false, value: 'red' }
      )
    ).open()
    await config.load()
    expect(config.flagValue('text', 'red')).toBe('blue')
    expect(config.flagValue('number', 5)).toBe(12)
    expect(config.flagValue('text', 5)).toBe(5)
    expect(config.flagValue('json', { size: 1 })).toEqual({ size: 3 })
    expect(config.flagValue('json', [1])).toEqual([1])
    expect(config.flagValue('broken', { size: 1 })).toEqual({ size: 1 })
    expect(config.flagValue('empty', 'own')).toBe('own')
    expect(config.flagValue('off', 'own')).toBe('own')
    expect(config.flagValue('missing', true)).toBe(true)
  })
})

describe('announcements', () => {
  const message = (id: string, more: object = {}) => ({
    id,
    enabled: true,
    title: { vi: `Tin ${id}`, en: `News ${id}` },
    body: { vi: '', en: '' },
    style: 'banner',
    frequency: 'once',
    priority: 'normal',
    dismissible: true,
    ...more,
  })
  const idsOf = (config: ReturnType<typeof createDolConfig>) =>
    config.announcements().map(({ id }) => id)

  test('high priority first, without what is off, over or empty', async () => {
    const config = world(
      messagesOf(
        message('a'),
        message('b', { priority: 'high' }),
        message('off', { enabled: false }),
        message('over', { endsAt: '2026-12-25T02:00:00Z' }),
        message('later', { startsAt: '2026-12-26T02:00:00Z' }),
        message('elsewhere', { platforms: ['android'] }),
        message('empty', { title: { vi: '', en: '' } }),
        message('nobody', { rollout: '0' })
      )
    ).open()
    await config.load()
    expect(idsOf(config)).toEqual(['b', 'a'])
    expect(config.announcements()[1]).toEqual({
      id: 'a',
      title: 'Tin a',
      body: '',
      image: null,
      actionLabel: null,
      actionUrl: null,
      style: 'banner',
      priority: 'normal',
      dismissible: true,
    })
  })

  test('once, daily and always come back when they should', async () => {
    const { state, open } = world(
      messagesOf(
        message('once'),
        message('daily', { frequency: 'daily' }),
        message('always', { frequency: 'always' })
      )
    )
    const config = open()
    await config.load()
    for (const id of ['once', 'daily', 'always']) config.dismiss(id)
    expect(idsOf(config)).toEqual([])

    const next = open()
    await next.load()
    expect(idsOf(next)).toEqual(['always'])
    state.time = START + 25 * HOUR
    expect(idsOf(next)).toEqual(['daily', 'always'])
  })

  test('one that may not be closed stays, until the copy is out of date', async () => {
    const { state, open } = world(
      messagesOf(message('a', { style: 'fullscreen', dismissible: false }))
    )
    const config = open()
    await config.load()
    config.dismiss('a')
    expect(config.announcements()[0].dismissible).toBe(false)
    state.time = START + 2 * HOUR
    expect(config.announcements()[0].dismissible).toBe(true)
    config.dismiss('a')
    expect(idsOf(config)).toEqual([])
  })

  test('a button needs both its words and somewhere to go', async () => {
    const actionLabel = { vi: 'Xem', en: 'Open' }
    const config = world(
      messagesOf(
        message('a', { actionLabel, actionUrl: 'dolshare://plans' }),
        message('b', { actionLabel, actionUrl: 'javascript:alert(1)' })
      )
    ).open()
    await config.load()
    expect(
      config.announcements().map(({ actionLabel: label }) => label)
    ).toEqual(['Xem', null])
  })
})

describe('the samples', () => {
  const samples = samplesFor(URL)

  test('carry the address, and nothing is left to fill in', () => {
    expect(samples.map(({ id }) => id)).toEqual([...SAMPLE_IDS])
    for (const { id, files, notes } of samples) {
      const text = [...notes, ...files.map(({ code }) => code)].join('\n')
      expect(text, id).toContain(URL)
      expect(text, id).not.toMatch(/__[A-Z]+__/)
    }
  })

  test('are code a compiler can read', () => {
    const compiler = new Bun.Transpiler({ loader: 'tsx' })
    for (const { files } of samples) {
      for (const { label, code } of files) {
        if (!/\.tsx?$/.test(label)) continue
        expect(() => compiler.transformSync(code), label).not.toThrow()
      }
    }
  })
})

describe('the page Tích hợp', () => {
  let panel: Panel
  beforeAll(async () => {
    panel = await startPanel()
  })
  afterAll(() => panel.stop())

  test('gives the address, says what to publish, and shows no server key', async () => {
    const { db } = panel
    const person = await addPerson(db, 'an', { isOwner: true })
    const project = await addProject(db, person, 'dol-share', [
      'remote-config',
      'integration',
    ])
    const [environment] = await listEnvironments(db, project.id)
    const server = await createClientKey(
      db,
      {
        projectId: project.id,
        environmentId: environment.id,
        kind: 'server',
        name: 'CI',
      },
      person
    )
    const page = {
      admin: {
        id: person.id,
        email: person.email,
        name: person.name,
        isOwner: true,
        ...(await loadAccess(db, person)),
        mustChangePassword: false,
      },
      db,
      project,
      platforms: await listPlatforms(db, project.id),
      environments: [environment],
      environment,
      module: integration,
      segments: [],
      query: {},
    }
    const draw = async () =>
      renderToStaticMarkup(await IntegrationModulePage(page))

    const empty = await draw()
    expect(empty).toContain('chưa xuất bản gì')
    expect(empty).toContain('/admin/p/dol-share/remote-config?env=')
    expect(empty).toContain('/cp-config/v1/')
    expect(empty).toContain('/sdk/dol-config.ts')
    expect(empty).not.toContain(server.value)

    const definition = findDocument('remote-config', 'system')
    if (!definition) throw new Error('No remote-config/system')
    const address = {
      projectId: project.id,
      environmentId: environment.id,
      module: 'remote-config',
      definition,
    }
    const value = { base: { uploadMaxMb: 7 }, overrides: {} }
    const draft = await saveDraft(db, address, value, {
      actor: person,
      expectedUpdatedAt: null,
    })
    await publishDraft(db, address, draft, {
      actor: person,
      expectedUpdatedAt: draft.updatedAt ?? '',
    })
    expect((await deliver(db, project, environment)).problem).toBeNull()

    const live = await draw()
    expect(live).toContain('Đã cập nhật')
    expect(live).not.toContain('chưa xuất bản gì')

    // The real file, read by the real client from the address on the page
    const url = /http[^<"]+\/cp-config\/v1\/[^<"]+\.json/.exec(live)?.[0] ?? ''
    const config = createDolConfig({
      url,
      platform: 'ios',
      version: '1.0.0',
      installId: 'one',
    })
    expect(await config.load()).toBe(true)
    expect(config.settings()).toEqual({ uploadMaxMb: 7 })
  })
})
