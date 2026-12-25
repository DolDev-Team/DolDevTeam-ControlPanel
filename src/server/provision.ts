import 'server-only'
import { randomUUID } from 'node:crypto'
import { rowsOf } from '~/modules/makers'
import type { ContentObject } from '~/lib/content-fields'
import { mergeRows } from '~/lib/declarations'
import { can } from '~/lib/permissions'
import type { Access } from '~/lib/permissions'
import type { SupabaseInput } from '~/lib/project-schema'
import { appData, tablesDocument } from '~/modules/app-data/manifest'
import type { DocumentDef } from '~/modules/types'
import {
  appBackend,
  checkAppKey,
  isAppBackendError,
} from './app-backend/client'
import { openAppBackend } from './app-backend/connection'
import { describeTables } from './app-backend/schema'
import type { AdminSession } from './auth/session'
import { checkConnector } from './connector-check'
import type { Database } from './db/types'
import { ApiError, forbiddenError } from './http'
import type { AuditEntry } from './repositories/audit'
import {
  createConnector,
  listConnectors,
  recordConnectorCheck,
  updateConnector,
} from './repositories/connectors'
import type { Connector } from './repositories/connectors'
import { getDocument, publishDraft, saveDraft } from './repositories/documents'
import type { Environment, Project } from './repositories/projects'
import { isRepositoryError } from './repositories/shared'
import { panelProjectRef } from './status'
import {
  isManagementError,
  requireManagementToken,
  secretKeyOf,
} from './supabase-management'
import type { ManagementError } from './supabase-management'

/**
 * Connects a project to the Supabase project of its app in one go: the key, the
 * encrypted connection, a check, and the tables opened read only. Each step is reported;
 * one that fails stops the rest and undoes nothing, so what exists stays usable. The key
 * goes from Supabase or the form into the encrypted column, and nowhere else.
 */

const SUPABASE = 'supabase'
const NAME_MAX = 80
/** What the document itself accepts */
const TABLES_MAX = 100
/** How many names a sentence lists before it only counts the rest */
const NAMES_SHOWN = 5

const LABELS = {
  key: 'Lấy Secret key',
  connector: 'Lưu kết nối',
  check: 'Kiểm tra kết nối',
  tables: 'Đọc danh sách bảng',
  publish: 'Mở Dữ liệu app',
} as const

export type ProvisionStepId = keyof typeof LABELS

export interface ProvisionStep {
  id: ProvisionStepId
  label: string
  ok: boolean
  /** One sentence for the person who asked. Never holds a key */
  message: string
}

export interface ProvisionReport {
  ok: boolean
  steps: ProvisionStep[]
}

/** The new project. `provision` is null when no Supabase project was to be connected */
export interface CreatedProject extends Project {
  provision: ProvisionReport | null
}

/** One Supabase project of the account, as the picker shows it */
export interface SupabaseChoice {
  ref: string
  name: string
  region: string
  isActive: boolean
  /** The one this panel keeps its own data in */
  isPanel: boolean
}

/** What there is to pick from, or why there is nothing. Never the token */
export interface SupabaseAccount {
  state: 'ready' | 'no_token' | 'not_allowed'
  projects: SupabaseChoice[]
}

export interface ProvisionContext {
  db: Database
  admin: AdminSession
  project: Project
  environment: Environment
  audit(entry: Omit<AuditEntry, 'actor' | 'ip'>): Promise<void>
}

/** A refusal whose sentence was written in this file, so it can be shown */
class StepFailure extends Error {}

/**
 * Whether someone may pick from the team's Supabase account. Its token reaches every
 * project there, so a role held for one project alone must not borrow it.
 */
export function mayUseAccount(access: Access): boolean {
  return can(access, 'connectors.manage', { projectId: null })
}

/** Refuses, before anything is made, what this person may not connect */
export function requireConnectAccess(
  access: Access,
  projectId: string | null,
  { source }: Pick<SupabaseInput, 'source'>
): void {
  if (!can(access, 'connectors.manage', { projectId })) throw forbiddenError()
  if (source === 'account' && !mayUseAccount(access)) {
    throw new ApiError(
      403,
      'forbidden_account',
      'Chỉ người quản lý kết nối của mọi project chọn được từ tài khoản Supabase. Hãy dán Project URL và Secret key.'
    )
  }
}

/** The shared sentences point at pasting SQL, which is no way to connect an app */
export function accountMessage({ code, message }: ManagementError): string {
  if (code === 'not_configured') {
    return 'Chưa có access token Supabase. Hãy thêm ở trang Hệ thống, hoặc dán Project URL và Secret key.'
  }
  if (code === 'unavailable') {
    return 'Chưa gọi được Supabase. Hãy thử lại, hoặc dán Project URL và Secret key.'
  }
  return message
}

/** Why a step failed, in words that are safe to show. Anything else stays private */
function reasonOf(error: unknown): string {
  if (isManagementError(error)) return accountMessage(error)
  if (
    error instanceof StepFailure ||
    isAppBackendError(error) ||
    isRepositoryError(error)
  ) {
    return error.message
  }
  // eslint-disable-next-line no-console
  console.error(`Provision failed: ${(error as Error)?.name ?? 'unknown'}`)
  return 'Đã có lỗi xảy ra, hãy thử lại'
}

/** A few names, and how many more there are */
function listed(names: string[]): string {
  const rest = names.length - NAMES_SHOWN
  const shown = names.slice(0, NAMES_SHOWN).join(', ')
  return rest > 0 ? `${shown} và ${rest} mục khác` : shown
}

const SECRET_NAME =
  /(?:^|_)(?:password|passwd|pwd|passcode|secret|token|otp|salt|credential|api_?key|private_?key|access_?key|service_?key)s?(?:_|$)/

/** password_hash, accessToken: a column nobody should open without deciding to */
function looksSecret(name: string): boolean {
  return SECRET_NAME.test(
    name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()
  )
}

export interface PreparedTables {
  rows: ContentObject[]
  /** `table.column` left out because its name reads like a secret */
  hidden: string[]
  /** Tables the declaration cannot hold as they are */
  skipped: string[]
}

/**
 * Described tables, ready to publish with nobody looking first: read only, without
 * columns named like secrets, and one table that cannot be declared does not stop the
 * others.
 */
export function prepareTables(tables: ContentObject[]): PreparedTables {
  const hidden: string[] = []
  const skipped: string[] = []
  const rows = tables.flatMap((table) => {
    const name = String(table.name)
    const columns = rowsOf(table, 'columns').flatMap((column) => {
      if (looksSecret(String(column.name))) {
        hidden.push(`${name}.${String(column.name)}`)
        return []
      }
      const flags = column.flags as string[]
      // A view says its key may be empty, which a declared key may not
      return [
        flags.includes('key')
          ? { ...column, flags: flags.filter((flag) => flag !== 'nullable') }
          : column,
      ]
    })
    const row = { ...table, operations: [], columns }
    const value = tablesDocument.read({ tables: [{ id: 'check', ...row }] })
    if (columns.length > 0 && tablesDocument.schema.safeParse(value).success) {
      return [row]
    }
    skipped.push(name)
    return []
  })
  return { rows, hidden, skipped }
}

/** The origin a connection points at, or null when it holds no usable address */
function originOf(connector: Connector): string | null {
  try {
    return new URL(connector.config.url ?? '').origin
  } catch {
    return null
  }
}

/** The address and the key, from the account or as pasted */
async function readTarget(
  db: Database,
  input: SupabaseInput
): Promise<{ url: string; key: string }> {
  if (input.source !== 'account') {
    return { url: input.url ?? '', key: input.secret ?? '' }
  }
  const ref = input.ref ?? ''
  if (ref === panelProjectRef()) {
    throw new StepFailure(
      'Đây là Supabase của chính trang quản trị này. Hãy chọn project của app.'
    )
  }
  const key = await secretKeyOf(await requireManagementToken(db), ref)
  return { url: `https://${ref}.supabase.co`, key }
}

/**
 * Stores the connection of one environment. One to the same address gets the new key,
 * once that key is known to work. One to another address is left alone: moving an
 * environment to other data is a choice made on the connection itself.
 */
async function storeConnector(
  { db, admin, project, environment, audit }: ProvisionContext,
  target: { url: string; key: string }
): Promise<{ connector: Connector; message: string }> {
  const backend = appBackend(target.url, target.key)
  const rows = (await listConnectors(db, project.id)).filter(
    ({ type }) => type === SUPABASE
  )
  const rival = rows.find(
    (row) =>
      row.environmentId === environment.id &&
      row.secretHint !== null &&
      originOf(row) !== backend.url
  )
  if (rival) {
    throw new StepFailure(
      `${environment.name} đang dùng kết nối ${rival.name} tới một Supabase khác. Hãy sửa hoặc xoá kết nối đó trước.`
    )
  }
  const same =
    rows.find(
      (row) =>
        row.environmentId === environment.id && originOf(row) === backend.url
    ) ??
    rows.find(
      (row) => row.environmentId === null && originOf(row) === backend.url
    )
  const base = {
    projectId: project.id,
    entityType: 'connector',
  }
  if (same) {
    await checkAppKey(backend)
    const connector = await updateConnector(
      db,
      same,
      {
        type: same.type,
        name: same.name,
        environmentId: same.environmentId,
        config: same.config,
        secret: backend.key,
        // When the old key ends says nothing about this one
        expiresAt: null,
      },
      { actor: admin, expectedUpdatedAt: same.updatedAt }
    )
    await audit({
      ...base,
      action: 'connector.update',
      environmentId: connector.environmentId,
      entityId: connector.id,
      entityLabel: connector.name,
      after: { secretReplaced: true },
    })
    return {
      connector,
      message: `Đã thay khoá của kết nối ${connector.name} có sẵn.`,
    }
  }
  const connector = await createConnector(
    db,
    project.id,
    {
      type: SUPABASE,
      name: `Supabase của ${project.name}`.slice(0, NAME_MAX),
      environmentId: environment.id,
      config: { url: backend.url },
      secret: backend.key,
      expiresAt: null,
    },
    admin
  )
  await audit({
    ...base,
    action: 'connector.create',
    environmentId: connector.environmentId,
    entityId: connector.id,
    entityLabel: connector.name,
    after: { type: connector.type, config: connector.config },
  })
  return {
    connector,
    message: `Đã lưu khoá, mã hoá, cho riêng ${environment.name}.`,
  }
}

/** The tables of the database this environment now uses, ready to declare */
async function readTables({
  db,
  admin,
  project,
  environment,
}: ProvisionContext): Promise<{ rows: ContentObject[]; message: string }> {
  if (!project.modules.includes(appData.id)) {
    throw new StepFailure(
      'Module Dữ liệu app đang tắt. Hãy bật ở Cài đặt project > Module rồi nối lại.'
    )
  }
  const mayDeclare = ['write', 'publish'].every((action) =>
    can(admin.access, `${appData.id}.${action}`, {
      projectId: project.id,
      layer: 'base',
    })
  )
  if (!mayDeclare) {
    throw new StepFailure(
      'Vai trò của bạn không xuất bản được Dữ liệu app, nên chưa bảng nào được mở.'
    )
  }
  const { rows, hidden, skipped } = prepareTables(
    await describeTables(await openAppBackend(db, project.id, environment.id))
  )
  if (rows.length === 0) {
    throw new StepFailure(
      'Không thấy bảng nào đọc được. Bảng cần nằm trong schema public và cấp quyền select cho service_role.'
    )
  }
  return {
    rows,
    message: [
      `Đọc được ${rows.length} bảng.`,
      ...(hidden.length > 0
        ? [`Không mở cột giống mật khẩu hoặc token: ${listed(hidden)}.`]
        : []),
      ...(skipped.length > 0
        ? [`Chưa khai báo được: ${listed(skipped)}.`]
        : []),
    ].join(' '),
  }
}

/** Adds tables nobody declared yet, and publishes. What people declared stays theirs */
async function publishTables(
  { db, admin, project, environment, audit }: ProvisionContext,
  rows: ContentObject[]
): Promise<string> {
  const address = {
    projectId: project.id,
    environmentId: environment.id,
    module: appData.id,
    definition: tablesDocument as unknown as DocumentDef,
  }
  const state = await getDocument(db, address)
  if (state.hasChanges) {
    throw new StepFailure(
      'Dữ liệu app đang có bản nháp chưa xuất bản, nên chưa thêm bảng nào. Hãy xuất bản hoặc hoàn tác bản nháp rồi nối lại.'
    )
  }
  const before = tablesDocument.read(state.draft)
  const current = rowsOf(before, 'tables')
  const merged = mergeRows(current, rows, 'name', randomUUID)
  const kept = merged.slice(0, Math.max(TABLES_MAX, current.length))
  const added = kept.length - current.length
  if (added === 0) return 'Mọi bảng đã được khai báo từ trước.'
  const value = tablesDocument.schema.safeParse(
    tablesDocument.read({ tables: kept })
  )
  if (!value.success) {
    throw new StepFailure(
      'Khai báo đang có ở Dữ liệu app không còn hợp lệ, nên chưa thêm bảng nào. Hãy sửa khai báo đó rồi nối lại.'
    )
  }
  const saved = await saveDraft(db, address, value.data, {
    actor: admin,
    expectedUpdatedAt: state.updatedAt,
  })
  const note = 'Đọc từ Supabase khi nối project'
  const published = await publishDraft(db, address, saved, {
    actor: admin,
    expectedUpdatedAt: saved.updatedAt ?? '',
    note,
  })
  await audit({
    action: 'document.publish',
    projectId: project.id,
    environmentId: environment.id,
    module: appData.id,
    entityType: 'document',
    entityId: tablesDocument.key,
    entityLabel: `${tablesDocument.label} · ${environment.name}`,
    before: { number: state.publishedNumber },
    after: {
      number: published.publishedNumber,
      note,
      tables: kept.slice(current.length).map(({ name }) => name),
    },
  })
  const left = merged.length - kept.length
  return `Đã mở ${added} bảng ở chế độ chỉ xem.${
    left > 0 ? ` Còn ${left} bảng chưa thêm vì đã đủ ${TABLES_MAX}.` : ''
  }`
}

/** Runs every step and says how each went. It never throws, and never undoes one */
export async function provisionSupabase(
  context: ProvisionContext,
  input: SupabaseInput
): Promise<ProvisionReport> {
  const { db, project, environment, audit } = context
  const steps: ProvisionStep[] = []
  /** One step: its value, or null once its failure is in the report */
  const run = async <T>(
    id: ProvisionStepId,
    work: () => Promise<{ value: T; message: string }>
  ): Promise<T | null> => {
    try {
      const { value, message } = await work()
      steps.push({ id, label: LABELS[id], ok: true, message })
      return value
    } catch (error) {
      steps.push({ id, label: LABELS[id], ok: false, message: reasonOf(error) })
      return null
    }
  }

  const connect = async (): Promise<Connector | null> => {
    const target =
      input.source === 'account'
        ? await run('key', async () => ({
            value: await readTarget(db, input),
            message: 'Đã lấy khoá từ tài khoản Supabase.',
          }))
        : await readTarget(db, input)
    if (!target) return null
    const connector = await run('connector', async () => {
      const stored = await storeConnector(context, target)
      return { value: stored.connector, message: stored.message }
    })
    if (!connector) return null
    return run('check', async () => {
      const { ok, message } = await checkConnector(db, connector)
      const checked = await recordConnectorCheck(db, connector.id, ok)
      if (!ok) throw new StepFailure(message)
      return { value: checked, message }
    })
  }

  if ((await connect()) && input.readTables) {
    const rows = await run('tables', async () => {
      const read = await readTables(context)
      return { value: read.rows, message: read.message }
    })
    if (rows) {
      await run('publish', async () => ({
        value: true,
        message: await publishTables(context, rows),
      }))
    }
  }

  const ok = steps.every((step) => step.ok)
  await audit({
    action: 'project.provision',
    projectId: project.id,
    environmentId: environment.id,
    entityType: 'project',
    entityId: project.id,
    entityLabel: project.name,
    after: {
      source: input.source,
      ref: input.ref,
      ok,
      steps: steps.map((step) => ({ id: step.id, ok: step.ok })),
    },
  })
  return { ok, steps }
}
