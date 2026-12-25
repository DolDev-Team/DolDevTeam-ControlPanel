import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test'
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import { createElement } from 'react'
import type { ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { FilesAdmin } from '~/components/admin/files/files-admin'
import { UploadForm } from '~/components/admin/files/upload-form'
import {
  FILE_CONTENT_TYPES,
  FILE_MAX_BYTES,
  PLAN_LIMIT_MESSAGE,
  contentTypeOf,
  formatFileSize,
  newFileSchema,
  safeFileName,
  uploadProblem,
} from '~/lib/files'
import type { ProjectFile, UploadStart } from '~/lib/files'
import type { Layer } from '~/lib/platforms'
import { removeProjectFiles } from '~/server/delivery'
import { getServerEnv } from '~/server/env'
import { readTicket, signTicket } from '~/server/files'
import type { UploadTicket } from '~/server/files'
import { FILES_PER_PAGE, listFiles } from '~/server/repositories/files'
import type { Project } from '~/server/repositories/projects'
import {
  PASSWORD,
  addPerson,
  addProject,
  call,
  startPanel,
} from './helpers/panel'
import type { Answer, Panel, Person } from './helpers/panel'

const root = '../src/app/api/admin/projects/[project]/files'
const startRoute = await import(`${root}/route`)
const finishRoute = await import(`${root}/complete/route`)
const fileRoute = await import(`${root}/[id]/route`)

const APK = 'application/vnd.android.package-archive'
const BYTES = 'the bytes of an installer'

let panel: Panel
let owner: Person
let project: Project

beforeAll(async () => {
  panel = await startPanel()
})

afterAll(async () => {
  await panel.stop()
})

beforeEach(async () => {
  await panel.reset()
  owner = await addPerson(panel.db, 'owner', { isOwner: true })
  project = await addProject(panel.db, owner, 'dol-share', ['files'])
})

interface Wanted {
  name?: string
  size?: number
  type?: string
  platform?: string | null
  version?: string | null
  note?: string | null
}

const start = (wanted: Wanted = {}, person = owner, slug = 'dol-share') =>
  call(startRoute.POST, {
    method: 'POST',
    person,
    params: { project: slug },
    body: {
      name: 'Dol Share 1.2 (đẹp).apk',
      size: BYTES.length,
      type: APK,
      platform: 'android',
      version: '1.2',
      note: null,
      ...wanted,
    },
  })

const finish = (ticket: string, person = owner, slug = 'dol-share') =>
  call(finishRoute.POST, {
    method: 'POST',
    person,
    params: { project: slug },
    body: { ticket },
  })

/** What the browser does with the address it was given, holding no key */
const put = (
  { uploadUrl, contentType, maxAge }: UploadStart,
  { body = BYTES, type = contentType }: { body?: string; type?: string } = {}
) =>
  fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': type, 'Cache-Control': `max-age=${maxAge}` },
    body,
  })

/** A file that is really in the store */
async function add(wanted: Wanted = {}): Promise<ProjectFile> {
  const begun = (await start(wanted)).data as UploadStart
  expect((await put(begun)).status).toBe(200)
  const answer = await finish(begun.ticket)
  expect(answer.status).toBe(201)
  return answer.data as ProjectFile
}

const change = (
  method: 'PATCH' | 'DELETE',
  id: string,
  body: unknown,
  person = owner,
  slug = 'dol-share'
): Promise<Answer> =>
  call(fileRoute[method], {
    method,
    person,
    params: { project: slug, id },
    body,
  })

const listed = async () => (await listFiles(panel.db, project.id)).files
const stored = () =>
  [...panel.emulator.storage.objects.keys()].filter((name) =>
    name.startsWith('cp-files/')
  )
const logged = async () =>
  (
    await panel.db.select('audit_logs', { orderBy: [{ column: 'created_at' }] })
  ).filter(({ entity_type: type }) => type === 'file')

describe('an upload', () => {
  test('goes from the browser to Storage, and shows only once it is complete', async () => {
    const answer = await start({ note: ' Bản thử ' })
    expect(answer.status).toBe(201)
    const begun = answer.data as UploadStart
    const url = new URL(begun.uploadUrl)
    expect(url.origin).toBe(panel.emulator.url)
    expect(url.pathname).toMatch(
      /^\/storage\/v1\/object\/upload\/sign\/cp-files\/dol-share\/[0-9a-f]{24}\/Dol-Share-1\.2-dep\.apk$/
    )
    expect(begun.contentType).toBe(APK)
    // The Secret key stays here, whatever the browser is given
    expect(JSON.stringify(begun)).not.toContain(panel.emulator.key)

    expect((await put(begun)).status).toBe(200)
    expect(await listed()).toEqual([])
    expect(await logged()).toEqual([])

    const done = await finish(begun.ticket)
    expect(done.status).toBe(201)
    const file = done.data as ProjectFile
    expect(file).toMatchObject({
      name: 'Dol Share 1.2 (đẹp).apk',
      size: BYTES.length,
      contentType: APK,
      platform: 'android',
      version: '1.2',
      note: 'Bản thử',
      createdBy: 'owner',
    })
    const download = await fetch(file.url)
    expect(await download.text()).toBe(BYTES)
    expect(download.headers.get('content-type')).toBe(APK)
    expect((await listed()).map(({ id }) => id)).toEqual([file.id])
    expect(await logged()).toMatchObject([
      {
        action: 'file.upload',
        module: 'files',
        entity_id: file.id,
        entity_label: file.name,
        after: { size: BYTES.length, platform: 'android', version: '1.2' },
      },
    ])
  })

  test('that never sent its bytes is refused, and can still be finished', async () => {
    const begun = (await start()).data as UploadStart
    const early = await finish(begun.ticket)
    expect(early.status).toBe(422)
    expect(await listed()).toEqual([])
    await put(begun)
    expect((await finish(begun.ticket)).status).toBe(201)
  })

  test('with other bytes than announced is thrown away', async () => {
    const begun = (await start()).data as UploadStart
    expect((await put(begun, { body: `${BYTES}!` })).status).toBe(200)
    expect((await finish(begun.ticket)).status).toBe(422)
    expect(await listed()).toEqual([])
    expect(stored()).toEqual([])
  })

  test('cannot carry a page under the name of an installer', async () => {
    const begun = (await start()).data as UploadStart
    const refused = await put(begun, { type: 'text/html' })
    expect(refused.ok).toBe(false)
    expect(stored()).toEqual([])
    // A type the bucket does take, but not the one of this file
    expect((await put(begun, { type: 'application/pdf' })).status).toBe(200)
    expect((await finish(begun.ticket)).status).toBe(422)
    expect(stored()).toEqual([])
  })

  test('cannot replace a file with the address it was sent to', async () => {
    const begun = (await start()).data as UploadStart
    await put(begun)
    const file = (await finish(begun.ticket)).data as ProjectFile
    const again = await put(begun, { body: 'x'.repeat(BYTES.length) })
    expect(again.ok).toBe(false)
    expect(await (await fetch(file.url)).text()).toBe(BYTES)
  })

  test('over the limit of the plan says so, with no bucket limit in the way', async () => {
    panel.emulator.storage.planLimit = BYTES.length - 1
    const begun = await start()
    expect(begun.status).toBe(201)
    const refused = await put(begun.data as UploadStart)
    expect(uploadProblem(refused.status, await refused.text())).toBe(
      PLAN_LIMIT_MESSAGE
    )
  })
})

describe('a ticket', () => {
  test('works once', async () => {
    const begun = (await start()).data as UploadStart
    await put(begun)
    const [first, second] = await Promise.all([
      finish(begun.ticket),
      finish(begun.ticket),
    ])
    expect([first.status, second.status].sort()).toEqual([201, 409])
    const again = await finish(begun.ticket)
    expect(again.status).toBe(409)
    expect(again.error?.code).toBe('in_use')
    expect(await listed()).toHaveLength(1)
    expect(await logged()).toHaveLength(1)
  })

  test('that was changed, or is for someone or somewhere else, is refused', async () => {
    const other = await addPerson(panel.db, 'other', { isOwner: true })
    await addProject(panel.db, owner, 'dol-notes', ['files'])
    const begun = (await start()).data as UploadStart
    await put(begun)
    const [payload, signature] = begun.ticket.split('.')
    const ticket = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    ) as UploadTicket
    const forged = Buffer.from(
      JSON.stringify({ ...ticket, path: 'dol-notes/x/other.apk' })
    ).toString('base64url')
    for (const text of [
      `${forged}.${signature}`,
      `${payload}.${signature.slice(0, -2)}`,
      `${payload}.`,
      payload,
      'x',
    ]) {
      expect((await finish(text)).status, text.slice(0, 20)).toBe(422)
    }
    expect((await finish(begun.ticket, other)).status).toBe(422)
    expect((await finish(begun.ticket, owner, 'dol-notes')).status).toBe(422)
    expect(await listed()).toEqual([])
    // None of that spoiled the real one
    expect((await finish(begun.ticket)).status).toBe(201)
  })

  test('runs out', () => {
    const holder = { projectId: 'p', operatorId: 'o' }
    const text = signTicket({
      ...holder,
      path: 'p/x/a.zip',
      name: 'a.zip',
      contentType: 'application/zip',
      size: 1,
      platform: null,
      version: null,
      note: null,
      expiresAt: 1000,
    })
    expect(readTicket(text, holder, 999).name).toBe('a.zip')
    expect(() => readTicket(text, holder, 1000)).toThrow()
  })
})

describe('what is taken', () => {
  test('nothing a browser would run, by name or by type', async () => {
    for (const [name, type] of [
      ['index.html', ''],
      ['INDEX.HTM', ''],
      ['logo.svg', 'image/svg+xml'],
      ['app.js', 'text/javascript'],
      ['feed.xml', ''],
      // Becomes page.html once its accent and its last dot are gone
      ['page.htmĺ.', ''],
      ['installer.apk', 'text/html; charset=utf-8'],
    ]) {
      const answer = await start({ name, type })
      expect(answer.status, name).toBe(422)
      expect(answer.error?.fieldErrors?.name, name).toBeDefined()
    }
    expect(stored()).toEqual([])
    for (const type of FILE_CONTENT_TYPES) {
      expect(type).not.toMatch(/html|svg|javascript|xml|wasm/)
    }
  })

  test('up to one byte below 2 GB, which is what the column can hold', async () => {
    expect((await start({ size: FILE_MAX_BYTES })).status).toBe(201)
    expect((await start({ size: FILE_MAX_BYTES + 1 })).status).toBe(422)
    expect((await start({ size: 0 })).status).toBe(422)
    const { rows } = await panel.emulator.admin.query<{ size: number }>(
      `select ${FILE_MAX_BYTES}::integer as size`
    )
    expect(rows[0].size).toBe(FILE_MAX_BYTES)
  })

  test('names become addresses Storage accepts', () => {
    expect(safeFileName('Dol Share 1.2 (đẹp).dmg')).toBe(
      'Dol-Share-1.2-dep.dmg'
    )
    expect(safeFileName('../../etc/passwd')).toBe('etc-passwd')
    expect(safeFileName('文件.zip')).toBe('tep.zip')
    expect(safeFileName('…')).toBe('tep')
    expect(safeFileName(`${'a'.repeat(300)}.zip`)).toHaveLength(84)
    expect(contentTypeOf('Setup.EXE', '')).toBe('application/octet-stream')
    expect(contentTypeOf('Guide.PDF', '')).toBe('application/pdf')
    const hidden = newFileSchema.parse({
      name: 'a\u202egpj.exe',
      size: 1,
      type: '',
      platform: null,
      version: '',
      note: '  ',
    })
    expect(hidden).toMatchObject({
      name: 'agpj.exe',
      version: null,
      note: null,
    })
  })

  test('sizes read as people write them', () => {
    expect(formatFileSize(1_400_000_000)).toBe('1,4 GB')
    expect(formatFileSize(6_200_000)).toBe('6,2 MB')
    expect(formatFileSize(480_000)).toBe('480 KB')
  })
})

describe('who may', () => {
  test('a viewer changes nothing, and a switched off module is not there', async () => {
    const viewer = await addPerson(panel.db, 'viewer', {
      assignments: [
        { role: 'viewer', projectId: project.id, platforms: 'all' },
      ],
    })
    const file = await add()
    const step = { currentPassword: PASSWORD }
    const details = { platform: null, version: null, note: null }
    expect((await start({}, viewer)).status).toBe(403)
    expect((await finish('x', viewer)).status).toBe(403)
    expect((await change('PATCH', file.id, details, viewer)).status).toBe(403)
    expect((await change('DELETE', file.id, step, viewer)).status).toBe(403)

    await addProject(panel.db, owner, 'dol-notes', ['remote-config'])
    expect((await start({}, owner, 'dol-notes')).status).toBe(404)
    expect((await finish('x', owner, 'dol-notes')).status).toBe(404)
    // Nor does a file of one project exist in another
    await addProject(panel.db, owner, 'dol-chat', ['files'])
    for (const slug of ['dol-notes', 'dol-chat']) {
      expect(
        (await change('PATCH', file.id, details, owner, slug)).status
      ).toBe(404)
      expect((await change('DELETE', file.id, step, owner, slug)).status).toBe(
        404
      )
    }
    expect(await listed()).toHaveLength(1)
  })

  test('a role for some platforms keeps to the files of those', async () => {
    const mobile = await addPerson(panel.db, 'mobile', {
      assignments: [
        { role: 'admin', projectId: project.id, platforms: 'mobile' },
      ],
    })
    const shared = await add({ platform: null })
    const windows = await add({ platform: 'windows' })
    const android = await add({ platform: 'android' })
    expect((await start({ platform: 'ios' }, mobile)).status).toBe(201)
    expect((await start({ platform: 'windows' }, mobile)).status).toBe(403)
    expect((await start({ platform: null }, mobile)).status).toBe(403)
    const move = (id: string, platform: string | null) =>
      change('PATCH', id, { platform, version: null, note: null }, mobile)
    expect((await move(android.id, 'ios')).status).toBe(200)
    expect((await move(android.id, 'windows')).status).toBe(403)
    expect((await move(windows.id, 'ios')).status).toBe(403)
    expect(
      (await change('DELETE', shared.id, { currentPassword: PASSWORD }, mobile))
        .status
    ).toBe(403)
  })
})

describe('a file in the store', () => {
  test('has its details changed, and the log says which', async () => {
    const file = await add()
    const answer = await change('PATCH', file.id, {
      platform: 'android',
      version: '1.3',
      note: 'Sửa lỗi mở tệp',
    })
    expect(answer.status).toBe(200)
    expect(answer.data).toMatchObject({
      id: file.id,
      url: file.url,
      size: file.size,
      version: '1.3',
      note: 'Sửa lỗi mở tệp',
    })
    expect((await logged()).at(-1)).toMatchObject({
      action: 'file.update',
      before: { version: '1.2', note: null },
      after: { version: '1.3', note: 'Sửa lỗi mở tệp' },
    })
  })

  test('is deleted with a password only, bytes and all', async () => {
    const file = await add()
    const kept = await add({ name: 'other.zip', type: '' })
    const wrong = await change('DELETE', file.id, { currentPassword: 'no' })
    expect(wrong.error?.code).toBe('wrong_password')
    expect((await fetch(file.url)).ok).toBe(true)

    const step = { currentPassword: PASSWORD }
    expect((await change('DELETE', file.id, step)).status).toBe(200)
    expect((await fetch(file.url)).ok).toBe(false)
    expect((await listed()).map(({ id }) => id)).toEqual([kept.id])
    expect((await logged()).at(-1)).toMatchObject({
      action: 'file.delete',
      entity_label: file.name,
    })
    expect((await change('DELETE', file.id, step)).status).toBe(404)
  })

  test('stays listed when Storage cannot delete it', async () => {
    const file = await add()
    panel.emulator.storage.failing = true
    const step = { currentPassword: PASSWORD }
    const answer = await change('DELETE', file.id, step)
    panel.emulator.storage.failing = false
    expect(answer.error?.code).toBe('storage_unavailable')
    expect(await listed()).toHaveLength(1)
    expect((await change('DELETE', file.id, step)).status).toBe(200)
  })

  test('goes with its project, and so does an unfinished upload', async () => {
    await add()
    await add({ name: 'other.zip', type: '' })
    await put((await start()).data as UploadStart)
    const neighbour = await addProject(panel.db, owner, 'dol-share-2', [
      'files',
    ])
    const next = (await start({}, owner, neighbour.slug)).data as UploadStart
    await put(next)
    expect(stored()).toHaveLength(4)
    await removeProjectFiles(project, { keys: [] })
    expect(stored()).toHaveLength(1)
    expect(stored()[0]).toStartWith('cp-files/dol-share-2/')
  })

  test('is found page by page, newest first', async () => {
    const at = (index: number) => new Date(1_000_000 + index).toISOString()
    await panel.db.insert(
      'files',
      Array.from({ length: FILES_PER_PAGE + 1 }, (_, index) => ({
        id: `file-${index}`,
        project_id: project.id,
        path: `dol-share/${index}/a.zip`,
        name: `a-${index}.zip`,
        content_type: 'application/zip',
        size_bytes: 1,
        platform: null,
        version: null,
        note: null,
        created_at: at(index),
        created_by: null,
      }))
    )
    const first = await listFiles(panel.db, project.id)
    expect(first.total).toBe(FILES_PER_PAGE + 1)
    expect(first.files).toHaveLength(FILES_PER_PAGE)
    expect(first.files[0].id).toBe(`file-${FILES_PER_PAGE}`)
    const second = await listFiles(panel.db, project.id, 2)
    expect(second.files.map(({ id }) => id)).toEqual(['file-0'])
  })
})

describe('the screen', () => {
  const file: ProjectFile = {
    id: 'f1',
    name: 'Dol Share.apk',
    url: 'https://abcd.supabase.co/storage/v1/object/public/cp-files/a/b/c.apk',
    size: 1_400_000_000,
    contentType: APK,
    platform: 'android',
    version: null,
    note: 'Bản thử',
    createdAt: new Date().toISOString(),
    createdBy: 'Hậu',
  }
  const router = { refresh: () => undefined } as AppRouterInstance

  const render = (node: ReactNode) =>
    renderToString(
      createElement(AppRouterContext.Provider, { value: router }, node)
    )
  const list = (layers: Layer[], files = [file]) =>
    render(
      createElement(FilesAdmin, {
        title: 'Kho tệp',
        description: '',
        path: '/projects/a/files',
        files,
        isPastEnd: false,
        platforms: ['android', 'windows'],
        layers,
        actorEmail: 'owner@example.com',
      })
    )

  test('offers what each person may do, and the address to everyone', () => {
    const owner = list(['base', 'android', 'windows'])
    const viewer = list([])
    const windows = list(['windows'])
    for (const html of [owner, viewer, windows]) {
      for (const part of [file.url, '1,4 GB', 'Android', 'Bản thử', 'Hậu']) {
        expect(html).toContain(part)
      }
      expect(html).toContain('Sao chép địa chỉ của Dol Share.apk')
    }
    const manage = 'Thao tác với Dol Share.apk'
    expect(
      [owner, viewer, windows].map((html) => html.includes(manage))
    ).toEqual([true, false, false])
    expect(
      [owner, viewer, windows].map((html) => html.includes('Tải tệp lên'))
    ).toEqual([true, false, true])
    expect(windows).toContain('Vai trò của bạn chỉ đổi được')
    expect(list(['base'], [])).toContain('Chưa có tệp nào')
  })

  test('has a form that starts with nothing chosen', () => {
    const html = render(
      createElement(UploadForm, {
        path: '/projects/a/files',
        choices: [null, 'android'],
        onDone: () => undefined,
        onClose: () => undefined,
      })
    )
    for (const part of ['Chọn tệp', 'Nền tảng', 'Phiên bản', 'Ghi chú']) {
      expect(html).toContain(part)
    }
    expect(html).not.toContain('progressbar')
  })
})

describe('the Content-Security-Policy', () => {
  interface HeaderRule {
    source: string
    headers: { key: string; value: string }[]
  }

  /** The connect-src of a build made with this address */
  async function connectSrc(url: string): Promise<string | undefined> {
    const config = (await import('../next.config.js')).default as {
      headers(): Promise<HeaderRule[]>
    }
    const env = getServerEnv()
    const before = { SUPABASE_URL: env.SUPABASE_URL, NODE_ENV: env.NODE_ENV }
    Object.assign(env, { SUPABASE_URL: url, NODE_ENV: 'production' })
    try {
      return (await config.headers())
        .find(({ source }) => source === '/admin/:path*')
        ?.headers.find(({ key }) => key === 'Content-Security-Policy')
        ?.value.split('; ')
        .find((rule) => rule.startsWith('connect-src'))
    } finally {
      Object.assign(env, before)
    }
  }

  test('lets the browser reach our Supabase and nothing else', async () => {
    const self = "connect-src 'self'"
    expect(await connectSrc('https://abcd.supabase.co/rest/v1/')).toBe(
      `${self} https://abcd.supabase.co`
    )
    expect(await connectSrc('http://127.0.0.1:54390')).toBe(
      `${self} http://127.0.0.1:54390`
    )
    for (const url of ['', 'abcd', 'http://example.com', "https://a;b'*.com"]) {
      expect(await connectSrc(url), url).toBe(self)
    }
  })
})
