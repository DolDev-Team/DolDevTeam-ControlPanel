import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test'
import { startAppEmulator } from '../scripts/app-emulator'
import {
  PASSWORD,
  addPerson,
  addProject,
  call,
  startPanel,
} from './helpers/panel'
import type { Panel, Person } from './helpers/panel'
import * as account from '~/app/api/admin/account/route'
import * as loginRoute from '~/app/api/admin/auth/login/route'
import * as logoutRoute from '~/app/api/admin/auth/logout/route'
import * as operatorRoute from '~/app/api/admin/operators/[id]/route'
import * as operatorsRoute from '~/app/api/admin/operators/route'
import * as connectorRoute from '~/app/api/admin/projects/[project]/connectors/[id]/route'
import * as connectorTestRoute from '~/app/api/admin/projects/[project]/connectors/[id]/test/route'
import * as connectorsRoute from '~/app/api/admin/projects/[project]/connectors/route'
import * as environmentRoute from '~/app/api/admin/projects/[project]/environments/[id]/route'
import * as environmentsRoute from '~/app/api/admin/projects/[project]/environments/route'
import * as publishRoute from '~/app/api/admin/projects/[project]/env/[env]/documents/[module]/[key]/publish/route'
import * as restoreRoute from '~/app/api/admin/projects/[project]/env/[env]/documents/[module]/[key]/restore/route'
import * as revisionsRoute from '~/app/api/admin/projects/[project]/env/[env]/documents/[module]/[key]/revisions/route'
import * as documentRoute from '~/app/api/admin/projects/[project]/env/[env]/documents/[module]/[key]/route'
import * as keyRoute from '~/app/api/admin/projects/[project]/keys/[id]/route'
import * as keysRoute from '~/app/api/admin/projects/[project]/keys/route'
import * as platformsRoute from '~/app/api/admin/projects/[project]/platforms/route'
import * as projectRoute from '~/app/api/admin/projects/[project]/route'
import * as projectsRoute from '~/app/api/admin/projects/route'
import * as roleRoute from '~/app/api/admin/roles/[id]/route'
import * as rolesRoute from '~/app/api/admin/roles/route'
import { resetLoginLimiter } from '~/server/auth/rate-limit'
import { getServerEnv } from '~/server/env'
import { listClientKeys } from '~/server/repositories/client-keys'
import { listEnvironments } from '~/server/repositories/projects'
import type { Project } from '~/server/repositories/projects'
import { createRole } from '~/server/repositories/roles'

let panel: Panel
let owner: Person
let project: Project

beforeAll(async () => {
  panel = await startPanel()
})
afterAll(() => panel.stop())
beforeEach(async () => {
  resetLoginLimiter()
  await panel.reset()
  owner = await addPerson(panel.db, 'owner', { isOwner: true })
  project = await addProject(panel.db, owner)
})

const everyProject = (role: string) => ({
  role,
  projectId: null,
  platforms: 'all' as const,
})

async function audited(action: string) {
  return panel.db.select('audit_logs', { where: { action } })
}

describe('signing in', () => {
  const bootstrap = {
    ADMIN_EMAIL: 'first@example.com',
    ADMIN_PASSWORD: 'con meo xanh nhay qua 71',
  }

  test('the first login creates the owner, and only the first', async () => {
    await panel.reset()
    Object.assign(getServerEnv(), bootstrap)
    const attempt = (email: string, password: string) =>
      call(loginRoute.POST, {
        method: 'POST',
        body: { email, password, remember: false },
      })
    expect((await attempt(bootstrap.ADMIN_EMAIL, 'sai')).status).toBe(401)
    const first = await attempt(bootstrap.ADMIN_EMAIL, bootstrap.ADMIN_PASSWORD)
    expect(first.status).toBe(200)
    expect(first.headers.get('set-cookie')).toContain('dol_panel_session=')
    expect(first.headers.get('set-cookie')).toContain('HttpOnly')
    const [row] = await panel.db.select('operators')
    expect(row).toMatchObject({ email: bootstrap.ADMIN_EMAIL, is_owner: true })
    expect(await panel.db.count('operators')).toBe(1)
    for (const name of Object.keys(bootstrap)) delete getServerEnv()[name]
  })

  test('signing out ends every session of that person', async () => {
    const read = () => call(account.GET, { person: owner })
    expect((await read()).status).toBe(200)
    await call(logoutRoute.POST, { method: 'POST', person: owner })
    expect((await read()).status).toBe(401)
  })

  test('another origin, or none, is refused before anything else', async () => {
    for (const origin of ['https://evil.example', '']) {
      const answer = await call(projectsRoute.POST, {
        method: 'POST',
        person: owner,
        headers: { origin },
        body: {},
      })
      expect(answer.error?.code).toBe('bad_origin')
    }
  })
})

describe('projects', () => {
  const input = {
    name: 'App mới',
    slug: 'app-moi',
    platforms: [{ platform: 'android', identifier: 'com.example.app' }],
    environments: [
      { key: 'production', name: 'Production', isProtected: true },
    ],
    modules: ['remote-config', 'khong-co'],
  }

  test('one request makes the project, its environment and its key', async () => {
    const answer = await call(projectsRoute.POST, {
      method: 'POST',
      person: owner,
      body: input,
    })
    expect(answer.status).toBe(201)
    expect(answer.data.modules).toEqual(['remote-config'])
    const keys = await listClientKeys(panel.db, answer.data.id)
    expect(keys).toHaveLength(1)
    expect(keys[0].publicValue).toStartWith('cpk_')
    expect(await audited('project.create')).toHaveLength(1)
  })

  test('a taken slug names the field and leaves nothing behind', async () => {
    const answer = await call(projectsRoute.POST, {
      method: 'POST',
      person: owner,
      body: { ...input, slug: project.slug },
    })
    expect(answer.status).toBe(409)
    expect(answer.error?.fieldErrors?.slug).toBeDefined()
    expect(await panel.db.count('projects')).toBe(1)
    expect(await panel.db.count('environments')).toBe(2)
  })

  test('only a role for every project may add one', async () => {
    const local = await addPerson(panel.db, 'local', {
      assignments: [{ role: 'admin', projectId: project.id, platforms: 'all' }],
    })
    const wide = await addPerson(panel.db, 'wide', {
      assignments: [everyProject('admin')],
    })
    const create = (person: Person) =>
      call(projectsRoute.POST, { method: 'POST', person, body: input })
    expect((await create(local)).status).toBe(403)
    expect((await create(wide)).status).toBe(201)
  })

  test('a project nobody gave you does not exist', async () => {
    const stranger = await addPerson(panel.db, 'stranger')
    const answer = await call(projectRoute.PATCH, {
      method: 'PATCH',
      person: stranger,
      params: { project: project.slug },
      body: { name: 'x', expectedUpdatedAt: project.updatedAt },
    })
    expect(answer.status).toBe(404)
  })

  test('an old form is told who saved first', async () => {
    const save = (name: string) =>
      call(projectRoute.PATCH, {
        method: 'PATCH',
        person: owner,
        params: { project: project.slug },
        body: { name, expectedUpdatedAt: project.updatedAt },
      })
    expect((await save('Một')).status).toBe(200)
    const second = await save('Hai')
    expect(second.status).toBe(409)
    expect(second.error?.details).toMatchObject({ updatedBy: 'owner' })
    expect(await audited('project.update')).toMatchObject([
      { before: { name: 'Dol Share' }, after: { name: 'Một' } },
    ])
  })

  test('platforms become exactly the ones sent', async () => {
    const answer = await call(platformsRoute.PUT, {
      method: 'PUT',
      person: owner,
      params: { project: project.slug },
      body: {
        platforms: [
          { platform: 'macos', identifier: 'com.doldev.share' },
          { platform: 'ios', identifier: 'com.doldev.share' },
        ],
        expectedUpdatedAt: project.updatedAt,
      },
    })
    expect(
      answer.data.platforms.map((row: { platform: string }) => row.platform)
    ).toEqual(['ios', 'macos'])
    expect(answer.data.platforms[0].identifier).toBe('com.doldev.share')
  })

  test('deleting takes an owner, the password and the slug', async () => {
    const admin = await addPerson(panel.db, 'admin', {
      assignments: [everyProject('admin')],
    })
    const remove = (person: Person, slug: string, currentPassword = PASSWORD) =>
      call(projectRoute.DELETE, {
        method: 'DELETE',
        person,
        params: { project: project.slug },
        body: { slug, currentPassword },
      })
    expect((await remove(admin, project.slug)).status).toBe(403)
    expect((await remove(owner, project.slug, 'sai')).status).toBe(422)
    expect((await remove(owner, 'khac')).error?.code).toBe('slug_mismatch')
    expect((await remove(owner, project.slug)).status).toBe(200)
    for (const table of [
      'projects',
      'environments',
      'client_keys',
      'project_platforms',
    ] as const) {
      expect(await panel.db.count(table)).toBe(0)
    }
    expect(await audited('project.delete')).toMatchObject([
      { entity_label: 'Dol Share' },
    ])
  })
})

describe('environments and keys', () => {
  test('a new environment comes last, with a key of its own', async () => {
    const answer = await call(environmentsRoute.POST, {
      method: 'POST',
      person: owner,
      params: { project: project.slug },
      body: { key: 'beta', name: 'Beta', isProtected: false },
    })
    expect(answer.status).toBe(201)
    const environments = await listEnvironments(panel.db, project.id)
    expect(environments.map(({ key }) => key)).toEqual([
      'staging',
      'production',
      'beta',
    ])
    expect(await listClientKeys(panel.db, project.id)).toHaveLength(3)
  })

  test('taking protection off asks for the password; deleting needs it off', async () => {
    const [, production] = await listEnvironments(panel.db, project.id)
    const params = { project: project.slug, id: production.id }
    const unprotect = (currentPassword?: string) =>
      call(environmentRoute.PATCH, {
        method: 'PATCH',
        person: owner,
        params,
        body: {
          isProtected: false,
          expectedUpdatedAt: production.updatedAt,
          currentPassword,
        },
      })
    const remove = () =>
      call(environmentRoute.DELETE, {
        method: 'DELETE',
        person: owner,
        params,
        body: { currentPassword: PASSWORD },
      })
    expect((await remove()).error?.code).toBe('not_deletable')
    expect((await unprotect()).error?.code).toBe('wrong_password')
    expect((await unprotect(PASSWORD)).status).toBe(200)
    expect((await remove()).status).toBe(200)
  })

  test('the last environment stays', async () => {
    const [staging] = await listEnvironments(panel.db, project.id)
    await panel.emulator.admin.query(
      `delete from cp_environments where id <> '${staging.id}'`
    )
    const answer = await call(environmentRoute.DELETE, {
      method: 'DELETE',
      person: owner,
      params: { project: project.slug, id: staging.id },
      body: { currentPassword: PASSWORD },
    })
    expect(answer.error?.code).toBe('not_deletable')
  })

  test('a server key is shown once and stored only as a hash', async () => {
    const [staging] = await listEnvironments(panel.db, project.id)
    const { data } = await call(keysRoute.POST, {
      method: 'POST',
      person: owner,
      params: { project: project.slug },
      body: {
        environmentId: staging.id,
        kind: 'server',
        name: 'Máy chủ',
        currentPassword: PASSWORD,
      },
    })
    expect(data.value).toStartWith('csk_')
    expect(data.key.publicValue).toBeNull()
    const { rows } = await panel.emulator.admin.query(
      'select cp_client_keys::text as row from cp_client_keys'
    )
    expect(JSON.stringify(rows)).not.toContain(data.value)
    expect(JSON.stringify(await audited('key.create'))).not.toContain(
      data.value
    )
    const revoke = () =>
      call(keyRoute.DELETE, {
        method: 'DELETE',
        person: owner,
        params: { project: project.slug, id: data.key.id },
        body: { currentPassword: PASSWORD },
      })
    expect((await revoke()).data.revokedAt).not.toBeNull()
    expect((await revoke()).status).toBe(404)
  })

  test('a server key opens every variable, so it takes the password and the right to change them', async () => {
    const [staging] = await listEnvironments(panel.db, project.id)
    const { id } = await createRole(
      panel.db,
      { name: 'Giữ khoá', permissions: ['project.read', 'keys.manage'] },
      owner
    )
    const keeper = await addPerson(panel.db, 'keeper', {
      assignments: [
        { role: `custom:${id}`, projectId: project.id, platforms: 'all' },
      ],
    })
    const create = (person: Person, body: Record<string, unknown>) =>
      call(keysRoute.POST, {
        method: 'POST',
        person,
        params: { project: project.slug },
        body: { environmentId: staging.id, name: 'Khoá', ...body },
      })
    const server = { kind: 'server', currentPassword: PASSWORD }

    expect((await create(keeper, { kind: 'public' })).status).toBe(201)
    expect((await create(keeper, server)).status).toBe(403)

    for (const currentPassword of [undefined, 'sai mat khau']) {
      const refused = await create(owner, { kind: 'server', currentPassword })
      expect(refused.status).toBe(422)
      expect(refused.error?.fieldErrors).toHaveProperty('currentPassword')
    }
    expect((await create(owner, server)).status).toBe(201)
  })
})

describe('connections', () => {
  const SECRET = 'sb_secret_bi_mat_cua_app_1234'
  const create = (body: Record<string, unknown> = {}, person = owner) =>
    call(connectorsRoute.POST, {
      method: 'POST',
      person,
      params: { project: project.slug },
      body: {
        type: 'supabase',
        name: 'Supabase của app',
        environmentId: null,
        config: { url: 'https://abcd.supabase.co' },
        secret: SECRET,
        expiresAt: null,
        ...body,
      },
    })

  test('the secret is never in an answer, a row in clear, or the log', async () => {
    const { data, status } = await create()
    expect(status).toBe(201)
    expect(data.secretHint).toBe('1234')
    expect(data).not.toHaveProperty('secret')
    const { rows } = await panel.emulator.admin.query(
      'select c::text as row from cp_connectors c'
    )
    expect(JSON.stringify(rows)).not.toContain(SECRET)
    expect(JSON.stringify(await audited('connector.create'))).not.toContain(
      'bi_mat'
    )
  })

  test('an unknown box, a missing address and an unknown type are refused', async () => {
    expect(
      (await create({ config: { url: 'https://a.co', x: '1' } })).error
        ?.fieldErrors
    ).toHaveProperty(['config.x'])
    expect((await create({ config: {} })).error?.fieldErrors).toHaveProperty([
      'config.url',
    ])
    expect((await create({ type: 'ftp' })).status).toBe(422)
  })

  test('moving the address asks for the secret again', async () => {
    const { data } = await create()
    const update = (body: Record<string, unknown>) =>
      call(connectorRoute.PATCH, {
        method: 'PATCH',
        person: owner,
        params: { project: project.slug, id: data.id },
        body: {
          type: 'supabase',
          name: 'Tên mới',
          environmentId: null,
          config: { url: 'https://abcd.supabase.co' },
          expiresAt: null,
          expectedUpdatedAt: data.updatedAt,
          ...body,
        },
      })
    expect(
      (await update({ config: { url: 'https://evil.example' } })).error
        ?.fieldErrors
    ).toHaveProperty('secret')
    const renamed = await update({})
    expect(renamed.data).toMatchObject({ name: 'Tên mới', secretHint: '1234' })
  })

  test('the check asks the real service with the stored secret', async () => {
    const app = await startAppEmulator()
    const check = async (url: string, secret: string) => {
      const { data } = await create({ config: { url }, secret })
      const answer = await call(connectorTestRoute.POST, {
        method: 'POST',
        person: owner,
        params: { project: project.slug, id: data.id },
      })
      return answer.data
    }
    try {
      expect(await check(app.url, app.key)).toMatchObject({
        ok: true,
        connector: { checkOk: true },
      })
      expect(await check(app.url, SECRET)).toMatchObject({
        ok: false,
        connector: { checkOk: false },
      })
      // The panel's own database holds its people and keys: it is never an app's
      expect(await check(panel.emulator.url, panel.emulator.key)).toMatchObject(
        {
          ok: false,
          message: expect.stringContaining('chính trang quản trị'),
        }
      )
    } finally {
      await app.stop()
    }
  })

  test('a developer sees the project but cannot touch connections', async () => {
    const developer = await addPerson(panel.db, 'dev', {
      assignments: [everyProject('developer')],
    })
    expect((await create({}, developer)).status).toBe(403)
  })
})

describe('documents', () => {
  const at = (env = 'staging', extra = {}) => ({
    project: project.slug,
    env,
    module: 'remote-config',
    key: 'system',
    ...extra,
  })
  const read = (person = owner, env?: string) =>
    call(documentRoute.GET, { person, params: at(env) })
  const save = (
    value: unknown,
    expectedUpdatedAt: string | null,
    person = owner,
    env?: string
  ) =>
    call(documentRoute.PUT, {
      method: 'PUT',
      person,
      params: at(env),
      body: { value, expectedUpdatedAt },
    })
  const publish = (
    expectedUpdatedAt: string,
    person = owner,
    body = {},
    env?: string
  ) =>
    call(publishRoute.POST, {
      method: 'POST',
      person,
      params: at(env),
      body: { expectedUpdatedAt, ...body },
    })
  const restore = (number: number, expectedUpdatedAt: string, person = owner) =>
    call(restoreRoute.POST, {
      method: 'POST',
      person,
      params: at(),
      body: { number, expectedUpdatedAt },
    })
  const timeout = (requestTimeoutMs: number, overrides = {}) => ({
    base: { requestTimeoutMs },
    overrides,
  })

  test('draft, publish, publish again, restore', async () => {
    expect((await read()).data).toMatchObject({
      id: null,
      publishedNumber: 0,
      hasChanges: false,
    })
    const draft = await save(timeout(5000), null)
    expect(draft.data).toMatchObject({ hasChanges: true, published: null })

    const first = await publish(draft.data.updatedAt, owner, { note: 'Đầu' })
    expect(first.data).toMatchObject({
      publishedNumber: 1,
      published: timeout(5000),
      hasChanges: false,
    })
    const again = await publish(first.data.updatedAt)
    expect(again.error?.code).toBe('nothing_to_publish')

    const edited = await save(
      timeout(9000, { ios: { uploadMaxMb: 20 } }),
      first.data.updatedAt
    )
    // What apps get has not moved yet
    expect(edited.data.published).toEqual(timeout(5000))
    const second = await publish(edited.data.updatedAt)
    expect(second.data.publishedNumber).toBe(2)

    const back = await restore(1, second.data.updatedAt)
    expect(back.data).toMatchObject({
      publishedNumber: 3,
      published: timeout(5000),
      draft: timeout(5000),
    })
    const { data: revisions } = await call(revisionsRoute.GET, {
      person: owner,
      params: at(),
    })
    expect(
      revisions.map((row: Record<string, unknown>) => [
        row.number,
        row.restoredFrom,
        row.note,
        (row.changes as unknown[]).length,
      ])
    ).toEqual([
      [3, 1, null, 2],
      [2, null, null, 2],
      [1, null, 'Đầu', 1],
    ])
    // The other environment is its own document
    expect((await read(owner, 'production')).data.publishedNumber).toBe(0)
  })

  test('two people publishing at once: one publishes, one is told', async () => {
    const draft = await save(timeout(5000), null)
    const answers = await Promise.all([
      publish(draft.data.updatedAt),
      publish(draft.data.updatedAt),
    ])
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409])
    expect(await panel.db.count('revisions')).toBe(1)
  })

  test('two first drafts at once: the second is told, not overwritten', async () => {
    const answers = await Promise.all([
      save(timeout(5000), null),
      save(timeout(6000), null),
    ])
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409])
  })

  test('a protected environment asks for the password to publish', async () => {
    const draft = await save(timeout(5000), null, owner, 'production')
    const stamp = draft.data.updatedAt
    expect((await publish(stamp, owner, {}, 'production')).error?.code).toBe(
      'wrong_password'
    )
    const body = { currentPassword: PASSWORD }
    expect((await publish(stamp, owner, body, 'production')).status).toBe(200)
  })

  test('a bad value names its field and stores nothing', async () => {
    const answer = await save(timeout(5), null)
    expect(answer.status).toBe(422)
    expect(answer.error?.fieldErrors).toHaveProperty([
      'value.base.requestTimeoutMs',
    ])
    expect(await panel.db.count('documents')).toBe(0)
  })

  test('a Mobile developer changes iOS, not Windows nor the common value', async () => {
    const mobile = await addPerson(panel.db, 'mobile', {
      assignments: [
        { role: 'developer', projectId: project.id, platforms: 'mobile' },
      ],
    })
    const before = await save(timeout(5000), null)
    const stamp = before.data.updatedAt
    for (const value of [
      timeout(6000),
      timeout(5000, { windows: { uploadMaxMb: 5 } }),
    ]) {
      expect((await save(value, stamp, mobile)).error?.code).toBe(
        'forbidden_platform'
      )
    }
    const own = await save(
      timeout(5000, { ios: { uploadMaxMb: 5 } }),
      stamp,
      mobile
    )
    expect(own.status).toBe(200)
    // The draft also holds the owner's unpublished common value
    expect((await publish(own.data.updatedAt, mobile)).error?.code).toBe(
      'forbidden_platform'
    )
    const published = await publish(own.data.updatedAt)
    const next = await save(
      timeout(5000, { ios: { uploadMaxMb: 6 } }),
      published.data.updatedAt,
      mobile
    )
    expect((await publish(next.data.updatedAt, mobile)).status).toBe(200)
  })

  test('restoring is refused when it would discard a draft out of reach', async () => {
    const mobile = await addPerson(panel.db, 'mobile', {
      assignments: [
        { role: 'developer', projectId: project.id, platforms: 'mobile' },
      ],
    })
    const one = await publish((await save(timeout(5000), null)).data.updatedAt)
    const withIos = timeout(5000, { ios: { uploadMaxMb: 5 } })
    const two = await publish(
      (
        await save(withIos, one.data.updatedAt)
      ).data.updatedAt
    )
    const draft = await save(
      timeout(7000, { ios: { uploadMaxMb: 5 } }),
      two.data.updatedAt
    )
    expect((await restore(1, draft.data.updatedAt, mobile)).error?.code).toBe(
      'forbidden_platform'
    )
  })

  test('dropping a field from the code leaves drafts and history usable', async () => {
    const mobile = await addPerson(panel.db, 'mobile', {
      assignments: [
        { role: 'developer', projectId: project.id, platforms: 'mobile' },
      ],
    })
    const one = await publish((await save(timeout(5000), null)).data.updatedAt)
    const two = await publish(
      (
        await save(timeout(6000), one.data.updatedAt)
      ).data.updatedAt
    )
    // As if an older version of the code had declared `gone`
    const old = { base: { requestTimeoutMs: 6000, gone: 1 }, overrides: {} }
    await panel.db.update(
      'documents',
      { id: two.data.id },
      { draft: old, published_value: old }
    )
    expect((await read()).data).toMatchObject({
      draft: timeout(6000),
      hasChanges: false,
    })
    // The common value did not change, so a Mobile role may still save
    const ios = timeout(6000, { ios: { uploadMaxMb: 5 } })
    const draft = await save(ios, two.data.updatedAt, mobile)
    expect(draft.status).toBe(200)
    const three = await publish(draft.data.updatedAt, mobile)
    expect(three.data).toMatchObject({ publishedNumber: 3, published: ios })
    const [row] = await panel.db.select('documents', { limit: 1 })
    expect(row.published_value).toEqual(ios)
    expect((await restore(1, three.data.updatedAt)).data.published).toEqual(
      timeout(5000)
    )
  })

  test("a draft today's rules refuse says so instead of reaching apps", async () => {
    const draft = await save(timeout(5000), null)
    await panel.db.update(
      'documents',
      { id: draft.data.id },
      { draft: timeout(1) }
    )
    const answer = await publish(draft.data.updatedAt)
    expect(answer.error?.code).toBe('invalid')
    expect(answer.error?.message).toContain('không còn hợp lệ')
    expect(await panel.db.count('revisions')).toBe(0)
  })

  test('a viewer reads and cannot write; a stranger finds nothing', async () => {
    const viewer = await addPerson(panel.db, 'viewer', {
      assignments: [everyProject('viewer')],
    })
    const stranger = await addPerson(panel.db, 'stranger')
    expect((await read(viewer)).status).toBe(200)
    expect((await save(timeout(5000), null, viewer)).status).toBe(403)
    expect((await read(stranger)).status).toBe(404)
  })

  test('a module that is off, unknown names and environments are 404', async () => {
    const missing = [
      { module: 'nope' },
      { key: 'nope' },
      { env: 'nope' },
      { project: 'nope' },
    ]
    for (const extra of missing) {
      const answer = await call(documentRoute.GET, {
        person: owner,
        params: at('staging', extra),
      })
      expect(answer.status).toBe(404)
    }
    await panel.db.update('projects', { id: project.id }, { modules: [] })
    expect((await read()).status).toBe(404)
  })
})

describe('people and roles', () => {
  const stepUp = { currentPassword: PASSWORD }

  test('a new person gets a one-time password and their roles', async () => {
    const { data, status } = await call(operatorsRoute.POST, {
      method: 'POST',
      person: owner,
      body: {
        ...stepUp,
        email: 'moi@example.com',
        name: 'Người mới',
        isOwner: false,
        assignments: [
          { role: 'viewer', projectId: project.id, platforms: 'mobile' },
        ],
      },
    })
    expect(status).toBe(201)
    expect(data.oneTimePassword.length).toBeGreaterThanOrEqual(12)
    expect(data.user.mustChangePassword).toBe(true)
    expect(JSON.stringify(data.user)).not.toContain('hash')
    expect(await panel.db.select('role_assignments')).toMatchObject([
      { operator_id: data.user.id, role: 'viewer', platforms: 'mobile' },
    ])
    expect(JSON.stringify(await audited('operator.create'))).not.toContain(
      data.oneTimePassword
    )
  })

  test('a role or project that is gone refuses before anyone is created', async () => {
    const answer = await call(operatorsRoute.POST, {
      method: 'POST',
      person: owner,
      body: {
        ...stepUp,
        email: 'moi@example.com',
        name: 'Người mới',
        isOwner: false,
        assignments: [{ role: 'custom:x', projectId: 'y', platforms: 'all' }],
      },
    })
    expect(Object.keys(answer.error?.fieldErrors ?? {})).toEqual([
      'assignments.0.role',
      'assignments.0.projectId',
    ])
    expect(await panel.db.count('operators')).toBe(1)
  })

  test('only an owner manages people, and not their own rank', async () => {
    const admin = await addPerson(panel.db, 'admin', {
      assignments: [everyProject('admin')],
    })
    const change = (person: Person, target: Person, changes: object) =>
      call(operatorRoute.PATCH, {
        method: 'PATCH',
        person,
        params: { id: target.id },
        body: {
          ...stepUp,
          expectedUpdatedAt: target.updatedAt,
          ...changes,
        },
      })
    expect((await change(admin, admin, { isOwner: true })).status).toBe(403)
    expect((await change(owner, owner, { isOwner: false })).error?.code).toBe(
      'self_change'
    )
  })

  test('taking a role away works from the next request', async () => {
    const viewer = await addPerson(panel.db, 'viewer', {
      assignments: [everyProject('viewer')],
    })
    const read = () =>
      call(documentRoute.GET, {
        person: viewer,
        params: {
          project: project.slug,
          env: 'staging',
          module: 'remote-config',
          key: 'system',
        },
      })
    expect((await read()).status).toBe(200)
    const answer = await call(operatorRoute.PATCH, {
      method: 'PATCH',
      person: owner,
      params: { id: viewer.id },
      body: {
        ...stepUp,
        expectedUpdatedAt: viewer.updatedAt,
        assignments: [],
      },
    })
    expect(answer.status).toBe(200)
    expect((await read()).status).toBe(404)
  })

  test('a custom role works like a built-in one and stays while in use', async () => {
    const { data: role } = await call(rolesRoute.POST, {
      method: 'POST',
      person: owner,
      body: {
        ...stepUp,
        name: 'Chỉ cấu hình',
        permissions: ['remote-config.write', '*'],
      },
    })
    expect(role.permissions).toEqual([
      'project.read',
      'remote-config.read',
      'remote-config.write',
    ])
    const person = await addPerson(panel.db, 'custom', {
      assignments: [everyProject(`custom:${role.id}`)],
    })
    const answer = await call(documentRoute.PUT, {
      method: 'PUT',
      person,
      params: {
        project: project.slug,
        env: 'staging',
        module: 'remote-config',
        key: 'system',
      },
      body: {
        value: { base: { uploadMaxMb: 5 }, overrides: {} },
        expectedUpdatedAt: null,
      },
    })
    expect(answer.status).toBe(200)
    const remove = () =>
      call(roleRoute.DELETE, {
        method: 'DELETE',
        person: owner,
        params: { id: role.id },
        body: stepUp,
      })
    expect((await remove()).error?.code).toBe('in_use')
    await panel.db.delete('role_assignments', { operator_id: person.id })
    expect((await remove()).status).toBe(200)
  })
})

describe('every route', () => {
  test('asks for a session, and for a permission inside a project', async () => {
    const files = [
      ...new Bun.Glob('src/app/api/admin/**/route.ts').scanSync('.'),
    ]
    expect(files.length).toBeGreaterThan(20)
    const open: string[] = []
    for (const file of files) {
      const route = await import(`../${file}`)
      for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
        const handler = route[method]
        if (!handler) continue
        const info = handler.adminRoute
        expect(info, `${method} ${file}`).toBeDefined()
        if (info.access === 'public') open.push(`${method} ${file}`)
        if (file.includes('[project]') && info.access !== 'owner') {
          expect(info.permission, `${method} ${file}`).toBeDefined()
        }
        if (info.access !== 'public') {
          const answer = await call(handler, { method, body: undefined })
          expect(answer.status, `${method} ${file}`).toBe(401)
        }
      }
    }
    expect(open).toEqual(['POST src/app/api/admin/auth/login/route.ts'])
  })
})
