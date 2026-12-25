import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test'
import { randomBytes } from 'node:crypto'
import { startEmulator } from '../scripts/supabase-emulator'
import type { SupabaseEmulator } from '../scripts/supabase-emulator'
import { PASSWORD, addPerson, call } from './helpers/panel'
import type { Answer, Person } from './helpers/panel'
import * as migrateRoute from '~/app/api/admin/system/migrate/route'
import * as tokenRoute from '~/app/api/admin/system/token/route'
import { resetLoginLimiter } from '~/server/auth/rate-limit'
import { getDb } from '~/server/db'
import type { Database } from '~/server/db'
import {
  LATEST_SCHEMA_VERSION,
  MIGRATIONS,
  getSchemaVersion,
} from '~/server/db/migrations'
import { getServerEnv } from '~/server/env'
import { readSettingSecret } from '~/server/repositories/settings'
import {
  checkPanelStatus,
  clearPanelStatusCache,
  loadAccessTokenStatus,
  loadMigrateAccess,
  migratePanel,
} from '~/server/status'
import { ACCESS_TOKEN_SETTING } from '~/server/supabase-management'

/**
 * The panel updating its own database. The project lives at a hosted address, which is
 * the only kind the Management API reaches; both hosts answer from the emulator.
 */

const REF = 'abcdefghijklmnopqrst'
const HOST = `https://${REF}.supabase.co`
const API = 'https://api.supabase.com'
const GOOD_TOKEN = 'sbp_good_0123456789abcdef'
const OTHER_TOKEN = 'sbp_other_account_9876543210'
const BAD_TOKEN = 'sbp_wrong_0000000000000000'

const realFetch = globalThis.fetch
let emulator: SupabaseEmulator
let db: Database
let owner: Person
/** SQL that reached the Management API */
let ran: string[]
/** How many reads of the version still see the schema from before the SQL */
let staleReads: number

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status })

/** The three endpoints of the Management API the panel calls, over the emulator */
async function managementApi(url: URL, init?: RequestInit): Promise<Response> {
  const token = new Headers(init?.headers)
    .get('authorization')
    ?.replace('Bearer ', '')
  if (token !== GOOD_TOKEN && token !== OTHER_TOKEN) {
    return json({ message: 'Unauthorized' }, 401)
  }
  const ref = token === GOOD_TOKEN ? REF : 'zzzzzzzzzzzzzzzzzzzz'
  if (url.pathname === '/v1/projects') {
    return json([{ id: ref, ref, name: 'Panel', status: 'ACTIVE_HEALTHY' }])
  }
  if (url.pathname !== `/v1/projects/${ref}/database/query`) {
    return json({ message: 'Not found' }, 404)
  }
  const { query } = JSON.parse(String(init?.body)) as { query: string }
  ran.push(query)
  try {
    const results = await emulator.admin.exec(query)
    return json(results.at(-1)?.rows ?? [], 201)
  } catch (error) {
    return json({ message: (error as Error).message }, 400)
  }
}

beforeAll(async () => {
  emulator = await startEmulator({ migrate: false })
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.origin === API) return managementApi(url, init)
    if (url.origin !== HOST) return realFetch(input, init)
    if (ran.length > 0 && staleReads > 0 && url.pathname.startsWith('/rest/')) {
      staleReads -= 1
      return json({ code: 'PGRST205', message: 'not in the schema cache' }, 404)
    }
    return realFetch(`${emulator.url}${url.pathname}${url.search}`, init)
  }) as typeof fetch
  Object.assign(getServerEnv(), {
    SUPABASE_URL: HOST,
    SUPABASE_SECRET_KEY: emulator.key,
    APP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  })
  delete getServerEnv().SUPABASE_ACCESS_TOKEN
  db = await getDb()
})

afterAll(async () => {
  globalThis.fetch = realFetch
  for (const name of [
    'SUPABASE_URL',
    'SUPABASE_SECRET_KEY',
    'APP_ENCRYPTION_KEY',
    'SUPABASE_ACCESS_TOKEN',
  ]) {
    delete getServerEnv()[name]
  }
  await emulator.stop()
})

/** A project as it was before this version of the code: only the first migration */
beforeEach(async () => {
  resetLoginLimiter()
  clearPanelStatusCache()
  ran = []
  staleReads = 0
  delete getServerEnv().SUPABASE_ACCESS_TOKEN
  await emulator.admin.exec(`
    drop schema public cascade;
    create schema public;
    grant usage on schema public to anon, authenticated, service_role;
  `)
  await emulator.admin.exec(MIGRATIONS[0].sql)
  owner = await addPerson(db, 'owner', { isOwner: true })
})

const migrate = (body: Record<string, unknown>, person = owner) =>
  call(migrateRoute.POST, {
    method: 'POST',
    person,
    body: { currentPassword: PASSWORD, ...body },
  })

const token = (method: 'PUT' | 'DELETE', body = {}, person = owner) =>
  call(tokenRoute[method], {
    method,
    person,
    body: { currentPassword: PASSWORD, ...body },
  })

const audited = (action: string) =>
  db.select('audit_logs', { where: { action } })

/** Nothing of a token in an answer or in the log, whatever happened */
async function expectNoToken(answer: Answer): Promise<void> {
  const log = await db.select('audit_logs')
  for (const secret of [GOOD_TOKEN, OTHER_TOKEN, BAD_TOKEN]) {
    expect(JSON.stringify(answer)).not.toContain(secret)
    expect(JSON.stringify(log)).not.toContain(secret)
  }
}

describe('updating with a button', () => {
  test('a pasted token brings version 1 to the latest, once', async () => {
    expect(await getSchemaVersion(db)).toBe(1)
    const answer = await migrate({ accessToken: GOOD_TOKEN })
    expect(answer.data).toEqual({
      before: 1,
      after: LATEST_SCHEMA_VERSION,
      latest: LATEST_SCHEMA_VERSION,
      tokenSaved: null,
    })
    expect(ran).toHaveLength(1)
    expect(ran[0]).not.toContain(
      'create table if not exists public.cp_projects'
    )
    expect(await audited('system.migrate')).toMatchObject([
      {
        actor_id: owner.id,
        before: { version: 1 },
        after: { version: LATEST_SCHEMA_VERSION },
      },
    ])
    expect(await readSettingSecret(db, ACCESS_TOKEN_SETTING)).toBeNull()
    expect((await checkPanelStatus()).state).toBe('ready')
    await expectNoToken(answer)

    const again = await migrate({ accessToken: GOOD_TOKEN })
    expect(again.data).toMatchObject({ before: 2, after: 2 })
    expect(ran).toHaveLength(1)
    expect(await audited('system.migrate')).toHaveLength(1)
  })

  test('keeps the token only when asked, and encrypted', async () => {
    const answer = await migrate({ accessToken: GOOD_TOKEN, remember: true })
    expect(answer.data.tokenSaved).toBe(true)
    const { rows } = await emulator.admin.query<{ secret: string }>(
      'select secret from cp_settings'
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].secret).not.toContain(GOOD_TOKEN)
    expect(await readSettingSecret(db, ACCESS_TOKEN_SETTING)).toBe(GOOD_TOKEN)
    expect(await audited('system.token_save')).toHaveLength(1)
    await expectNoToken(answer)
  })

  test('says so when the update worked and keeping the token did not', async () => {
    const key = getServerEnv().APP_ENCRYPTION_KEY
    delete getServerEnv().APP_ENCRYPTION_KEY
    const answer = await migrate({ accessToken: GOOD_TOKEN, remember: true })
    getServerEnv().APP_ENCRYPTION_KEY = key
    expect(answer.status).toBe(200)
    expect(answer.data).toMatchObject({ after: 2, tokenSaved: false })
  })

  test('waits for PostgREST to notice the new schema', async () => {
    staleReads = 2
    const answer = await migrate({ accessToken: GOOD_TOKEN, remember: true })
    expect(answer.data).toMatchObject({ after: 2, tokenSaved: true })
    expect(staleReads).toBe(0)
  })

  test('uses the token of the environment, and asks when there is none', async () => {
    const none = await migrate({})
    expect(none.error?.code).toBe('not_configured')
    expect(await loadMigrateAccess(await checkPanelStatus())).toEqual({
      hasToken: false,
      canRemember: true,
    })
    getServerEnv().SUPABASE_ACCESS_TOKEN = GOOD_TOKEN
    expect(await loadMigrateAccess(await checkPanelStatus())).toMatchObject({
      hasToken: true,
    })
    const answer = await migrate({})
    expect(answer.data).toMatchObject({ before: 1, after: 2 })
    await expectNoToken(answer)
  })

  test('a wrong token names its box and changes nothing', async () => {
    for (const accessToken of [BAD_TOKEN, OTHER_TOKEN]) {
      const answer = await migrate({ accessToken, remember: true })
      expect(answer.status).toBe(422)
      expect(answer.error?.fieldErrors?.accessToken).toHaveLength(1)
      await expectNoToken(answer)
    }
    expect(ran).toEqual([])
    expect(await getSchemaVersion(db)).toBe(1)
    expect(await audited('system.migrate')).toEqual([])
  })

  test('only an owner with the right password may run it', async () => {
    const admin = await addPerson(db, 'admin', {
      assignments: [{ role: 'admin', projectId: null, platforms: 'all' }],
    })
    expect((await migrate({ accessToken: GOOD_TOKEN }, admin)).status).toBe(403)
    const wrong = await migrate({
      accessToken: GOOD_TOKEN,
      currentPassword: 'khong phai mat khau',
    })
    expect(wrong.error?.code).toBe('wrong_password')
    expect(ran).toEqual([])
  })

  test('a project Supabase does not host is sent to the SQL', async () => {
    getServerEnv().SUPABASE_URL = emulator.url
    try {
      const answer = await migrate({ accessToken: GOOD_TOKEN })
      expect(answer.error?.code).toBe('not_hosted')
      expect(answer.error?.message).toContain('SQL Editor')
      expect(await loadMigrateAccess(await checkPanelStatus())).toBeNull()
    } finally {
      getServerEnv().SUPABASE_URL = HOST
    }
    expect(ran).toEqual([])
  })

  test('a brand-new database gets every table, as bun run db migrate does', async () => {
    await emulator.admin.exec(`
      drop schema public cascade;
      create schema public;
      grant usage on schema public to anon, authenticated, service_role;
    `)
    expect(await migratePanel(db, GOOD_TOKEN, REF)).toEqual({
      before: 0,
      after: LATEST_SCHEMA_VERSION,
    })
    expect((await checkPanelStatus()).state).toBe('no_admin')
  })
})

describe('the saved token', () => {
  test('waits for the update, then is checked, kept and forgotten', async () => {
    const early = await token('PUT', { accessToken: GOOD_TOKEN })
    expect(early.error?.code).toBe('schema_behind')
    await migrate({ accessToken: GOOD_TOKEN })

    const saved = await token('PUT', { accessToken: ` ${GOOD_TOKEN}\n` })
    expect(saved.data).toMatchObject({
      fromEnvironment: false,
      saved: { hint: '…cdef', updatedBy: 'owner', readable: true },
    })
    expect(await readSettingSecret(db, ACCESS_TOKEN_SETTING)).toBe(GOOD_TOKEN)
    await expectNoToken(saved)

    const removed = await token('DELETE')
    expect(removed.data).toEqual({ fromEnvironment: false, saved: null })
    expect(await readSettingSecret(db, ACCESS_TOKEN_SETTING)).toBeNull()
    await token('DELETE')
    expect(await audited('system.token_save')).toHaveLength(1)
    expect(await audited('system.token_delete')).toHaveLength(1)
  })

  test('is refused when it does not work or cannot see this project', async () => {
    await migrate({ accessToken: GOOD_TOKEN })
    for (const accessToken of [BAD_TOKEN, OTHER_TOKEN, 'có dấu cách']) {
      const answer = await token('PUT', { accessToken })
      expect(answer.status).toBe(422)
      expect(answer.error?.fieldErrors?.accessToken).toBeDefined()
      await expectNoToken(answer)
    }
    expect(await loadAccessTokenStatus(db)).toMatchObject({ saved: null })
  })

  test('is an owner matter', async () => {
    const admin = await addPerson(db, 'admin', {
      assignments: [{ role: 'admin', projectId: null, platforms: 'all' }],
    })
    const body = { accessToken: GOOD_TOKEN }
    expect((await token('PUT', body, admin)).status).toBe(403)
    expect((await token('DELETE', {}, admin)).status).toBe(403)
  })

  test('says when a changed encryption key made it unreadable', async () => {
    await migrate({ accessToken: GOOD_TOKEN, remember: true })
    const key = getServerEnv().APP_ENCRYPTION_KEY
    getServerEnv().APP_ENCRYPTION_KEY = randomBytes(32).toString('base64')
    const status = await loadAccessTokenStatus(db)
    getServerEnv().APP_ENCRYPTION_KEY = key
    expect(status.saved?.readable).toBe(false)
  })
})
