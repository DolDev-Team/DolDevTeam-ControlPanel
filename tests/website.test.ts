import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from 'bun:test'
import { existsSync } from 'node:fs'
import { createHmac } from 'node:crypto'
import * as connectorTestRoute from '~/app/api/admin/projects/[project]/connectors/[id]/test/route'
import * as connectorsRoute from '~/app/api/admin/projects/[project]/connectors/route'
import * as deliveryRoute from '~/app/api/admin/projects/[project]/env/[env]/delivery/route'
import * as publishRoute from '~/app/api/admin/projects/[project]/env/[env]/documents/[module]/[key]/publish/route'
import * as documentRoute from '~/app/api/admin/projects/[project]/env/[env]/documents/[module]/[key]/route'
import * as previewRoute from '~/app/api/admin/projects/[project]/env/[env]/preview/route'
import * as keyRoute from '~/app/api/admin/projects/[project]/keys/[id]/route'
import * as mediaFileRoute from '~/app/api/admin/projects/[project]/media/[file]/route'
import * as mediaRoute from '~/app/api/admin/projects/[project]/media/route'
import type { ContentObject } from '~/lib/content-fields'
import defaults from '~/modules/website/defaults.json'
import { website } from '~/modules/website/manifest'
import { sniffImage } from '~/server/media'
import { listClientKeys } from '~/server/repositories/client-keys'
import type { Project } from '~/server/repositories/projects'
import { addressId } from '~/server/sites'
import {
  PASSWORD,
  addPerson,
  addProject,
  call,
  startPanel,
} from './helpers/panel'
import type { Panel, Person } from './helpers/panel'

let panel: Panel
let owner: Person
let project: Project

beforeAll(async () => {
  panel = await startPanel()
})
afterAll(() => panel.stop())
beforeEach(async () => {
  await panel.reset()
  owner = await addPerson(panel.db, 'owner', { isOwner: true })
  project = await addProject(panel.db, owner, 'website', ['website'])
})

const SECRET = 'khoa-chung-chi-de-test-000000000000'
const ENV = 'production'

const params = (extra: Record<string, string> = {}) => ({
  project: project.slug,
  env: ENV,
  ...extra,
})

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))

const readDocument = (key: string, person = owner) =>
  call(documentRoute.GET, {
    person,
    params: params({ module: 'website', key }),
  })

/** The text the website ships with, changed: the same text again is not a release */
const changed = {
  home: () => {
    const home = copy(defaults.home)
    home.hero.primaryCta.en = 'Changed'
    return home
  },
  contact: () => {
    const contact = copy(defaults.contact)
    contact.page.title.en = 'Changed'
    return contact
  },
}

/** Saves a draft over whatever is there */
async function save(key: string, value: unknown, person = owner) {
  const { data } = await readDocument(key)
  return call(documentRoute.PUT, {
    method: 'PUT',
    person,
    params: params({ module: 'website', key }),
    body: { value, expectedUpdatedAt: data.updatedAt },
  })
}

async function publish(key: string, person = owner) {
  const { data } = await readDocument(key)
  return call(publishRoute.POST, {
    method: 'POST',
    person,
    params: params({ module: 'website', key }),
    body: { expectedUpdatedAt: data.updatedAt, currentPassword: PASSWORD },
  })
}

async function release(key: string, value: unknown) {
  const saved = await save(key, value)
  expect(saved.error).toBeUndefined()
  const published = await publish(key)
  expect(published.error).toBeUndefined()
  return published.data
}

async function address(): Promise<string> {
  const { data } = await call(deliveryRoute.GET, {
    person: owner,
    params: params(),
  })
  return data.addresses[0]
}

const state = async () =>
  (await call(deliveryRoute.GET, { person: owner, params: params() })).data
    .state

/** A website with the one route the panel talks to */
function startSite(content: () => string) {
  const asked: string[] = []
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(request) {
      if (new URL(request.url).pathname !== '/api/revalidate') {
        return new Response('', { status: 404 })
      }
      if (request.headers.get('authorization') !== `Bearer ${SECRET}`) {
        return Response.json({ ok: false }, { status: 401 })
      }
      asked.push(request.method)
      return Response.json({ ok: true, content: content() })
    },
  })
  return {
    asked,
    url: `http://127.0.0.1:${server.port}`,
    stop: () => server.stop(true),
  }
}

const connect = (url: string, secret = SECRET) =>
  call(connectorsRoute.POST, {
    method: 'POST',
    person: owner,
    params: params(),
    body: {
      type: 'website',
      name: 'Web thử',
      environmentId: null,
      config: { url },
      secret,
      expiresAt: null,
    },
  })

const IMAGE_BASE =
  'https://abcd.supabase.co/storage/v1/object/public/cp-media/website'

/** A project with every box filled in */
const fullItem = {
  ...copy(defaults.apps.items[0]),
  id: 'full',
  slug: 'du-an-day-du',
  name: 'Dự án đầy đủ',
  featured: false,
  status: 'live',
  category: { vi: 'Tiện ích', en: 'Utilities' },
  headline: { vi: 'Chỉ có tiếng Việt', en: '' },
  icon: `${IMAGE_BASE}/0123456789abcdef-512x512-icon.png`,
  visual: '',
  features: [{ vi: 'Một', en: 'One' }],
  howItWorks: [{ vi: 'Bước một', en: 'Step one' }],
  faq: [
    {
      question: { vi: 'Hỏi?', en: 'Ask?' },
      answer: { vi: 'Đáp', en: 'Answer' },
    },
  ],
  screenshots: [
    {
      image: {
        url: `${IMAGE_BASE}/fedcba9876543210-1170x2532-man-hinh.png`,
        width: 1170,
        height: 2532,
      },
      alt: { vi: 'Màn hình chính', en: 'Home screen' },
    },
  ],
  stores: [
    { store: 'google_play', url: 'https://play.google.com/store/apps/x' },
    { store: 'macos', url: 'https://example.com/app.dmg' },
    { store: 'windows', url: '' },
    { store: 'web', url: 'https://example.com/' },
  ],
  releaseUrl: 'https://example.com/latest.json',
  keepLegalPages: true,
  packageName: 'com.example.full',
  policyUpdatedAt: '2026-12-01',
  containsAds: true,
  requiresAccount: true,
  collectedData: [{ type: 'Email', purpose: 'Sign in', optional: false }],
  thirdPartyServices: ['admob', 'firebase_auth'],
  permissions: [{ name: 'Camera', reason: 'Scan codes' }],
  accountDeletion: {
    inAppSteps: ['Open Settings'],
    deletedData: ['Profile'],
    retainedData: [{ data: 'Invoices', reason: 'Tax law', period: '5 years' }],
    processingTime: 'within 30 days',
  },
}

const allDocuments: Record<string, ContentObject> = {
  apps: { items: [...copy(defaults.apps.items), fullItem] },
  home: changed.home(),
  contact: changed.contact(),
  brand: {
    ...copy(defaults.brand),
    seo: { ...copy(defaults.brand.seo), twitterSite: '@doldevteam' },
  },
  developer: {
    developer: {
      ...copy(defaults.developer.developer),
      adMobPublisherIds: ['pub-1234567890123456'],
    },
  },
  portfolio: {
    ...copy(defaults.portfolio),
    projects: copy(defaults.portfolio.projects).reverse(),
  },
}

describe('what the documents allow', () => {
  const [apps] = website.documents
  const problems = (items: unknown[]) => {
    const result = apps.schema.safeParse({ items })
    return result.success
      ? []
      : result.error.issues.map((issue) => issue.path.join('.'))
  }

  test('the text the website ships with is valid everywhere', () => {
    expect(website.documents.map(({ key }) => key).sort()).toEqual(
      Object.keys(defaults).sort()
    )
    expect(problems([fullItem])).toEqual([])
  })

  test('two projects may not share an address, nor both be featured', () => {
    const other = { ...fullItem, id: 'other', featured: true }
    expect(problems([{ ...fullItem, featured: true }, other]).sort()).toEqual([
      'items.1.featured',
      'items.1.slug',
    ])
  })

  test('a released project needs somewhere to get it, each place once', () => {
    expect(
      problems([
        { ...fullItem, stores: [{ store: 'web', url: '' }], releaseUrl: '' },
      ])
    ).toEqual(['items.0.stores'])
    expect(problems([{ ...fullItem, stores: [] }])).toEqual([])
    expect(
      problems([{ ...fullItem, releaseUrl: 'http://example.com/latest.json' }])
    ).toEqual(['items.0.releaseUrl'])
    const twice = { store: 'web', url: 'https://example.com/' }
    expect(problems([{ ...fullItem, stores: [twice, twice] }])).toEqual([
      'items.0.stores.1.store',
    ])
  })

  test('a public project says what it is; a hidden one may be half written', () => {
    const empty = { vi: '', en: '' }
    const half = { ...fullItem, headline: empty, description: empty }
    expect(problems([half])).toEqual([
      'items.0.headline',
      'items.0.description',
    ])
    expect(problems([{ ...half, published: false }])).toEqual([])
  })

  test.each(['Dol', 'a_b', 'a/b', '../x', '-a', 'a-', 'ă', ''])(
    'refuses the address %j',
    (slug) => {
      expect(problems([{ ...fullItem, slug }])).toEqual(['items.0.slug'])
    }
  )
})

describe('publishing', () => {
  test('the file holds what is published, never a draft', async () => {
    expect(await state()).not.toBe('current')
    const home = copy(defaults.home)
    home.hero.primaryCta.en = 'First'
    const { delivery } = await release('home', home)
    expect(delivery).toEqual({ stored: true, problem: null, sites: [] })
    home.hero.primaryCta.en = 'Still a draft'
    await save('home', home)
    const file = await (await fetch(await address())).json()
    expect(file).toMatchObject({
      format: 1,
      project: 'website',
      environment: ENV,
    })
    expect(Object.keys(file.documents.website)).toEqual(['home'])
    expect(file.documents.website.home.value.hero.primaryCta.en).toBe('First')
    expect(JSON.stringify(file)).not.toContain('Still a draft')
    expect(await state()).toBe('current')
  })

  test('revoking the key takes the file away', async () => {
    await release('home', changed.home())
    const url = await address()
    expect((await fetch(url)).ok).toBe(true)
    const keys = await listClientKeys(panel.db, project.id)
    const key = keys.find(({ publicValue }) =>
      url.includes(String(publicValue))
    )
    const answer = await call(keyRoute.DELETE, {
      method: 'DELETE',
      person: owner,
      params: params({ id: String(key?.id) }),
      body: { currentPassword: PASSWORD },
    })
    expect(answer.error).toBeUndefined()
    expect((await fetch(url)).ok).toBe(false)
    expect(await state()).toBe('no_key')
  })

  test('a store address can neither change nor go once it is out', async () => {
    await release('apps', allDocuments.apps)
    const renamed = copy(allDocuments.apps) as { items: ContentObject[] }
    renamed.items[1].slug = 'ten-khac'
    const { error } = await save('apps', renamed)
    expect(Object.keys(error?.fieldErrors ?? {})).toEqual([
      'value.items.1.slug',
    ])
    const without = { items: renamed.items.slice(0, 1) }
    expect((await save('apps', without)).status).toBe(422)
  })
})

/**
 * The website's own tests read this same file, as tests/fixtures/control-panel.json in
 * its repository. When this test fails because the content changed on purpose, run
 * `UPDATE_FIXTURES=1 bun test tests/website.test.ts` and copy the file over.
 */
test('the file a website reads, with everything filled in', async () => {
  for (const [key, value] of Object.entries(allDocuments)) {
    await release(key, value)
  }
  const file = await (await fetch(await address())).json()
  file.exportedAt = '2026-12-19T00:00:00.000Z'
  for (const document of Object.values<any>(file.documents.website)) {
    document.publishedAt = file.exportedAt
  }
  const path = 'tests/fixtures/website-file.json'
  const text = `${JSON.stringify(file, null, 2)}\n`
  if (process.env.UPDATE_FIXTURES === '1' || !existsSync(path)) {
    await Bun.write(path, text)
  }
  expect(JSON.parse(await Bun.file(path).text())).toEqual(file)
})

describe('a connected website', () => {
  test('is told about each release, and checked by what it reads', async () => {
    await release('contact', changed.contact())
    let content = ''
    const site = startSite(() => content)
    try {
      const { data: connector } = await connect(site.url)
      const check = () =>
        call(connectorTestRoute.POST, {
          method: 'POST',
          person: owner,
          params: params({ id: connector.id }),
        })
      expect(JSON.stringify((await check()).data)).toContain('CONTENT_URL')
      content = addressId('https://elsewhere.example/v1/x.json')
      expect(JSON.stringify((await check()).data)).toContain('nơi khác')
      content = addressId(await address())
      expect(JSON.stringify((await check()).data)).toContain('đúng nội dung')

      site.asked.length = 0
      const { delivery } = await release('home', changed.home())
      expect(delivery.sites).toEqual([
        { name: 'Web thử', ok: true, message: expect.any(String) },
      ])
      expect(site.asked).toEqual(['POST'])
    } finally {
      site.stop()
    }
  })

  test('one that is down or has another secret costs a message, not the release', async () => {
    const site = startSite(() => '')
    await connect(site.url, 'khoa-khac-hoan-toan-11111111111111')
    const refused = await release('home', changed.home())
    expect(refused.delivery.stored).toBe(true)
    expect(refused.delivery.sites[0].ok).toBe(false)
    expect(refused.delivery.sites[0].message).toContain('CONTENT_SECRET')
    site.stop()
    const down = await release('contact', changed.contact())
    expect(down.publishedNumber).toBe(1)
    expect(down.delivery.sites[0].ok).toBe(false)
  })

  test('a preview link shows the draft, signed, and changes nothing public', async () => {
    const site = startSite(() => '')
    try {
      await connect(site.url)
      const home = copy(defaults.home)
      home.hero.primaryCta.en = 'Only in the preview'
      await save('home', home)
      const { data } = await call(previewRoute.POST, {
        method: 'POST',
        person: owner,
        params: params(),
        body: { module: 'website', path: '/apps/dolshare' },
      })
      const link = new URL(data.links[0].url)
      expect(link.origin + link.pathname).toBe(`${site.url}/api/preview`)
      expect(link.searchParams.get('path')).toBe('/apps/dolshare')
      const [payload, signature] = String(link.searchParams.get('token')).split(
        '.'
      )
      expect(signature).toBe(
        createHmac('sha256', SECRET)
          .update(`preview.${payload}`)
          .digest('base64url')
      )
      const { file, exp } = JSON.parse(
        Buffer.from(payload, 'base64url').toString()
      )
      expect(file).toMatch(/^[0-9a-f]{48}$/)
      expect(exp).toBeGreaterThan(Date.now())
      const preview = await fetch(
        new URL(`../preview/${file}.json`, await address())
      )
      expect(await preview.text()).toContain('Only in the preview')
      expect((await fetch(await address())).ok).toBe(false)
    } finally {
      site.stop()
    }
  })

  test.each(['//evil.example', '/api/revalidate', 'https://evil.example'])(
    'a preview never opens %s',
    async (path) => {
      const answer = await call(previewRoute.POST, {
        method: 'POST',
        person: owner,
        params: params(),
        body: { module: 'website', path },
      })
      expect(answer.status).toBe(422)
    }
  )
})

describe('images', () => {
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]

  const upload = async (bytes: number[], person = owner) => {
    const request = new Request('http://localhost:3000/api/admin/test', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
        cookie: person.cookie,
        'x-file-name': encodeURIComponent('Ảnh đẹp.PNG'),
        'x-image-width': '30',
        'x-image-height': '20',
      },
      body: new Uint8Array(bytes),
    })
    const { NextRequest } = await import('next/server')
    const response = await mediaRoute.POST(new NextRequest(request), {
      params: Promise.resolve(params()),
    })
    return { status: response.status, body: (await response.json()) as any }
  }
  const remove = (file: string) =>
    call(mediaFileRoute.DELETE, {
      method: 'DELETE',
      person: owner,
      params: params({ file }),
    })

  test('are kept once, under a name that says what they are', async () => {
    const first = await upload(PNG)
    expect(first.status).toBe(201)
    expect(first.body.data.item).toMatchObject({
      name: 'anh-dep.png',
      width: 30,
      height: 20,
    })
    expect((await upload(PNG)).status).toBe(200)
    const { data } = await call(mediaRoute.GET, {
      person: owner,
      params: params(),
    })
    expect(data.items).toHaveLength(1)
    expect((await fetch(data.items[0].url)).headers.get('content-type')).toBe(
      'image/png'
    )
  })

  test('a page dressed as an image is refused', async () => {
    const page = [...new TextEncoder().encode('<html><script></script>')]
    expect((await upload(page)).status).toBe(422)
    expect(sniffImage(new TextEncoder().encode('<?xml ?>\n<svg />'))).toEqual({
      contentType: 'image/svg+xml',
      extension: 'svg',
    })
  })

  test('one in use stays, also when only a draft uses it', async () => {
    const { item } = (await upload(PNG)).body.data
    const brand = copy(defaults.brand)
    brand.brand.logo = item.url
    await save('brand', brand)
    expect((await remove(item.file)).error?.code).toBe('in_use')
    await save('brand', copy(defaults.brand))
    expect((await remove(item.file)).status).toBe(200)
  })
})

test('a project takes its files with it', async () => {
  const { removeProjectFiles } = await import('~/server/delivery')
  await release('home', changed.home())
  const url = await address()
  const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
  await removeProjectFiles(project, {
    keys: (
      await listClientKeys(panel.db, project.id)
    ).map(({ publicValue }) => publicValue),
  })
  expect(warn).not.toHaveBeenCalled()
  warn.mockRestore()
  expect((await fetch(url)).ok).toBe(false)
})
