import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test'
import { startAppEmulator } from '../scripts/app-emulator'
import type { AppEmulator } from '../scripts/app-emulator'
import {
  PASSWORD,
  addPerson,
  addProject,
  call,
  startPanel,
} from './helpers/panel'
import type { Answer, Panel, Person } from './helpers/panel'
import * as provisionRoute from '~/app/api/admin/projects/[project]/env/[env]/provision/route'
import * as projectsRoute from '~/app/api/admin/projects/route'
import * as accountRoute from '~/app/api/admin/supabase/projects/route'
import type { ContentObject } from '~/lib/content-fields'
import {
  DEFAULT_ENVIRONMENTS,
  emptySupabase,
  newProjectSchema,
} from '~/lib/project-schema'
import { PROJECT_TEMPLATES, TEAM_SITE_MODULE } from '~/lib/project-templates'
import { tablesDocument } from '~/modules/app-data/manifest'
import { findModule } from '~/modules/registry'
import type { DocumentDef } from '~/modules/types'
import { declaredTables } from '~/server/app-backend/declared'
import { resetLoginLimiter } from '~/server/auth/rate-limit'
import { getServerEnv } from '~/server/env'
import { prepareTables } from '~/server/provision'
import type { ProvisionReport } from '~/server/provision'
import {
  listConnectors,
  readConnectorSecret,
} from '~/server/repositories/connectors'
import { publishDraft, saveDraft } from '~/server/repositories/documents'
import { findProject, listEnvironments } from '~/server/repositories/projects'
import type { Project } from '~/server/repositories/projects'
import { saveSetting } from '~/server/repositories/settings'
import { ACCESS_TOKEN_SETTING } from '~/server/supabase-management'

/** From one form to an app whose tables open, and every way that can go wrong */

const TOKEN = 'sbp_test_only_0123456789abcdef'
const REF = 'abcdefghijklmnopqrst'
/** Nothing listens here */
const NOWHERE = 'http://127.0.0.1:1'

let panel: Panel
let app: AppEmulator
let owner: Person
const realFetch = globalThis.fetch

beforeAll(async () => {
  panel = await startPanel()
  app = await startAppEmulator()
})
afterAll(async () => {
  await app.stop()
  await panel.stop()
})
beforeEach(async () => {
  resetLoginLimiter()
  await panel.reset()
  await app.reset()
  owner = await addPerson(panel.db, 'owner', { isOwner: true })
})
afterEach(() => {
  globalThis.fetch = realFetch
})

const pasted = (changes: object = {}) => ({
  ...emptySupabase('paste', DEFAULT_ENVIRONMENTS),
  url: app.url,
  secret: app.key,
  ...changes,
})

const create = (supabase?: object, changes: object = {}, by = owner) =>
  call(projectsRoute.POST, {
    method: 'POST',
    person: by,
    body: {
      name: 'Dol Share',
      slug: 'dol-share',
      platforms: [{ platform: 'ios' }],
      environments: DEFAULT_ENVIRONMENTS,
      modules: PROJECT_TEMPLATES[0].modules,
      ...(supabase ? { supabase, currentPassword: PASSWORD } : {}),
      ...changes,
    },
  })

const connect = (
  project: Project,
  supabase: object,
  { env = 'production', by = owner, currentPassword = PASSWORD } = {}
) =>
  call(provisionRoute.POST, {
    method: 'POST',
    person: by,
    params: { project: project.slug, env },
    body: { supabase, currentPassword },
  })

const outcome = ({ steps }: ProvisionReport) =>
  Object.fromEntries(steps.map(({ id, ok }) => [id, ok]))

async function tablesOf(slug: string, env = 'production') {
  const project = (await findProject(panel.db, slug)) as Project
  const environment = (await listEnvironments(panel.db, project.id)).find(
    ({ key }) => key === env
  )
  return declaredTables(
    panel.db,
    { projectId: project.id, environmentId: environment?.id ?? '' },
    owner
  )
}

/** Neither an answer nor the log may hold a key or the token */
async function expectNoSecret(answer: Answer) {
  const log = await panel.db.select('audit_logs')
  for (const text of [JSON.stringify(answer), JSON.stringify(log)]) {
    expect(text).not.toContain(app.key)
    expect(text).not.toContain(TOKEN)
  }
}

/** Supabase's own API, and the hosted address of the app led to its emulator */
function fakeSupabase(projects: object[]) {
  const asked: string[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.hostname === `${REF}.supabase.co`) {
      return realFetch(`${app.url}${url.pathname}${url.search}`, init)
    }
    if (url.hostname !== 'api.supabase.com') return realFetch(input, init)
    asked.push(url.pathname)
    const given = new Headers(init?.headers).get('authorization')
    if (given !== `Bearer ${TOKEN}`) return Response.json({}, { status: 401 })
    return Response.json(
      url.pathname === '/v1/projects'
        ? projects
        : [{ type: 'secret', name: 'default', api_key: app.key }]
    )
  }) as typeof fetch
  return asked
}

const HOSTED = [
  { ref: REF, name: 'Dol Share', region: 'ap-1', status: 'ACTIVE_HEALTHY' },
]

describe('templates', () => {
  test('each fills a form the server accepts, with modules that exist', () => {
    for (const row of PROJECT_TEMPLATES) {
      const parsed = newProjectSchema.safeParse({
        name: row.name,
        slug: `mau-${row.id}`,
        platforms: row.platforms.map((platform) => ({ platform })),
        environments: row.environments,
        modules: row.modules,
        supabase: emptySupabase('later', row.environments),
        currentPassword: '',
      })
      expect(parsed.success, row.id).toBe(true)
      expect(row.modules.filter((id) => !findModule(id))).toEqual([])
      expect(row.modules).not.toContain(TEAM_SITE_MODULE)
    }
  })
})

describe('a new project with a pasted key', () => {
  test('ends with a working connection and its tables open, read only', async () => {
    const answer = await create(pasted())
    expect(answer.status).toBe(201)
    expect(answer.data.provision.ok).toBe(true)
    expect(outcome(answer.data.provision)).toEqual({
      connector: true,
      check: true,
      tables: true,
      publish: true,
    })
    const [connector, ...others] = await listConnectors(
      panel.db,
      answer.data.id
    )
    expect(others).toEqual([])
    expect(connector.checkOk).toBe(true)
    expect(await readConnectorSecret(panel.db, connector.id)).toBe(app.key)

    const tables = await tablesOf('dol-share')
    expect(tables.map(({ name }) => name)).toContain('billing_accounts')
    expect(
      tables.some((row) => row.canInsert || row.canUpdate || row.canDelete)
    ).toBe(false)
    // Only the environment that was asked for
    expect(await tablesOf('dol-share', 'staging')).toEqual([])
    await expectNoSecret(answer)
  })

  test('leaves the tables closed when nobody asked for them', async () => {
    const { data } = await create(pasted({ readTables: false }))
    expect(outcome(data.provision)).toEqual({ connector: true, check: true })
    expect(await tablesOf('dol-share')).toEqual([])
  })

  test('is usable when Supabase cannot be reached, and says what failed', async () => {
    const answer = await create(pasted({ url: NOWHERE }))
    expect(answer.status).toBe(201)
    const report = answer.data.provision as ProvisionReport
    expect(report.ok).toBe(false)
    expect(outcome(report)).toEqual({ connector: true, check: false })
    expect(report.steps[1].message).toContain('Không kết nối được Supabase')
    expect(await findProject(panel.db, 'dol-share')).not.toBeNull()
    expect(await tablesOf('dol-share')).toEqual([])
    await expectNoSecret(answer)
  })

  test('asks for the password first, and makes nothing without it', async () => {
    const wrong = await create(pasted(), { currentPassword: 'khong dung dau' })
    expect(wrong.error?.code).toBe('wrong_password')
    const missing = await create(pasted(), { currentPassword: undefined })
    expect(missing.error?.fieldErrors).toHaveProperty('currentPassword')
    expect(await findProject(panel.db, 'dol-share')).toBeNull()
  })

  test('refuses a public key and an environment that is not there', async () => {
    const { error } = await create(
      pasted({ secret: 'sb_publishable_abc', environment: 'demo' })
    )
    expect(Object.keys(error?.fieldErrors ?? {})).toContain('supabase.secret')
    const other = await create(pasted({ environment: 'demo' }))
    // The dot is part of the name, which toHaveProperty would read as a path
    expect(Object.keys(other.error?.fieldErrors ?? {})).toEqual([
      'supabase.environment',
    ])
  })

  test('needs no password when Supabase is left for later', async () => {
    const { status, data } = await create()
    expect(status).toBe(201)
    expect(data.provision).toBeNull()
  })
})

describe('picking from the account', () => {
  const picked = () => ({
    ...emptySupabase('account', DEFAULT_ENVIRONMENTS),
    ref: REF,
  })
  const saveToken = () =>
    saveSetting(panel.db, ACCESS_TOKEN_SETTING, { secret: TOKEN }, owner)

  test('gets the key by itself, and keeps it to itself', async () => {
    await saveToken()
    fakeSupabase(HOSTED)
    const answer = await create(picked())
    expect(outcome(answer.data.provision)).toEqual({
      key: true,
      connector: true,
      check: true,
      tables: true,
      publish: true,
    })
    const [connector] = await listConnectors(panel.db, answer.data.id)
    expect(connector.config.url).toBe(`https://${REF}.supabase.co`)
    await expectNoSecret(answer)
  })

  test('lists projects only with a token, and never shows it', async () => {
    const asked = fakeSupabase(HOSTED)
    const before = await call(accountRoute.GET, { person: owner })
    expect(before.data).toEqual({ state: 'no_token', projects: [] })
    expect(asked).toEqual([])
    await saveToken()
    const after = await call(accountRoute.GET, { person: owner })
    expect(after.data.state).toBe('ready')
    expect(after.data.projects).toEqual([
      {
        ref: REF,
        name: 'Dol Share',
        region: 'ap-1',
        isActive: true,
        isPanel: false,
      },
    ])
    await expectNoSecret(after)
  })

  test("never hands out the key of the panel's own project", async () => {
    await saveToken()
    const own = 'zyxwvutsrqponmlkjihg'
    const env = getServerEnv()
    const address = env.SUPABASE_URL as string
    const asked = fakeSupabase([{ ...HOSTED[0], ref: own }])
    const answers = globalThis.fetch
    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => {
      const url = String(input instanceof Request ? input.url : input)
      return answers(url.replace(`https://${own}.supabase.co`, address), init)
    }) as typeof fetch
    env.SUPABASE_URL = `https://${own}.supabase.co`
    try {
      const { status, data } = await create({ ...picked(), ref: own })
      expect(status).toBe(201)
      expect(outcome(data.provision)).toEqual({ key: false })
      expect(await listConnectors(panel.db, data.id)).toEqual([])
      expect(asked).toEqual([])
    } finally {
      env.SUPABASE_URL = address
    }
  })

  test('says what to do when the token no longer works', async () => {
    await saveSetting(
      panel.db,
      ACCESS_TOKEN_SETTING,
      { secret: 'sbp_expired_token' },
      owner
    )
    fakeSupabase(HOSTED)
    const list = await call(accountRoute.GET, { person: owner })
    expect([list.status, list.error?.code]).toEqual([409, 'auth'])
    // The project is there all the same, with nothing half connected
    const { status, data } = await create(picked())
    expect(status).toBe(201)
    expect(outcome(data.provision)).toEqual({ key: false })
    expect(await listConnectors(panel.db, data.id)).toEqual([])
  })

  test('is not for a role held on one project alone', async () => {
    await saveToken()
    const asked = fakeSupabase(HOSTED)
    const project = await addProject(panel.db, owner)
    const admin = await addPerson(panel.db, 'one-project', {
      assignments: [{ role: 'admin', projectId: project.id, platforms: 'all' }],
    })
    const { data } = await call(accountRoute.GET, { person: admin })
    expect(data).toEqual({ state: 'not_allowed', projects: [] })
    const refused = await connect(project, picked(), { by: admin })
    expect(refused.error?.code).toBe('forbidden_account')
    expect(asked).toEqual([])
    // Their own key is theirs to use
    const own = await connect(project, pasted({ readTables: false }), {
      by: admin,
    })
    expect(own.data.ok).toBe(true)
  })
})

describe('an existing project', () => {
  const MODULES = ['app-data']

  test('takes a password and the permission to manage connections', async () => {
    const project = await addProject(panel.db, owner, 'dol-share', MODULES)
    const viewer = await addPerson(panel.db, 'viewer', {
      assignments: [{ role: 'viewer', projectId: null, platforms: 'all' }],
    })
    expect((await connect(project, pasted(), { by: viewer })).status).toBe(403)
    const wrong = await connect(project, pasted(), { currentPassword: 'sai' })
    expect(wrong.error?.code).toBe('wrong_password')
    expect(await listConnectors(panel.db, project.id)).toEqual([])
  })

  test('connected twice keeps one connection and declares nothing twice', async () => {
    const project = await addProject(panel.db, owner, 'dol-share', MODULES)
    await connect(project, pasted())
    const before = await tablesOf('dol-share')
    const again = await connect(project, pasted())
    expect(again.data.ok).toBe(true)
    expect(await listConnectors(panel.db, project.id)).toHaveLength(1)
    expect(await tablesOf('dol-share')).toEqual(before)
  })

  test('a key that does not work leaves the working one in place', async () => {
    const project = await addProject(panel.db, owner, 'dol-share', MODULES)
    await connect(project, pasted())
    const { data } = await connect(project, pasted({ secret: 'sb_secret_no' }))
    expect(outcome(data)).toEqual({ connector: false })
    const [connector] = await listConnectors(panel.db, project.id)
    expect(await readConnectorSecret(panel.db, connector.id)).toBe(app.key)
  })

  test('is not moved to another Supabase behind anyone’s back', async () => {
    const project = await addProject(panel.db, owner, 'dol-share', MODULES)
    await connect(project, pasted())
    const { data } = await connect(project, pasted({ url: NOWHERE }))
    expect(outcome(data)).toEqual({ connector: false })
    expect(data.steps[0].message).toContain('một Supabase khác')
    expect(await listConnectors(panel.db, project.id)).toHaveLength(1)
  })

  test('keeps what people declared, and never publishes their draft', async () => {
    const project = await addProject(panel.db, owner, 'dol-share', MODULES)
    const [production] = (await listEnvironments(panel.db, project.id)).filter(
      ({ key }) => key === 'production'
    )
    const address = {
      projectId: project.id,
      environmentId: production.id,
      module: 'app-data',
      definition: tablesDocument as unknown as DocumentDef,
    }
    const mine = tablesDocument.read({
      tables: [
        {
          id: 'mine',
          name: 'billing_accounts',
          label: 'Tài khoản trả phí',
          operations: ['update'],
          columns: [
            {
              name: 'user_id',
              label: 'Người dùng',
              kind: 'uuid',
              flags: ['key'],
            },
          ],
        },
      ],
    })
    const draft = await saveDraft(panel.db, address, mine, {
      actor: owner,
      expectedUpdatedAt: null,
    })
    const early = await connect(project, pasted())
    expect(outcome(early.data).publish).toBe(false)
    expect(await tablesOf('dol-share')).toEqual([])

    await publishDraft(panel.db, address, draft, {
      actor: owner,
      expectedUpdatedAt: draft.updatedAt ?? '',
    })
    const { data } = await connect(project, pasted())
    expect(data.ok).toBe(true)
    const tables = await tablesOf('dol-share')
    expect(tables.length).toBeGreaterThan(1)
    const kept = tables.find(({ name }) => name === 'billing_accounts')
    expect([kept?.label, kept?.canUpdate, kept?.columns.length]).toEqual([
      'Tài khoản trả phí',
      true,
      1,
    ])
  })

  test('says so when the module is off', async () => {
    const project = await addProject(panel.db, owner, 'dol-share', ['files'])
    const { data } = await connect(project, pasted())
    expect(outcome(data)).toEqual({
      connector: true,
      check: true,
      tables: false,
    })
  })
})

describe('tables nobody looked at yet', () => {
  const column = (name: string, flags: string[] = []): ContentObject => ({
    name,
    label: name,
    kind: 'text',
    flags,
    fill: '',
    options: [],
    maxLength: '',
  })
  const table = (name: string, columns: ContentObject[]): ContentObject => ({
    name,
    label: name,
    description: '',
    operations: ['insert', 'delete'],
    orderBy: '',
    direction: 'desc',
    columns,
  })

  test('open without columns that read like secrets, and never for changes', () => {
    const { rows, hidden, skipped } = prepareTables([
      table('users', [
        column('id', ['key', 'nullable']),
        column('password_hash'),
        column('accessToken'),
        column('keyboard'),
      ]),
      table('vault', [column('secret')]),
      table('cp_admins', [column('id')]),
    ])
    expect(rows.map(({ name }) => name)).toEqual(['users'])
    expect(rows[0].operations).toEqual([])
    expect(
      (rows[0].columns as ContentObject[]).map(({ name, flags }) => [
        name,
        flags,
      ])
    ).toEqual([
      ['id', ['key']],
      ['keyboard', []],
    ])
    expect(hidden).toEqual([
      'users.password_hash',
      'users.accessToken',
      'vault.secret',
    ])
    expect(skipped).toEqual(['vault', 'cp_admins'])
  })
})
