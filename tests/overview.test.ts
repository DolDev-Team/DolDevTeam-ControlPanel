import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test'
import { randomUUID } from 'node:crypto'
import type { AuditAction } from '~/lib/audit-actions'
import type { Access } from '~/lib/permissions'
import {
  listRecentActivity,
  loadPanelOverview,
  loadProjectOverview,
  readAnnouncements,
  readFlags,
  readMaintenance,
  readVersions,
} from '~/server/overview'
import { writeAudit } from '~/server/repositories/audit'
import { createConnector } from '~/server/repositories/connectors'
import {
  listEnvironments,
  listPlatforms,
  updateProject,
} from '~/server/repositories/projects'
import type { Project } from '~/server/repositories/projects'
import { loadAccess } from '~/server/repositories/roles'
import { addPerson, addProject, startPanel } from './helpers/panel'
import type { Panel, Person } from './helpers/panel'

const NOW = Date.parse('2026-12-25T10:00:00Z')
const PAST = '2026-12-25T09:00:00.000Z'
const LONG_PAST = '2026-12-24T09:00:00.000Z'
const FUTURE = '2026-12-25T11:00:00.000Z'

describe('maintenance', () => {
  const read = (base: object, overrides: object = {}) =>
    readMaintenance({ base, overrides }, ['ios', 'windows'], NOW)

  test('is scheduled, running or over by its dates alone', () => {
    const stateOf = (dates: object) =>
      read({ enabled: true, ...dates })[0].state
    expect(stateOf({ startsAt: FUTURE })).toBe('scheduled')
    expect(stateOf({ startsAt: PAST, endsAt: FUTURE })).toBe('running')
    expect(stateOf({ startsAt: LONG_PAST, endsAt: PAST })).toBe('over')
    expect(stateOf({ endsAt: new Date(NOW).toISOString() })).toBe('over')
    expect(stateOf({})).toBe('running')
    // A date nobody can read must not hide that the switch is on
    expect(stateOf({ startsAt: 'mai', endsAt: 5 })).toBe('running')
  })

  test('covers one platform when only that one is switched on, or off', () => {
    expect(read({}, { ios: { enabled: true, endsAt: FUTURE } })).toEqual([
      {
        state: 'running',
        platforms: ['ios'],
        isEverywhere: false,
        startsAt: null,
        endsAt: FUTURE,
      },
    ])
    const [window] = read({ enabled: true }, { ios: { enabled: false } })
    expect(window.platforms).toEqual(['windows'])
    // An empty box follows the common value
    expect(read({ enabled: true }, { ios: { enabled: null } })).toHaveLength(1)
    expect(read({ enabled: true })[0].isEverywhere).toBe(true)
  })

  test('says nothing for a switch that is off or a value of another shape', () => {
    expect(read({ enabled: false, startsAt: PAST })).toEqual([])
    for (const value of [
      undefined,
      null,
      'x',
      [],
      { base: 1, overrides: [] },
    ]) {
      expect(readMaintenance(value, ['ios'], NOW)).toEqual([])
    }
  })
})

test('versions, flags and messages are read by the published shape', () => {
  expect(
    readVersions(
      {
        base: { minVersion: '1.0.0', latestVersion: '2.0.0' },
        overrides: { windows: { minVersion: '1.5.0' } },
      },
      ['ios', 'windows']
    )
  ).toEqual([
    {
      platforms: ['ios'],
      isEverywhere: false,
      minVersion: '1.0.0',
      latestVersion: '2.0.0',
    },
    {
      platforms: ['windows'],
      isEverywhere: false,
      minVersion: '1.5.0',
      latestVersion: '2.0.0',
    },
  ])
  const items = [
    { enabled: true },
    { enabled: true, startsAt: FUTURE },
    { enabled: true, endsAt: PAST },
    { enabled: false },
    'broken',
  ]
  expect(readFlags({ items })).toEqual({ on: 3, total: 4 })
  expect(readAnnouncements({ items }, NOW)).toEqual({ live: 1, scheduled: 1 })
  expect(readFlags(null)).toEqual({ on: 0, total: 0 })
  expect(readAnnouncements({ items: {} }, NOW)).toEqual({
    live: 0,
    scheduled: 0,
  })
})

describe('against the database', () => {
  let panel: Panel
  let owner: Person
  let project: Project

  const OWNER: Access = { isOwner: true, grants: [] }

  beforeAll(async () => {
    panel = await startPanel()
  })
  afterAll(() => panel.stop())
  beforeEach(async () => {
    await panel.reset()
    owner = await addPerson(panel.db, 'chu', { isOwner: true })
    project = await addProject(panel.db, owner, 'dol-share', [
      'remote-config',
      'app-control',
    ])
  })

  /** A stored document as publishing would leave it, whatever its manifest says */
  async function store(
    target: Project,
    environmentKey: string,
    [module, key]: [string, string],
    draft: unknown,
    published: unknown = null
  ): Promise<void> {
    const environments = await listEnvironments(panel.db, target.id)
    const isPublished = published !== null
    await panel.db.insert('documents', [
      {
        id: randomUUID(),
        project_id: target.id,
        environment_id: environments.find((row) => row.key === environmentKey)!
          .id,
        module,
        key,
        draft,
        published_value: published,
        published_number: isPublished ? 1 : 0,
        published_at: isPublished ? PAST : null,
        published_by: isPublished ? 'Hậu' : null,
        created_at: PAST,
        updated_at: PAST,
        updated_by: 'Hậu',
      },
    ])
  }

  const config = (requestTimeoutMs: number) => ({
    base: { requestTimeoutMs },
    overrides: {},
  })
  const MAINTENANCE = { base: { enabled: true }, overrides: {} }
  const load = async (access: Access = OWNER) =>
    loadPanelOverview(panel.db, { access }, NOW)

  test('counts a draft that differs, and not one that is live already', async () => {
    const system: [string, string] = ['remote-config', 'system']
    await store(project, 'staging', system, config(9000), config(5000))
    await store(project, 'production', system, config(5000), config(5000))
    const [{ alerts, environments }] = await load()
    expect(alerts.drafts).toBe(1)
    const [staging, production] = environments
    expect(staging.drafts).toHaveLength(1)
    expect(staging.drafts[0].href).toBe(
      '/admin/p/dol-share/remote-config?env=staging'
    )
    expect(production.drafts).toEqual([])
    expect(production.lastPublish).toMatchObject({ at: PAST, by: 'Hậu' })
  })

  test('someone with one project sees that one, its log and nothing else', async () => {
    const other = await addProject(panel.db, owner, 'khac')
    await store(
      other,
      'production',
      ['app-control', 'maintenance'],
      MAINTENANCE
    )
    const log = (action: AuditAction, projectId: string | null) =>
      writeAudit(panel.db, { action, projectId, actor: owner })
    await log('project.update', project.id)
    await log('project.update', other.id)
    await log('auth.login', null)
    const viewer = await addPerson(panel.db, 'xem', {
      assignments: [
        { role: 'viewer', projectId: project.id, platforms: 'all' },
      ],
    })
    const { access } = await loadAccess(panel.db, viewer)
    const seen = await load(access)
    expect(seen.map((row) => row.project.slug)).toEqual(['dol-share'])

    // The caller may hand over every project: the log still asks the role
    const rows = await listRecentActivity(panel.db, { access }, [
      project,
      other,
    ])
    expect(rows.map(({ projectId }) => projectId)).toEqual([project.id])
    expect(
      await listRecentActivity(panel.db, { access: OWNER }, [], 2)
    ).toHaveLength(2)
  })

  test('maintenance still counts after its module is switched off', async () => {
    await store(
      project,
      'production',
      ['app-control', 'maintenance'],
      MAINTENANCE,
      MAINTENANCE
    )
    const before = await load()
    expect(before[0].alerts.isInMaintenance).toBe(true)
    await updateProject(
      panel.db,
      project.id,
      { modules: ['remote-config'] },
      { actor: owner, expectedUpdatedAt: project.updatedAt }
    )
    expect((await load())[0].alerts.isInMaintenance).toBe(true)
    // Someone whose role cannot open the module is told nothing about it
    const narrow: Access = {
      isOwner: false,
      grants: [
        {
          projectId: project.id,
          platforms: 'all',
          permissions: ['project.read', 'remote-config.read'],
        },
      ],
    }
    expect((await load(narrow))[0].alerts.isInMaintenance).toBe(false)
  })

  test('an archived project raises no alarm', async () => {
    await store(
      project,
      'production',
      ['app-control', 'maintenance'],
      MAINTENANCE,
      MAINTENANCE
    )
    const system: [string, string] = ['remote-config', 'system']
    await store(project, 'staging', system, config(9000))
    await store(project, 'production', system, config(5000), config(5000))
    await createConnector(
      panel.db,
      project.id,
      {
        type: 'credential',
        name: 'Khoá cũ',
        environmentId: null,
        config: {},
        expiresAt: PAST,
      },
      owner
    )
    const [live] = await load()
    expect(live.alerts).toEqual({
      isInMaintenance: true,
      drafts: 1,
      brokenConnectors: 1,
      expiringConnectors: 0,
      isSetupIncomplete: false,
    })
    await updateProject(
      panel.db,
      project.id,
      { isArchived: true },
      { actor: owner, expectedUpdatedAt: project.updatedAt }
    )
    const [archived] = await load()
    expect(archived.alerts).toEqual({
      isInMaintenance: false,
      drafts: 0,
      brokenConnectors: 0,
      expiringConnectors: 0,
      isSetupIncomplete: false,
    })
    expect(archived.setup).toEqual([])
  })

  test('the checklist asks for a connection only where a module needs one', async () => {
    const own = async (target: Project) => ({
      project: target,
      platforms: await listPlatforms(panel.db, target.id),
      environments: await listEnvironments(panel.db, target.id),
    })
    const plain = await loadProjectOverview(
      panel.db,
      { access: OWNER },
      await own(project),
      NOW
    )
    expect(plain.setup.map(({ id, isDone }) => [id, isDone])).toEqual([
      ['environments', true],
      ['modules', true],
      ['publish', false],
    ])
    const app = await addProject(panel.db, owner, 'co-nguoi-dung', [
      'app-users',
    ])
    const environments = await listEnvironments(panel.db, app.id)
    await createConnector(
      panel.db,
      app.id,
      {
        type: 'supabase',
        name: 'Supabase',
        environmentId: environments[0].id,
        config: { url: 'https://abcd1234.supabase.co' },
        secret: 'sb_secret_test_value_0001',
        expiresAt: null,
      },
      owner
    )
    const overview = await loadProjectOverview(
      panel.db,
      { access: OWNER },
      await own(app),
      NOW
    )
    expect(overview.setup.at(-1)).toMatchObject({
      id: 'supabase',
      isDone: false,
      missing: ['Production'],
      href: '/admin/p/co-nguoi-dung/settings?tab=connectors',
      canDo: true,
    })
  })
})
