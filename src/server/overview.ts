import 'server-only'
import { documentHref } from '~/components/admin/projects/overview/links'
import { settingsHref } from '~/components/admin/shell/nav'
import { expiryState } from '~/lib/connectors'
import { isPlainObject } from '~/lib/objects'
import { can } from '~/lib/permissions'
import type { Access } from '~/lib/permissions'
import type { Platform } from '~/lib/platforms'
import { MODULES, findDocument } from '~/modules/registry'
import type { ModuleManifest } from '~/modules/types'
import { pickAppConnector } from './app-backend/connection'
import type { AdminSession } from './auth/session'
import type { Database } from './db/types'
import { readableModules, visibleProjects } from './panel-data'
import { listAudit } from './repositories/audit'
import type { AuditRecord } from './repositories/audit'
import { listConnectors } from './repositories/connectors'
import type { Connector } from './repositories/connectors'
import { listDocuments } from './repositories/documents'
import type { DocumentSummary } from './repositories/documents'
import {
  listEnvironments,
  listPlatforms,
  listProjects,
} from './repositories/projects'
import type {
  Environment,
  Project,
  ProjectPlatform,
} from './repositories/projects'

/**
 * Where every project stands, read from the panel's own database alone: an app or a
 * website that does not answer never slows the first page down. Published values are
 * read by the shape the apps read, not through the manifests, so a value an older or
 * newer version of the code wrote still counts.
 */

const APP_CONTROL = 'app-control'
const FEATURE_FLAGS = 'feature-flags'
const ANNOUNCEMENTS = 'announcements'

/** The modules whose published values say what apps do right now */
const LIVE_MODULES = [APP_CONTROL, FEATURE_FLAGS, ANNOUNCEMENTS]

/** Modules that work inside the app's own Supabase project */
const NEEDS_SUPABASE = ['app-users', 'app-data', 'custom-config']

type Viewer = Pick<AdminSession, 'access'>

/** Which platforms of a project something reaches */
interface Reach {
  platforms: Platform[]
  /** All of them, so there is no need to name any */
  isEverywhere: boolean
}

export type WindowState = 'scheduled' | 'running' | 'over'

export interface MaintenanceWindow extends Reach {
  state: WindowState
  startsAt: string | null
  endsAt: string | null
}

export interface VersionRule extends Reach {
  /** Below it the app has to update */
  minVersion: string | null
  /** Below it the app suggests an update */
  latestVersion: string | null
}

export interface DocumentRef {
  module: string
  key: string
  label: string
  href: string
}

export interface EnvironmentOverview {
  environment: Environment
  /** Every window that is switched on, also one that is over */
  maintenance: MaintenanceWindow[]
  versions: VersionRule[]
  /** null where nothing is published, or this person may not look */
  flags: { on: number; total: number } | null
  announcements: { live: number; scheduled: number } | null
  drafts: DocumentRef[]
  lastPublish: (DocumentRef & { at: string; by: string | null }) | null
}

export interface ConnectorAlert {
  id: string
  name: string
  problem: 'failed' | 'expired' | 'expiring'
}

export type SetupStepId = 'environments' | 'modules' | 'supabase' | 'publish'

export interface SetupStep {
  id: SetupStepId
  isDone: boolean
  /** Names of what is still missing, such as the environments with no connection */
  missing: string[]
  href: string
  /** Whether this person's role is enough to do it */
  canDo: boolean
}

export interface ProjectAlerts {
  isInMaintenance: boolean
  drafts: number
  /** Connections that failed their check or have run out */
  brokenConnectors: number
  expiringConnectors: number
  isSetupIncomplete: boolean
}

export interface ProjectOverview {
  project: Project
  platforms: ProjectPlatform[]
  /** What this person may open */
  modules: ModuleManifest[]
  environments: EnvironmentOverview[]
  documents: DocumentSummary[]
  connectors: Connector[]
  connectorAlerts: ConnectorAlert[]
  setup: SetupStep[]
  alerts: ProjectAlerts
}

const NO_ALERTS: ProjectAlerts = {
  isInMaintenance: false,
  drafts: 0,
  brokenConnectors: 0,
  expiringConnectors: 0,
  isSetupIncomplete: false,
}

/** A published value of one environment, exactly as it is stored */
interface LiveValue {
  environmentId: string
  module: string
  key: string
  value: unknown
}

/** Text that holds something, or null */
function textOf(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** A moment as milliseconds. One that cannot be read counts as not set */
function instantOf(value: unknown): number | null {
  const text = textOf(value)
  const instant = text === null ? NaN : Date.parse(text)
  return Number.isNaN(instant) ? null : instant
}

function isoOf(instant: number | null): string | null {
  return instant === null ? null : new Date(instant).toISOString()
}

/** Where a schedule stands. No start means already, no end means until switched off */
function windowState(
  startsAt: number | null,
  endsAt: number | null,
  now: number
): WindowState {
  if (endsAt !== null && endsAt <= now) return 'over'
  return startsAt !== null && startsAt > now ? 'scheduled' : 'running'
}

/** What one platform ends up with. null asks for the common value alone */
function resolveValue(
  value: unknown,
  platform: Platform | null
): Record<string, unknown> {
  if (!isPlainObject(value)) return {}
  const base = isPlainObject(value.base) ? value.base : {}
  const overrides = isPlainObject(value.overrides) ? value.overrides : {}
  const own = platform === null ? null : overrides[platform]
  const filled = Object.entries(isPlainObject(own) ? own : {}).filter(
    ([, field]) => field !== null && field !== undefined
  )
  return { ...base, ...Object.fromEntries(filled) }
}

/** Reads a layered value for each platform and joins the platforms that agree */
function groupPlatforms<T extends object>(
  value: unknown,
  platforms: Platform[],
  read: (values: Record<string, unknown>) => T | null
): (T & Reach)[] {
  const groups = new Map<string, T & Reach>()
  for (const platform of platforms.length > 0 ? platforms : [null]) {
    const found = read(resolveValue(value, platform))
    if (!found) continue
    const id = JSON.stringify(found)
    const group = groups.get(id) ?? {
      ...found,
      platforms: [],
      isEverywhere: false,
    }
    if (platform) group.platforms.push(platform)
    groups.set(id, group)
  }
  return [...groups.values()].map((group) => ({
    ...group,
    isEverywhere: group.platforms.length === platforms.length,
  }))
}

/** The maintenance windows of `app-control/maintenance`, per group of platforms */
export function readMaintenance(
  value: unknown,
  platforms: Platform[],
  now: number
): MaintenanceWindow[] {
  return groupPlatforms(value, platforms, (values) => {
    if (values.enabled !== true) return null
    const startsAt = instantOf(values.startsAt)
    const endsAt = instantOf(values.endsAt)
    return {
      state: windowState(startsAt, endsAt, now),
      startsAt: isoOf(startsAt),
      endsAt: isoOf(endsAt),
    }
  })
}

/** The versions `app-control/update` asks for, per group of platforms */
export function readVersions(
  value: unknown,
  platforms: Platform[]
): VersionRule[] {
  return groupPlatforms(value, platforms, (values) => {
    const minVersion = textOf(values.minVersion)
    const latestVersion = textOf(values.latestVersion)
    return minVersion || latestVersion ? { minVersion, latestVersion } : null
  })
}

/** The rows of a published list, without anything that is not a row */
function itemsOf(value: unknown): Record<string, unknown>[] {
  return isPlainObject(value) && Array.isArray(value.items)
    ? value.items.filter(isPlainObject)
    : []
}

/** How many flags of `feature-flags/flags` are on */
export function readFlags(value: unknown): { on: number; total: number } {
  const items = itemsOf(value)
  return {
    on: items.filter(({ enabled }) => enabled === true).length,
    total: items.length,
  }
}

/** How many messages of `announcements/messages` people see now, or will later */
export function readAnnouncements(
  value: unknown,
  now: number
): { live: number; scheduled: number } {
  const states = itemsOf(value)
    .filter(({ enabled }) => enabled === true)
    .map(({ startsAt, endsAt }) =>
      windowState(instantOf(startsAt), instantOf(endsAt), now)
    )
  return {
    live: states.filter((state) => state === 'running').length,
    scheduled: states.filter((state) => state === 'scheduled').length,
  }
}

/** The published values that say what apps do now, of one project or of all */
async function listLiveValues(
  db: Database,
  projectId?: string
): Promise<LiveValue[]> {
  const pages = await Promise.all(
    LIVE_MODULES.map((module) =>
      db.select('documents', {
        columns: [
          'environment_id',
          'key',
          'published_value',
          'published_number',
        ],
        where: projectId ? { module, project_id: projectId } : { module },
      })
    )
  )
  return pages.flatMap((rows, index) =>
    rows
      .filter(({ published_number: number }) => Number(number) > 0)
      .map((row) => ({
        environmentId: String(row.environment_id),
        module: LIVE_MODULES[index],
        key: String(row.key),
        value: row.published_value,
      }))
  )
}

interface OverviewSource {
  project: Project
  platforms: ProjectPlatform[]
  environments: Environment[]
  documents: DocumentSummary[]
  live: LiveValue[]
  connectors: Connector[]
}

/** One environment, as far as this person may look into it */
function environmentOverview(
  environment: Environment,
  { project, platforms: rows, documents, live }: OverviewSource,
  { access }: Viewer,
  modules: ModuleManifest[],
  now: number
): EnvironmentOverview {
  const platforms = rows.map(({ platform }) => platform)
  // A module that was switched off still reaches apps with what it published, so
  // only the role decides here
  const valueOf = (module: string, key: string): unknown =>
    can(access, `${module}.read`, { projectId: project.id })
      ? live.find(
          (row) =>
            row.environmentId === environment.id &&
            row.module === module &&
            row.key === key
        )?.value
      : undefined
  const refOf = ({ module, key }: DocumentSummary): DocumentRef => ({
    module,
    key,
    label: findDocument(module, key)?.label ?? key,
    href: documentHref(project.slug, module, key, environment.key),
  })
  const own = documents.filter(
    ({ environmentId, module }) =>
      environmentId === environment.id &&
      modules.some(({ id }) => id === module)
  )
  const [latest] = own
    .filter(({ publishedAt }) => publishedAt !== null)
    .sort((a, b) => Date.parse(b.publishedAt!) - Date.parse(a.publishedAt!))
  const flags = valueOf(FEATURE_FLAGS, 'flags')
  const messages = valueOf(ANNOUNCEMENTS, 'messages')
  return {
    environment,
    maintenance: readMaintenance(
      valueOf(APP_CONTROL, 'maintenance'),
      platforms,
      now
    ),
    versions: readVersions(valueOf(APP_CONTROL, 'update'), platforms),
    flags: flags === undefined ? null : readFlags(flags),
    announcements:
      messages === undefined ? null : readAnnouncements(messages, now),
    drafts: own.filter(({ hasChanges }) => hasChanges).map(refOf),
    lastPublish: latest
      ? {
          ...refOf(latest),
          at: latest.publishedAt!,
          by: latest.publishedBy,
        }
      : null,
  }
}

/** What is wrong with one connection, worst first, or null */
function connectorProblem(
  { checkOk, expiresAt }: Connector,
  now: number
): ConnectorAlert['problem'] | null {
  const { state } = expiryState(expiresAt, now)
  if (state === 'expired') return 'expired'
  if (checkOk === false) return 'failed'
  return state === 'soon' ? 'expiring' : null
}

/** Connections that need somebody */
function connectorAlerts(
  connectors: Connector[],
  now: number
): ConnectorAlert[] {
  return connectors.flatMap((connector) => {
    const problem = connectorProblem(connector, now)
    return problem ? [{ id: connector.id, name: connector.name, problem }] : []
  })
}

/** The names of the usual environments a project lacks */
function missingEnvironments(environments: Environment[]): string[] {
  const production = environments.find(
    ({ key, isProtected }) => key === 'production' || isProtected
  )
  const staging = environments.find((row) => row !== production)
  return [
    ...(staging ? [] : ['Staging']),
    ...(production ? [] : ['Production']),
  ]
}

/**
 * What a project needs before an app can live from it. Steps that make no sense for its
 * modules are left out, and each one leads to the place where it is done.
 */
function setupSteps(
  { project, environments, documents, connectors }: OverviewSource,
  access: Access,
  drafts: DocumentRef[]
): SetupStep[] {
  const projectId = project.id
  const canManage = can(access, 'project.manage', { projectId })
  const enabled = MODULES.filter(({ id }) => project.modules.includes(id))
  const unnamed = missingEnvironments(environments)
  const steps: SetupStep[] = [
    {
      id: 'environments',
      isDone: unnamed.length === 0,
      missing: unnamed,
      href: settingsHref(project.slug, 'environments'),
      canDo: canManage,
    },
    {
      id: 'modules',
      isDone: enabled.length > 0,
      missing: [],
      href: settingsHref(project.slug, 'modules'),
      canDo: canManage,
    },
  ]
  if (enabled.some(({ id }) => NEEDS_SUPABASE.includes(id))) {
    const unconnected = environments.filter(
      ({ id }) => !pickAppConnector(connectors, id)
    )
    steps.push({
      id: 'supabase',
      isDone: unconnected.length === 0,
      missing: unconnected.map(({ name }) => name),
      href: settingsHref(project.slug, 'connectors'),
      canDo: can(access, 'connectors.manage', { projectId }),
    })
  }
  const withDocuments = enabled.filter(({ documents }) => documents.length > 0)
  if (withDocuments.length > 0) {
    const target = withDocuments.find(({ id }) =>
      can(access, `${id}.publish`, { projectId })
    )
    steps.push({
      id: 'publish',
      isDone: documents.some(
        ({ module, publishedNumber }) =>
          publishedNumber > 0 && project.modules.includes(module)
      ),
      missing: [],
      href:
        drafts[0]?.href ??
        (target
          ? documentHref(
              project.slug,
              target.id,
              target.documents[0].key,
              environments[0]?.key
            )
          : settingsHref(project.slug, 'modules')),
      canDo: target !== undefined,
    })
  }
  return steps
}

/** One project as this person may see it. An archived one raises no alarm */
export function buildOverview(
  source: OverviewSource,
  viewer: Viewer,
  now: number = Date.now()
): ProjectOverview {
  const { project, platforms, documents, connectors } = source
  const modules = readableModules(viewer, project)
  const environments = source.environments.map((environment) =>
    environmentOverview(environment, source, viewer, modules, now)
  )
  const drafts = environments.flatMap((row) => row.drafts)
  const setup = project.isArchived
    ? []
    : setupSteps(source, viewer.access, drafts)
  const problems = project.isArchived ? [] : connectorAlerts(connectors, now)
  return {
    project,
    platforms,
    modules,
    environments,
    documents,
    connectors,
    connectorAlerts: problems,
    setup,
    alerts: project.isArchived
      ? NO_ALERTS
      : {
          isInMaintenance: environments.some(({ maintenance }) =>
            maintenance.some(({ state }) => state === 'running')
          ),
          drafts: drafts.length,
          brokenConnectors: problems.filter(
            ({ problem }) => problem !== 'expiring'
          ).length,
          expiringConnectors: problems.filter(
            ({ problem }) => problem === 'expiring'
          ).length,
          isSetupIncomplete: setup.some(({ isDone }) => !isDone),
        },
  }
}

/** Every project this person may see, in the order of the list */
export async function loadPanelOverview(
  db: Database,
  viewer: Viewer,
  now?: number
): Promise<ProjectOverview[]> {
  const [all, platforms, environments, documents, live, connectors] =
    await Promise.all([
      listProjects(db),
      listPlatforms(db),
      listEnvironments(db),
      listDocuments(db, findDocument),
      listLiveValues(db),
      listConnectors(db),
    ])
  return visibleProjects(viewer, all).map((project) => {
    const ofProject = ({ projectId }: { projectId: string }) =>
      projectId === project.id
    return buildOverview(
      {
        project,
        platforms: platforms.filter(ofProject),
        environments: environments.filter(ofProject),
        documents: documents.filter(ofProject),
        live,
        connectors: connectors.filter(ofProject),
      },
      viewer,
      now
    )
  })
}

/** One project, for its own page, which has read the project itself already */
export async function loadProjectOverview(
  db: Database,
  viewer: Viewer,
  own: Pick<OverviewSource, 'project' | 'platforms' | 'environments'>,
  now?: number
): Promise<ProjectOverview> {
  const { id } = own.project
  const [documents, live, connectors] = await Promise.all([
    listDocuments(db, findDocument, id),
    listLiveValues(db, id),
    listConnectors(db, id),
  ])
  return buildOverview({ ...own, documents, live, connectors }, viewer, now)
}

/**
 * The latest entries of the log this person may read: everything for an owner, and for
 * anyone else only the projects where their role holds audit.read.
 */
export async function listRecentActivity(
  db: Database,
  { access }: Viewer,
  projects: Pick<Project, 'id'>[],
  limit = 8
): Promise<AuditRecord[]> {
  if (access.isOwner) {
    return (await listAudit(db, {}, { pageSize: limit })).rows
  }
  const pages = await Promise.all(
    projects
      .filter(({ id }) => can(access, 'audit.read', { projectId: id }))
      .map(({ id }) => listAudit(db, { projectId: id }, { pageSize: limit }))
  )
  return pages
    .flatMap(({ rows }) => rows)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, limit)
}
