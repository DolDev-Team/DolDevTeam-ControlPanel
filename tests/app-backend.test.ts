import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test'
import { startAppEmulator } from '../scripts/app-emulator'
import type { AppEmulator } from '../scripts/app-emulator'
import { sampleId } from '../scripts/app-fixture'
import {
  PASSWORD,
  addPerson,
  addProject,
  call,
  startPanel,
} from './helpers/panel'
import type { Panel, Person } from './helpers/panel'
import * as rowsRoute from '~/app/api/admin/projects/[project]/env/[env]/app-data/rows/[table]/route'
import * as schemaRoute from '~/app/api/admin/projects/[project]/env/[env]/app-data/schema/route'
import * as banRoute from '~/app/api/admin/projects/[project]/env/[env]/app-users/[id]/ban/route'
import * as revokeRoute from '~/app/api/admin/projects/[project]/env/[env]/app-users/[id]/revoke-sessions/route'
import * as userRoute from '~/app/api/admin/projects/[project]/env/[env]/app-users/[id]/route'
import * as usersRoute from '~/app/api/admin/projects/[project]/env/[env]/app-users/route'
import * as configRoute from '~/app/api/admin/projects/[project]/env/[env]/custom-config/[config]/route'
import * as publishRoute from '~/app/api/admin/projects/[project]/env/[env]/documents/[module]/[key]/publish/route'
import * as documentRoute from '~/app/api/admin/projects/[project]/env/[env]/documents/[module]/[key]/route'
import * as connectorsRoute from '~/app/api/admin/projects/[project]/connectors/route'
import { buildConfig, openBoxes } from '~/lib/app-config'
import { APP_USERS_SQL } from '~/lib/app-users'
import type { AppTable } from '~/lib/app-tables'
import type { ContentObject } from '~/lib/content-fields'
import { TABLE_TEMPLATES } from '~/modules/app-data/templates'
import { readTables, tablesDocument } from '~/modules/app-data/manifest'
import { CONFIG_TEMPLATES } from '~/modules/custom-config/templates'
import { findDocument } from '~/modules/registry'
import { listVersions } from '~/server/app-backend/configs'
import { openAppBackend } from '~/server/app-backend/connection'
import { declaredConfigs, declaredTables } from '~/server/app-backend/declared'
import {
  ROWS_PER_PAGE,
  listAppRows,
  listUserRows,
  readRowsOfUsers,
} from '~/server/app-backend/rows'
import type { RowsQuery } from '~/server/app-backend/rows'
import { findUserIds, listAppUsers } from '~/server/app-backend/users'
import { listLiveDocuments } from '~/server/repositories/documents'
import { listEnvironments } from '~/server/repositories/projects'
import type { Environment, Project } from '~/server/repositories/projects'

/** The three modules that reach into an app, from their routes to its real tables */

const MODULES = ['app-users', 'app-data', 'custom-config']
const person = (number: number) => sampleId(1, number)

let panel: Panel
let app: AppEmulator
let owner: Person
let project: Project
let staging: Environment

beforeAll(async () => {
  panel = await startPanel()
  app = await startAppEmulator()
})
afterAll(async () => {
  await app.stop()
  await panel.stop()
})
beforeEach(async () => {
  await panel.reset()
  await app.reset()
  owner = await addPerson(panel.db, 'owner', { isOwner: true })
  project = await addProject(panel.db, owner, 'dol-share', MODULES)
  staging = (await listEnvironments(panel.db, project.id)).find(
    ({ key }) => key === 'staging'
  ) as Environment
})

const connect = (
  body: object = {},
  secret = app.key,
  url = app.url
): Promise<unknown> =>
  call(connectorsRoute.POST, {
    method: 'POST',
    person: owner,
    params: { project: project.slug },
    body: {
      type: 'supabase',
      name: 'App',
      environmentId: null,
      config: { url },
      secret,
      expiresAt: null,
      ...body,
    },
  })

const withIds = (rows: ContentObject[]) =>
  rows.map((row, index) => ({ id: `row-${index}`, ...row }))

/** Saves a declaration and publishes it, as the two buttons of its page do */
async function declare(
  module: string,
  key: string,
  value: object,
  { by = owner, publish = true, env = 'staging' } = {}
) {
  const params = { project: project.slug, env, module, key }
  const { data: stored } = await call(documentRoute.GET, {
    person: owner,
    params,
  })
  const saved = await call(documentRoute.PUT, {
    method: 'PUT',
    person: by,
    params,
    // The page reads what it adds the same way, which fills in what is left out
    body: {
      value: findDocument(module, key)?.read(value),
      expectedUpdatedAt: stored.updatedAt,
    },
  })
  if (saved.status !== 200 || !publish) return saved
  return call(publishRoute.POST, {
    method: 'POST',
    person: by,
    params,
    body: {
      expectedUpdatedAt: saved.data.updatedAt,
      currentPassword: PASSWORD,
    },
  })
}

const declareTables = (options = {}, tables = TABLE_TEMPLATES[0].tables) =>
  declare('app-data', 'tables', { tables: withIds(tables) }, options)
const declareConfigs = (options = {}) =>
  declare(
    'custom-config',
    'schemas',
    { configs: withIds(CONFIG_TEMPLATES[0].configs) },
    options
  )

type Route = Parameters<typeof call>[0]

const change = (
  route: Route,
  method: string,
  params: Record<string, string>,
  body: object = {},
  by = owner
) =>
  call(route, {
    method,
    person: by,
    params: { project: project.slug, env: 'staging', ...params },
    body: { currentPassword: PASSWORD, ...body },
  })

const audited = (action: string) =>
  panel.db.select('audit_logs', { where: { action } })

async function inApp<Row>(sql: string): Promise<Row[]> {
  return (await app.admin.query<Row>(sql)).rows
}

const backend = () => openAppBackend(panel.db, project.id, staging.id)

describe('the connection', () => {
  const create = (by = owner) =>
    change(
      usersRoute.POST,
      'POST',
      {},
      {
        email: 'new@example.com',
        password: 'mat khau moi',
        name: '',
        emailConfirmed: true,
      },
      by
    )

  test('says which part is missing', async () => {
    expect((await create()).error?.code).toBe('not_configured')
    await connect({}, 'sb_secret_another_project_key')
    expect((await create()).error?.code).toBe('auth')
  })

  test("uses the environment's own project before the shared one, and never another's", async () => {
    const other = (await listEnvironments(panel.db, project.id)).find(
      ({ key }) => key !== 'staging'
    ) as Environment
    await connect({ environmentId: other.id, name: 'Other' })
    expect((await create()).error?.code).toBe('not_configured')
    await connect({}, 'sb_secret_shared_but_wrong_key')
    expect((await create()).error?.code).toBe('auth')
    await connect({ environmentId: staging.id, name: 'Own' })
    expect((await create()).status).toBe(201)
  })

  test('a server that is gone, or answers something else, is a sentence', async () => {
    await connect({}, app.key, 'http://127.0.0.1:9')
    expect(await create()).toMatchObject({
      status: 503,
      error: { code: 'connection' },
    })
  })

  test('sends the key as a key, never as a token', async () => {
    await connect()
    await create()
    expect(app.requests.length).toBeGreaterThan(0)
    expect(
      app.requests.every(({ authorization }) => authorization === null)
    ).toBe(true)
  })
})

describe('who may', () => {
  const everyone = (role: string, extra = {}) => ({
    assignments: [
      {
        role,
        projectId: null,
        platforms: 'all' as const,
        ...extra,
      },
    ],
  })
  const ban = (by: Person, body: object = {}) =>
    change(banRoute.POST, 'POST', { id: person(1) }, body, by)
  const remove = (by: Person) =>
    change(
      rowsRoute.DELETE,
      'DELETE',
      { table: 'billing_accounts' },
      { key: { user_id: person(1) } },
      by
    )

  beforeEach(async () => {
    await connect()
    await declareTables()
    await declareConfigs()
  })

  test('each role reaches what it is for', async () => {
    const support = await addPerson(panel.db, 'support', everyone('support'))
    const admin = await addPerson(panel.db, 'admin', everyone('admin'))
    const viewer = await addPerson(panel.db, 'viewer', everyone('viewer'))
    expect((await ban(viewer)).status).toBe(403)
    expect((await ban(support)).status).toBe(200)
    expect((await remove(support)).status).toBe(403)
    expect((await remove(viewer)).status).toBe(403)
    expect((await remove(admin)).status).toBe(200)
  })

  test('a role for phones alone may not change what every platform shares', async () => {
    const some = await addPerson(
      panel.db,
      'phones',
      everyone('admin', { platforms: 'mobile' })
    )
    expect((await ban(some)).status).toBe(403)
    expect((await remove(some)).status).toBe(403)
  })

  test('every change asks for the password', async () => {
    const wrong = { currentPassword: 'not it' }
    const answers = await Promise.all([
      change(usersRoute.POST, 'POST', {}, wrong),
      change(userRoute.PATCH, 'PATCH', { id: person(1) }, wrong),
      change(userRoute.DELETE, 'DELETE', { id: person(1) }, wrong),
      ban(owner, wrong),
      change(banRoute.DELETE, 'DELETE', { id: person(1) }, wrong),
      change(revokeRoute.POST, 'POST', { id: person(1) }, wrong),
    ])
    expect(answers.every(({ status }) => status === 422)).toBe(true)
    const table = { table: 'billing_accounts' }
    const key = { user_id: person(1) }
    for (const answer of [
      await change(rowsRoute.DELETE, 'DELETE', table, { key, ...wrong }),
      await change(configRoute.POST, 'POST', { config: 'han-muc-goi' }, wrong),
    ]) {
      expect(answer.status).toBe(422)
    }
    expect(await inApp('select 1 from auth.users')).toHaveLength(60)
  })

  test('a module that is off does not exist', async () => {
    const bare = await addProject(panel.db, owner, 'bare', [])
    const answer = await change(banRoute.POST, 'POST', {
      project: bare.slug,
      id: person(1),
    })
    expect(answer.status).toBe(404)
  })
})

describe('accounts of the app', () => {
  beforeEach(async () => {
    await connect()
  })

  test('are listed in pages, and found by email, name or id', async () => {
    const list = async (search: string, page = 1) =>
      listAppUsers(await backend(), { search, page })
    const first = await list('')
    expect(first).toMatchObject({ total: 60, searchedNames: true })
    expect(first.users).toHaveLength(25)
    expect((await list('', 3)).users).toHaveLength(10)
    expect((await list('USER12@')).users.map(({ id }) => id)).toEqual([
      person(12),
    ])
    expect(await list('bình')).toMatchObject({ total: 4 })
    // Past the end still says how many there are
    expect(await list('bình', 9)).toMatchObject({ users: [], total: 4 })
    expect((await list(person(7))).users[0].email).toBe('user7@example.com')
    expect(await list(sampleId(9, 9))).toMatchObject({ users: [], total: 0 })
    expect(await findUserIds(await backend(), 'User12@')).toEqual([person(12)])
  })

  test('are created, and the password stays out of the log', async () => {
    const body = {
      email: 'New@Example.com',
      password: 'mat khau moi',
      name: 'Người mới',
      emailConfirmed: true,
    }
    const made = await change(usersRoute.POST, 'POST', {}, body)
    expect(made).toMatchObject({
      status: 201,
      data: { user: { email: 'new@example.com', name: 'Người mới' } },
    })
    expect(await change(usersRoute.POST, 'POST', {}, body)).toMatchObject({
      status: 409,
      error: { code: 'email_taken' },
    })
    const log = await audited('app_user.create')
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({
      module: 'app-users',
      environment_id: staging.id,
      entity_id: made.data.user.id,
    })
    expect(JSON.stringify(log)).not.toContain(body.password)
  })

  test('are edited where the app keeps the name', async () => {
    const edit = (number: number, body: object) =>
      change(userRoute.PATCH, 'PATCH', { id: person(number) }, body)
    // Google's name is under another key than the app's own
    await edit(1, { name: 'Tên Google' })
    await edit(3, { name: 'Tên riêng' })
    const rows = await inApp<{ meta: object }>(
      `select raw_user_meta_data as meta from auth.users
       where id in ('${person(1)}', '${person(3)}') order by id`
    )
    expect(rows.map(({ meta }) => meta)).toEqual([
      { full_name: 'Tên Google' },
      { display_name: 'Tên riêng' },
    ])
    const { data } = await edit(9, {
      confirmEmail: true,
      password: 'mat khau khac',
      email: 'changed@example.com',
    })
    expect(data.user.email).toBe('changed@example.com')
    expect(data.user.emailConfirmedAt).not.toBeNull()
    expect(
      await inApp(`select 1 from auth.sessions where user_id = '${person(9)}'`)
    ).toHaveLength(0)
    const log = JSON.stringify(await audited('app_user.update'))
    expect(log).toContain('passwordChanged')
    expect(log).not.toContain('mat khau khac')
    expect((await edit(9, { email: 'user1@example.com' })).error?.code).toBe(
      'email_taken'
    )
    expect((await edit(9, {})).status).toBe(422)
    expect((await edit(99, { name: 'x' })).status).toBe(404)
  })

  test('are locked with their sessions ended, and opened again', async () => {
    const at = { id: person(1) }
    const banned = await change(banRoute.POST, 'POST', at)
    expect(banned.data.sessionsEnded).toBe(2)
    expect(Date.parse(banned.data.user.bannedUntil)).toBeGreaterThan(Date.now())
    const opened = await change(banRoute.DELETE, 'DELETE', at)
    expect(opened.data.user.bannedUntil).toBeNull()
    expect(await audited('app_user.ban')).toHaveLength(1)
    expect(await audited('app_user.unban')).toHaveLength(1)
  })

  test('can be signed out everywhere', async () => {
    const at = { id: person(2) }
    const answer = await change(revokeRoute.POST, 'POST', at)
    expect(answer.data).toEqual({ sessionsEnded: 2 })
    expect((await audited('app_user.revoke'))[0].entity_id).toBe(person(2))
  })

  test('are deleted with everything that hangs on them', async () => {
    const at = { id: person(2) }
    expect((await change(userRoute.DELETE, 'DELETE', at)).status).toBe(200)
    expect(
      await inApp(`select 1 from billing_peers where user_id = '${person(2)}'`)
    ).toHaveLength(0)
    expect((await change(userRoute.DELETE, 'DELETE', at)).status).toBe(404)
    expect(await audited('app_user.delete')).toHaveLength(1)
  })
})

describe('an app without the helper functions', () => {
  let bare: AppEmulator
  beforeAll(async () => {
    bare = await startAppEmulator({ functions: false })
  })
  afterAll(() => bare.stop())

  test('does less and says so, until the SQL shown on the page has run', async () => {
    await connect({}, bare.key, bare.url)
    const at = { id: person(1) }
    const search = async () =>
      listAppUsers(await backend(), { search: 'User1@', page: 1 })
    expect(await search()).toMatchObject({ total: 1, searchedNames: false })
    expect((await change(revokeRoute.POST, 'POST', at)).error?.code).toBe(
      'missing_function'
    )
    const banned = await change(banRoute.POST, 'POST', at)
    expect(banned.data.sessionsEnded).toBeNull()

    // Twice, since someone will press Run again
    await bare.admin.exec(APP_USERS_SQL)
    await bare.admin.exec(APP_USERS_SQL)
    expect(await search()).toMatchObject({ total: 1, searchedNames: true })
    expect((await change(revokeRoute.POST, 'POST', at)).data).toEqual({
      sessionsEnded: 2,
    })
    const { rows } = await bare.admin.query<{ open: boolean }>(
      `select has_function_privilege('anon', p.oid, 'execute')
         or has_function_privilege('authenticated', p.oid, 'execute') as open
       from pg_proc p where proname like 'admin_%'`
    )
    expect(rows).toEqual([{ open: false }, { open: false }])
  })
})

describe('rows of declared tables', () => {
  const tableOf = async (name: string, by: Person = owner) =>
    (
      await declaredTables(
        panel.db,
        { projectId: project.id, environmentId: staging.id },
        by
      )
    ).find((table) => table.name === name) as AppTable
  const list = async (name: string, query: Partial<RowsQuery> = {}) =>
    listAppRows(await backend(), await tableOf(name), {
      page: 1,
      search: '',
      userIds: [],
      filters: {},
      ...query,
    })
  const write = (
    method: 'POST' | 'PATCH' | 'DELETE',
    table: string,
    body: object,
    by = owner
  ) => change(rowsRoute[method], method, { table }, body, by)

  beforeEach(async () => {
    await connect()
    await declareTables()
  })

  test('every table of the template is read, by everyone it is for', async () => {
    const some = await addPerson(panel.db, 'admin', {
      assignments: [{ role: 'admin', projectId: null, platforms: 'all' }],
    })
    for (const { name, ownerOnly } of readTables({
      tables: withIds(TABLE_TEMPLATES[0].tables),
    })) {
      expect((await list(String(name))).total).toBeGreaterThan(0)
      expect((await tableOf(String(name), some)) === undefined).toBe(ownerOnly)
    }
  })

  test('a draft opens nothing', async () => {
    await declareTables({ publish: false }, [
      ...TABLE_TEMPLATES[0].tables,
      {
        name: 'support_tickets',
        label: 'Hỗ trợ',
        operations: ['delete'],
        columns: [{ name: 'id', label: 'ID', kind: 'integer', flags: ['key'] }],
      },
    ])
    expect(await tableOf('support_tickets')).toBeUndefined()
    const key = { id: '1' }
    expect((await write('DELETE', 'support_tickets', { key })).status).toBe(404)
  })

  test('pages, search and filters', async () => {
    const first = await list('billing_peers')
    expect(first.rows).toHaveLength(ROWS_PER_PAGE)
    const last = Math.ceil(first.total / ROWS_PER_PAGE)
    const seen = new Set<string>()
    for (let page = 1; page <= last; page += 1) {
      for (const row of (await list('billing_peers', { page })).rows) {
        seen.add(JSON.stringify([row.user_id, row.device_id, row.peer_id]))
      }
    }
    expect(seen.size).toBe(first.total)
    expect(await list('billing_peers', { page: last + 5 })).toEqual({
      rows: [],
      total: first.total,
    })
    // Quotes, commas, brackets and wildcards are only letters
    expect(
      (await list('billing_peers', { search: '"PHÒNG' })).total
    ).toBeGreaterThan(0)
    for (const search of [
      '%',
      '_____%',
      'x"),or(user_id.is.null',
      '\\',
      '*)',
    ]) {
      expect((await list('billing_peers', { search })).total).toBe(0)
    }
    const mine = await list('billing_peers', { search: person(1) })
    expect(mine.total).toBeGreaterThan(0)
    expect(mine.rows.every((row) => row.user_id === person(1))).toBe(true)
    expect(
      (
        await list('billing_peers', {
          search: 'user1@',
          userIds: [person(1)],
        })
      ).total
    ).toBe(mine.total)
    expect(
      (
        await list('billing_accounts', { filters: { last_tier: 'pro' } })
      ).rows.every((row) => row.last_tier === 'pro')
    ).toBe(true)
    expect(
      await list('billing_accounts', { filters: { last_tier: 'gold' } })
    ).toEqual({ rows: [], total: 0 })
  })

  test('a number too long for a column is not an error, and not rounded', async () => {
    const { rows } = await list('web_purchases', {
      search: '9007199254740999',
    })
    expect(rows.map(({ order_code }) => order_code)).toEqual([
      '9007199254740999',
    ])
    expect(
      await list('web_purchases', { search: '9'.repeat(30) })
    ).toMatchObject({ total: 0 })
    // Both in a column that holds it and in one that does not
    expect(
      (await list('web_purchases', { filters: { amount: '9'.repeat(15) } }))
        .total
    ).toBe(0)
  })

  test('a user has their own rows, and one row beside their name', async () => {
    const accounts = await tableOf('billing_accounts')
    const peers = await tableOf('billing_peers')
    expect((await listUserRows(await backend(), peers, person(1))).total).toBe(
      2
    )
    const beside = await readRowsOfUsers(await backend(), accounts, [
      person(1),
      person(5),
    ])
    expect([...beside.keys()]).toEqual([person(1)])
    expect(beside.get(person(1))?.last_tier).toBe('pro')
  })

  test('are added, with the panel making up what it was told to', async () => {
    const answer = await write('POST', 'billing_accounts', {
      row: { user_id: person(5), last_tier: 'free' },
    })
    expect(answer).toMatchObject({
      status: 201,
      data: { key: { user_id: person(5) } },
    })
    const again = await write('POST', 'billing_accounts', {
      row: { user_id: person(5) },
    })
    expect(again.error?.code).toBe('duplicate')
    const nobody = await write('POST', 'billing_accounts', {
      row: { user_id: sampleId(9, 9) },
    })
    expect(nobody.error?.code).toBe('missing_reference')
    const wrong = await write('POST', 'billing_accounts', {
      row: { user_id: 'abc' },
    })
    expect(wrong.error?.fieldErrors).toHaveProperty(['row.user_id'])
    expect(await audited('app_data.create')).toHaveLength(1)
  })

  test('are changed only while they still say what was shown', async () => {
    const key = { user_id: person(1) }
    const edit = (before: object, row: object) =>
      write('PATCH', 'billing_accounts', { key, before, row })
    expect(
      (await edit({ last_tier: 'pro' }, { last_tier: 'premium' })).status
    ).toBe(200)
    expect(
      (await edit({ last_tier: 'pro' }, { last_tier: 'free' })).error?.code
    ).toBe('row_changed')
    // To nothing and back, where "equal" means something else in SQL
    expect(
      (await edit({ last_tier: 'premium' }, { last_tier: null })).status
    ).toBe(200)
    expect((await edit({ last_tier: null }, { last_tier: 'pro' })).status).toBe(
      200
    )
    const log = await audited('app_data.update')
    expect(log).toHaveLength(3)
    expect(log.map(({ before }) => before)).toContainEqual({
      last_tier: 'pro',
    })
    expect(
      await inApp(
        `select 1 from billing_accounts where last_tier is null and user_id = '${person(
          1
        )}'`
      )
    ).toHaveLength(0)
  })

  test('a time shown with microseconds still matches itself', async () => {
    const id = person(1)
    await app.admin.exec(
      `update billing_accounts set tier_verified_at = '2026-12-19T01:02:03.456789Z' where user_id = '${id}'`
    )
    const [row] = (await list('billing_accounts', { search: id })).rows
    const answer = await write('PATCH', 'billing_accounts', {
      key: { user_id: id },
      before: { tier_verified_at: row.tier_verified_at },
      row: { tier_verified_at: '2026-12-20T00:00:00.000Z' },
    })
    expect(answer.status).toBe(200)
  })

  test('are deleted one at a time', async () => {
    const before = (await list('billing_quota_events')).total
    const [row] = (await list('billing_quota_events')).rows
    const key = {
      user_id: row.user_id,
      device_id: row.device_id,
      event_id: row.event_id,
    }
    expect(
      (
        await write('DELETE', 'billing_quota_events', {
          key: { user_id: row.user_id },
        })
      ).status
    ).toBe(422)
    expect(
      (await write('DELETE', 'billing_quota_events', { key })).status
    ).toBe(200)
    expect((await list('billing_quota_events')).total).toBe(before - 1)
    expect(
      (await write('DELETE', 'billing_quota_events', { key })).status
    ).toBe(404)
  })

  test('a key that names two rows changes neither', async () => {
    await declareTables({}, [
      {
        name: 'billing_devices',
        label: 'Thiết bị',
        operations: ['delete'],
        columns: [
          { name: 'user_id', label: 'User', kind: 'uuid', flags: ['key'] },
        ],
      },
    ])
    const { error } = await write('DELETE', 'billing_devices', {
      key: { user_id: person(1) },
    })
    expect(error?.code).toBe('ambiguous_key')
    expect(
      await inApp(
        `select 1 from billing_devices where user_id = '${person(1)}'`
      )
    ).toHaveLength(2)
  })

  test('only what is declared can be done, and only by whom it is for', async () => {
    const key = { id: '1' }
    expect((await write('DELETE', 'admin_audit_log', { key })).status).toBe(403)
    expect((await write('DELETE', 'internal_notes', { key })).status).toBe(404)
    expect((await write('DELETE', 'cp_operators', { key })).status).toBe(404)
    const admin = await addPerson(panel.db, 'admin', {
      assignments: [{ role: 'admin', projectId: null, platforms: 'all' }],
    })
    const row = { user_id: person(2), role: 'viewer' }
    expect((await write('POST', 'admin_users', { row }, admin)).status).toBe(
      404
    )
    expect((await write('POST', 'admin_users', { row })).status).toBe(201)
    // Nor can it be opened up by someone who could not open it
    const opened = TABLE_TEMPLATES[0].tables.map((table) =>
      table.name === 'admin_users' ? { ...table, ownerOnly: false } : table
    )
    expect((await declareTables({ by: admin }, opened)).status).toBe(403)
  })

  test("the app's own refusals are said without its words", async () => {
    await declareTables({}, [
      {
        name: 'internal_notes',
        label: 'Ghi chú',
        operations: ['delete'],
        columns: [{ name: 'id', label: 'ID', kind: 'uuid', flags: ['key'] }],
      },
      {
        name: 'billing_accounts',
        label: 'Sai cột',
        operations: ['update'],
        columns: [
          { name: 'user_id', label: 'User', kind: 'uuid', flags: ['key'] },
          { name: 'nope', label: 'Nope', kind: 'text' },
        ],
      },
      {
        name: 'gone',
        label: 'Không có',
        columns: [{ name: 'id', label: 'ID', kind: 'uuid', flags: ['key'] }],
      },
    ])
    const refused = async (name: string) =>
      list(name).then(
        () => null,
        (error: { code: string; message: string }) => {
          expect(error.message).not.toContain(name)
          return error.code
        }
      )
    expect(await refused('internal_notes')).toBe('permission')
    expect(await refused('billing_accounts')).toBe('missing_column')
    expect(await refused('gone')).toBe('missing_backend')
  })
})

test('what is declared never leaves the panel', async () => {
  await connect()
  const published = await declareTables()
  await declareConfigs()
  expect(published.data).toMatchObject({ publishedNumber: 1, delivery: null })
  for (const which of ['published', 'draft'] as const) {
    expect(
      await listLiveDocuments(panel.db, findDocument, staging.id, which)
    ).toEqual([])
  }
})

describe('reading the tables of an app', () => {
  test('gives declarations that can be published as they are', async () => {
    await connect()
    const { data } = await call(schemaRoute.GET, {
      person: owner,
      params: { project: project.slug, env: 'staging' },
    })
    const tables = data.tables as ContentObject[]
    const names = tables.map(({ name }) => name)
    expect(names).toContain('support_tickets')
    expect(names).not.toContain('internal_notes')
    expect(
      tablesDocument.schema.safeParse(
        tablesDocument.read({ tables: withIds(tables) })
      ).error
    ).toBeUndefined()
    const tickets = readTables({ tables: withIds(tables) }).find(
      ({ name }) => name === 'support_tickets'
    ) as AppTable
    expect(
      Object.fromEntries(tickets.columns.map(({ name, kind }) => [name, kind]))
    ).toEqual({
      id: 'integer',
      user_id: 'uuid',
      subject: 'text',
      state: 'select',
      score: 'number',
      due_on: 'date',
      is_urgent: 'boolean',
      tags: 'json',
      extra: 'json',
      body: 'text',
      local_time: 'text',
    })
    expect(tickets.columns[0]).toMatchObject({ isKey: true, fill: 'database' })
    expect([tickets.canInsert, tickets.canUpdate, tickets.canDelete]).toEqual([
      false,
      false,
      false,
    ])
    expect((await declareTables({}, tables)).status).toBe(200)
  })
})

describe('a configuration the app reads itself', () => {
  const read = async () => {
    const [config] = await declaredConfigs(panel.db, {
      projectId: project.id,
      environmentId: staging.id,
    })
    return { config, versions: await listVersions(await backend(), config) }
  }
  /** The latest version the way the form opens it, to change and publish */
  const openLatest = async () => {
    const { config, versions } = await read()
    return buildConfig(config, openBoxes(config, versions[0].value)) as {
      tiers: Record<string, { maxActiveDevices: number | null }>
    }
  }
  const publish = (body: object) =>
    change(
      configRoute.POST,
      'POST',
      { config: 'han-muc-goi' },
      { note: '', ...body }
    )

  beforeEach(async () => {
    await connect()
    await declareConfigs()
  })

  test('is read as versions, newest first', async () => {
    const { versions } = await read()
    expect(versions.map(({ version }) => version)).toEqual(['3', '2'])
    expect(versions[1].note).toBe('Bản đầu tiên')
  })

  test('is published as one more version, in the shape the app expects', async () => {
    const value = await openLatest()
    value.tiers.free.maxActiveDevices = 5
    const answer = await publish({
      value,
      note: 'Tăng thiết bị',
      expectedVersion: '3',
    })
    expect(answer).toMatchObject({ status: 201, data: { version: '4' } })
    const [row] = await inApp<{ config: object; note: string }>(
      'select config, note from entitlement_configs where version = 4'
    )
    expect(row).toEqual({ config: value, note: 'Tăng thiết bị' })
    expect((await audited('app_config.publish'))[0]).toMatchObject({
      before: { version: '3' },
      after: {
        version: '4',
        changes: [
          { label: 'Free › Tốc độ', before: 'Chưa có', after: '35 %' },
          {
            label: 'Free › Ghép cặp tối đa',
            before: '3 thiết bị',
            after: '5 thiết bị',
          },
          { label: 'Pro › Tốc độ', before: 'Chưa có', after: '65 %' },
          { label: 'Premium › Tốc độ', before: 'Chưa có', after: '100 %' },
        ],
      },
    })
    // The page that was open for version 3 has to look again
    expect((await publish({ value, expectedVersion: '3' })).error?.code).toBe(
      'version_changed'
    )
    expect(await inApp('select 1 from entitlement_configs')).toHaveLength(3)
  })

  test('is never published in another shape', async () => {
    const { versions } = await read()
    const value = await openLatest()
    for (const wrong of [
      {},
      // From before speedPercent: the form fills it in, and nothing else may skip it
      versions[0].value,
      { tiers: {} },
      { ...value, extra: 1 },
      { tiers: { ...value.tiers, free: { maxActiveDevices: 3 } } },
      {
        tiers: {
          ...value.tiers,
          free: { ...value.tiers.free, maxActiveDevices: 0 },
        },
      },
      {
        tiers: {
          ...value.tiers,
          free: { ...value.tiers.free, speedPercent: 101 },
        },
      },
    ]) {
      expect(
        (await publish({ value: wrong, expectedVersion: '3' })).status
      ).toBe(422)
    }
    expect(
      (
        await change(
          configRoute.POST,
          'POST',
          { config: 'khac' },
          { value, note: '', expectedVersion: '3' }
        )
      ).status
    ).toBe(404)
  })

  test('starts from what the app was built with when there is none', async () => {
    await app.admin.exec('delete from entitlement_configs')
    const { config, versions } = await read()
    expect(versions).toEqual([])
    const answer = await publish({
      value: config.initial,
      expectedVersion: null,
    })
    expect(answer.status).toBe(201)
  })
})
