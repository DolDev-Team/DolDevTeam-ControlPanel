import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AuditList } from '~/components/admin/activity/audit-list'
import { AppProblem } from '~/components/admin/app-backend/app-problem'
import { AppValueText } from '~/components/admin/app-data/app-value'
import { AppleGuide } from '~/components/admin/app-users/apple-guide'
import { AppleSecret } from '~/components/admin/app-users/apple-secret'
import { UserHeader } from '~/components/admin/app-users/user-header'
import { UsersList } from '~/components/admin/app-users/users-list'
import type { UserExtra } from '~/components/admin/app-users/users-list'
import { CopyBlock } from '~/components/admin/setup/copy-block'
import {
  environmentApi,
  moduleHref,
  settingsHref,
} from '~/components/admin/shell/nav'
import { Card } from '~/components/admin/ui/card'
import { DataTable } from '~/components/admin/ui/data-table'
import { FormSection } from '~/components/admin/ui/field'
import { PageHeader } from '~/components/admin/ui/page-header'
import { Pager } from '~/components/admin/ui/pager'
import { RelativeTime } from '~/components/admin/ui/relative-time'
import { SEARCH_MAX } from '~/components/admin/ui/search-form'
import { appleSetup } from '~/lib/apple'
import { isPerUser, listColumns, userColumn } from '~/lib/app-tables'
import type { AppRow, AppTable } from '~/lib/app-tables'
import { APP_USERS_SQL, isUuid, providerLabel } from '~/lib/app-users'
import type { AppUser } from '~/lib/app-users'
import { APPLE_SIGN_IN } from '~/lib/connectors'
import { countPages, readPage } from '~/lib/paging'
import { can } from '~/lib/permissions'
import {
  attempt,
  openAppBackend,
  pickAppConnector,
  pickConnector,
} from '~/server/app-backend/connection'
import type { OpenAppBackend } from '~/server/app-backend/connection'
import { declaredTables } from '~/server/app-backend/declared'
import {
  ROWS_PER_PAGE,
  listUserRows,
  readRowsOfUsers,
} from '~/server/app-backend/rows'
import { APP_USER_ENTITY } from '~/server/app-backend/user-log'
import {
  USERS_PER_PAGE,
  getAppUser,
  listAppUsers,
} from '~/server/app-backend/users'
import { listAudit } from '~/server/repositories/audit'
import { listConnectors } from '~/server/repositories/connectors'
import { appData } from '../app-data/manifest'
import { ModuleNav, modulePageHref } from '../documents-page'
import type { ModuleLink } from '../documents-page'
import type { ModulePageProps } from '../pages'

const APPLE = 'apple'
const USERS_LINK: ModuleLink = { segment: '', label: 'Người dùng' }
const APPLE_LINK: ModuleLink = { segment: APPLE, label: 'Sign in with Apple' }
/** Enough to see what was done lately; the rest is in Nhật ký */
const HISTORY = 10

/** Apple sign-in concerns apps on Apple's platforms, and whoever already records it */
async function usesApple({
  db,
  project,
  platforms,
}: ModulePageProps): Promise<boolean> {
  if (
    platforms.some(({ platform }) => platform === 'ios' || platform === 'macos')
  )
    return true
  const connectors = await listConnectors(db, project.id)
  return connectors.some(({ type }) => type === APPLE_SIGN_IN)
}

function mayEdit({ admin, project, module }: ModulePageProps): boolean {
  return can(admin.access, `${module.id}.support`, {
    projectId: project.id,
    layer: 'base',
  })
}

const actionsOf = (page: ModulePageProps) => ({
  api: `${environmentApi(page.project.slug, page.environment.key)}/app-users`,
  actorEmail: page.admin.email,
  listHref: modulePageHref(page),
})

/** The declared tables this person may read, none when Dữ liệu app is not for them */
async function readableTables({
  admin,
  db,
  project,
  environment,
}: ModulePageProps): Promise<AppTable[]> {
  const mayRead =
    project.modules.includes(appData.id) &&
    can(admin.access, `${appData.id}.read`, { projectId: project.id })
  if (!mayRead) return []
  return declaredTables(
    db,
    { projectId: project.id, environmentId: environment.id },
    admin
  )
}

/** The columns a project wants to see next to its users, such as their plan */
async function loadExtras(
  backend: OpenAppBackend,
  tables: AppTable[],
  users: AppUser[]
): Promise<UserExtra[]> {
  const wanted = tables.filter(
    (table) => isPerUser(table) && table.columns.some(({ inUsers }) => inUsers)
  )
  const loaded = await Promise.all(
    wanted.map(async (table) => {
      // A table that does not answer is no reason to hide everyone's accounts
      const { value } = await attempt(
        readRowsOfUsers(
          backend,
          table,
          users.map(({ id }) => id)
        )
      )
      if (!value) return []
      return table.columns
        .filter(({ inUsers }) => inUsers)
        .map((column) => ({
          key: `${table.id}.${column.name}`,
          column,
          values: Object.fromEntries(
            [...value].map(([id, row]) => [id, row[column.name]])
          ),
        }))
    })
  )
  return loaded.flat()
}

async function UsersPage(page: ModulePageProps) {
  const { project, environment, module, query, db } = page
  const search = (query.q ?? '').trim().slice(0, SEARCH_MAX)
  const number = readPage(query.page)
  const { value, problem } = await attempt(
    (async () => {
      const backend = await openAppBackend(db, project.id, environment.id)
      const found = await listAppUsers(backend, { page: number, search })
      const extras = await loadExtras(
        backend,
        await readableTables(page),
        found.users
      )
      return { ...found, extras, host: new URL(backend.url).host }
    })()
  )
  if (problem) {
    return (
      <>
        <PageHeader title={module.name} description={module.description} />
        <AppProblem
          {...problem}
          connectorsHref={settingsHref(project.slug, 'connectors')}
        />
      </>
    )
  }
  const { users, total, searchedNames, extras, host } = value
  const keep: Record<string, string> = { env: environment.key }
  const canEdit = mayEdit(page)
  return (
    <>
      <UsersList
        title={module.name}
        description={`Tài khoản đăng nhập của ${project.name}, đọc thẳng từ Supabase của app (${host}).`}
        actions={actionsOf(page)}
        canEdit={canEdit}
        users={users}
        isPastEnd={users.length === 0 && total > 0}
        extras={extras}
        userHref={modulePageHref(page, ':id')}
        summary={[
          `${total.toLocaleString('vi-VN')} người${
            search ? ` khớp với “${search}”` : ', mới nhất trước'
          }.`,
          ...(searchedNames
            ? []
            : ['App chưa có hàm tìm theo tên nên chỉ tìm trong email.']),
        ].join(' ')}
        search={{
          action: moduleHref(project.slug, module.id),
          keep,
          value: search,
          label: 'Tìm người dùng',
          placeholder: 'Email, tên hoặc ID',
        }}
      />
      <Pager
        page={number}
        pages={countPages(total, USERS_PER_PAGE)}
        href={(next) =>
          modulePageHref(page, '', {
            ...(search ? { q: search } : {}),
            ...(next > 1 ? { page: String(next) } : {}),
          })
        }
      />
      {canEdit && (
        <details className='mt-8'>
          <summary className='adm-link cursor-pointer text-[13px] leading-5'>
            Hàm hỗ trợ trong cơ sở dữ liệu của app
          </summary>
          <div className='mt-3 grid gap-3'>
            <p className='adm-help'>
              Supabase không có sẵn việc tìm theo tên và thu hồi phiên. Đoạn SQL
              này thêm hai hàm chỉ Secret key gọi được. Chạy một lần trong SQL
              Editor của app; hàm nào app đã có thì được giữ nguyên.
            </p>
            <CopyBlock label='SQL cho Supabase của app' text={APP_USERS_SQL} />
          </div>
        </details>
      )}
    </>
  )
}

/** The rows of one table that belong to a user */
function UserRows({
  page,
  table,
  rows,
  total,
  userId,
}: {
  page: ModulePageProps
  table: AppTable
  rows: AppRow[]
  total: number
  userId: string
}) {
  const owner = userColumn(table)
  if (!owner) return null
  const { project, environment } = page
  const search = new URLSearchParams({
    env: environment.key,
    [`f.${owner.name}`]: userId,
  })
  const href = `${moduleHref(project.slug, appData.id)}/rows/${
    table.name
  }?${search}`
  const shown = listColumns(table).filter(({ name }) => name !== owner.name)
  return (
    <FormSection
      title={table.label}
      description={table.description}
      aside={
        <Link href={href} className='adm-link text-[13px]'>
          {total > rows.length ? `Mở cả ${total} dòng` : 'Mở bảng'}
        </Link>
      }
    >
      <DataTable<AppRow>
        rows={rows}
        getId={(row) => JSON.stringify(row)}
        caption={table.label}
        empty={<p className='adm-help p-4'>Người này chưa có dòng nào.</p>}
        columns={(shown.length > 0 ? shown : [owner]).map((column, index) => ({
          key: column.name,
          header: column.label,
          primary: index === 0,
          cell: (row) => (
            <AppValueText column={column} value={row[column.name]} />
          ),
        }))}
      />
    </FormSection>
  )
}

/** Only a few here: the table itself has the rest */
const ROWS_SHOWN = 5

async function UserPage(page: ModulePageProps & { userId: string }) {
  const { admin, db, project, environment, module, userId } = page
  const { value, problem } = await attempt(
    (async () => {
      const backend = await openAppBackend(db, project.id, environment.id)
      const user = await getAppUser(backend, userId)
      const tables = (await readableTables(page)).filter(userColumn)
      const rows = await Promise.all(
        tables.map(async (table) => ({
          table,
          found: await attempt(listUserRows(backend, table, user.id)),
        }))
      )
      return { user, rows }
    })()
  )
  if (problem?.code === 'not_found') notFound()
  if (problem) {
    return (
      <>
        <PageHeader title={module.name} description={module.description} />
        <AppProblem
          {...problem}
          connectorsHref={settingsHref(project.slug, 'connectors')}
        />
      </>
    )
  }
  const { user, rows } = value
  const history = can(admin.access, 'audit.read', { projectId: project.id })
    ? await listAudit(
        db,
        {
          projectId: project.id,
          entity: { type: APP_USER_ENTITY, id: user.id },
        },
        { pageSize: HISTORY }
      )
    : null
  const facts = [
    { label: 'ID', value: <code>{user.id}</code> },
    { label: 'Email', value: user.email },
    { label: 'Số điện thoại', value: user.phone },
    {
      label: 'Đăng nhập bằng',
      value: user.providers.map(providerLabel).join(', '),
    },
    { label: 'Tạo lúc', time: user.createdAt },
    { label: 'Đăng nhập gần nhất', time: user.lastSignInAt },
    { label: 'Email xác nhận lúc', time: user.emailConfirmedAt },
  ]
  return (
    <>
      <p className='mb-3'>
        <Link href={modulePageHref(page)} className='adm-link text-[13px]'>
          Mọi người dùng
        </Link>
      </p>
      <UserHeader
        user={user}
        canEdit={mayEdit(page)}
        actions={actionsOf(page)}
      />
      <div>
        <FormSection title='Tài khoản'>
          <dl className='grid gap-2 text-[14px] leading-5'>
            {facts.map(({ label, value: text, time }) => (
              <div
                key={label}
                className='grid gap-x-4 sm:grid-cols-[180px_minmax(0,1fr)]'
              >
                <dt className='text-muted-foreground'>{label}</dt>
                <dd className='[overflow-wrap:anywhere]'>
                  {time ? (
                    <RelativeTime value={time} showExact />
                  ) : (
                    text || (
                      <span className='text-muted-foreground'>Chưa có</span>
                    )
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </FormSection>
        {rows.map(({ table, found }) =>
          found.problem ? (
            <FormSection key={table.id} title={table.label}>
              <p className='adm-help'>{found.problem.message}.</p>
            </FormSection>
          ) : (
            <UserRows
              key={table.id}
              page={page}
              table={table}
              rows={found.value.rows.slice(
                0,
                Math.min(ROWS_SHOWN, ROWS_PER_PAGE)
              )}
              total={found.value.total}
              userId={user.id}
            />
          )
        )}
        {history && (
          <FormSection
            title='Đã làm từ trang này'
            description='Những lần người vận hành sửa tài khoản này ở đây.'
          >
            {history.rows.length === 0 ? (
              <p className='adm-help'>Chưa có lần nào.</p>
            ) : (
              <Card padded={false}>
                <AuditList rows={history.rows} />
              </Card>
            )}
          </FormSection>
        )}
      </div>
    </>
  )
}

async function ApplePage(page: ModulePageProps) {
  const { admin, db, project, platforms, environment } = page
  const connectors = await listConnectors(db, project.id)
  const connector =
    pickConnector(connectors, APPLE_SIGN_IN, environment.id) ?? null
  const setup = appleSetup({
    platforms,
    servicesId: connector?.config.servicesId ?? null,
    supabaseUrl:
      pickAppConnector(connectors, environment.id)?.config.url ?? null,
  })
  const history =
    connector && can(admin.access, 'audit.read', { projectId: project.id })
      ? await listAudit(
          db,
          {
            projectId: project.id,
            entity: { type: 'connector', id: connector.id },
          },
          { pageSize: HISTORY }
        )
      : null
  return (
    <>
      <PageHeader
        title='Sign in with Apple'
        description='Cách bật đăng nhập Apple cho app dùng Supabase Auth, và hạn của client secret.'
      />
      <div>
        <AppleSecret
          connector={connector}
          servicesId={setup.servicesId}
          path={`/projects/${encodeURIComponent(project.slug)}/connectors`}
          canManage={can(admin.access, 'connectors.manage', {
            projectId: project.id,
          })}
        />
        <AppleGuide setup={setup} />
        {history && history.rows.length > 0 && (
          <FormSection title='Các lần đã ghi'>
            <Card padded={false}>
              <AuditList rows={history.rows} />
            </Card>
          </FormSection>
        )}
      </div>
    </>
  )
}

/** The accounts of an app, one of them, or how Apple sign-in is set up */
export async function AppUsersModulePage(page: ModulePageProps) {
  const { segments } = page
  const [segment = ''] = segments
  if (segments.length > 1) notFound()
  if (isUuid(segment)) return <UserPage {...page} userId={segment} />
  const hasApple = await usesApple(page)
  if (segment !== '' && !(segment === APPLE && hasApple)) notFound()
  return (
    <>
      <ModuleNav
        {...page}
        current={segment}
        before={[USERS_LINK, ...(hasApple ? [APPLE_LINK] : [])]}
      />
      {segment === APPLE ? <ApplePage {...page} /> : <UsersPage {...page} />}
    </>
  )
}
