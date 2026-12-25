import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AppProblem } from '~/components/admin/app-backend/app-problem'
import { DeclarationImport } from '~/components/admin/app-backend/declaration-import'
import { CreateTable } from '~/components/admin/app-data/create-table'
import { RowsBrowser } from '~/components/admin/app-data/rows-browser'
import type { FilterChip } from '~/components/admin/app-data/rows-browser'
import {
  environmentApi,
  moduleHref,
  settingsHref,
} from '~/components/admin/shell/nav'
import { Badge } from '~/components/admin/ui/badge'
import { Button } from '~/components/admin/ui/button'
import { Card } from '~/components/admin/ui/card'
import { EmptyState } from '~/components/admin/ui/empty-state'
import { PageHeader } from '~/components/admin/ui/page-header'
import { Pager } from '~/components/admin/ui/pager'
import type { QueryFilter } from '~/components/admin/ui/query-filters'
import { SEARCH_MAX } from '~/components/admin/ui/search-form'
import { formatAppValue, userColumn } from '~/lib/app-tables'
import type { AppTable } from '~/lib/app-tables'
import { countPages, readPage } from '~/lib/paging'
import { can } from '~/lib/permissions'
import {
  attempt,
  openAppBackend,
  pickAppConnector,
} from '~/server/app-backend/connection'
import { declaredTables } from '~/server/app-backend/declared'
import { ROWS_PER_PAGE, listAppRows } from '~/server/app-backend/rows'
import { findUserIds } from '~/server/app-backend/users'
import type { Database } from '~/server/db/types'
import { listConnectors } from '~/server/repositories/connectors'
import { managementToken, projectRefOf } from '~/server/supabase-management'
import { appUsers } from '../app-users/manifest'
import {
  DocumentsModulePage,
  ModuleNav,
  modulePageHref,
} from '../documents-page'
import type { ModuleLink } from '../documents-page'
import type { ModulePageProps } from '../pages'
import { tablesDocument } from './manifest'
import { TABLE_TEMPLATES } from './templates'

const ROWS = 'rows'
const CREATE = 'create'
const DATA_LINK: ModuleLink = { segment: '', label: 'Dữ liệu' }
const CREATE_LINK: ModuleLink = { segment: CREATE, label: 'Tạo bảng' }
/** What a filter on a column is called in the address */
const FILTER = 'f.'

const mayDeclare = ({ admin, project, module }: ModulePageProps) =>
  can(admin.access, `${module.id}.write`, {
    projectId: project.id,
    layer: 'base',
  })

/** Making a table also publishes its declaration, so it takes both rights */
const mayCreate = ({ admin, project, module }: ModulePageProps) =>
  ['data', 'publish'].every((action) =>
    can(admin.access, `${module.id}.${action}`, {
      projectId: project.id,
      layer: 'base',
    })
  )

const loadTables = ({ db, project, environment, admin }: ModulePageProps) =>
  declaredTables(
    db,
    { projectId: project.id, environmentId: environment.id },
    admin
  )

/** Why this panel cannot run SQL in an app's project by itself, or null if it can */
export async function sqlProblem(
  db: Database,
  url: string
): Promise<string | null> {
  if (!projectRefOf(url)) {
    return 'Kết nối của app không trỏ tới một project *.supabase.co, nên trang quản trị không chạy SQL thay bạn được.'
  }
  return (await managementToken(db))
    ? null
    : 'Chưa có access token Supabase, nên trang quản trị không chạy SQL thay bạn được. Chủ sở hữu thêm token ở trang Hệ thống.'
}

function TableCard({ table, href }: { table: AppTable; href: string }) {
  const allowed = [
    table.canInsert && 'thêm',
    table.canUpdate && 'sửa',
    table.canDelete && 'xoá',
  ].filter(Boolean)
  return (
    <Link href={href} className='adm-tile'>
      <span className='flex flex-wrap items-center gap-2'>
        <span className='text-[14px] font-medium leading-5'>{table.label}</span>
        {table.ownerOnly && <Badge tone='warning'>Chỉ chủ sở hữu</Badge>}
      </span>
      <span className='adm-help'>{table.description || table.name}</span>
      <span className='adm-help'>
        {allowed.length > 0 ? `Cho phép ${allowed.join(', ')}` : 'Chỉ xem'}
      </span>
    </Link>
  )
}

async function TablesPage(page: ModulePageProps) {
  const { project, environment, module } = page
  const tables = await loadTables(page)
  return (
    <>
      <PageHeader
        title={module.name}
        description={`Các bảng trong cơ sở dữ liệu của ${project.name}, ở ${environment.name}.`}
      />
      {tables.length === 0 ? (
        <Card padded={false}>
          <EmptyState
            title='Chưa khai báo bảng nào'
            description='Chỉ bảng và cột được khai báo, rồi xuất bản, mới mở được từ đây.'
            action={
              mayDeclare(page) && (
                <Button asChild variant='primary'>
                  <Link href={modulePageHref(page, tablesDocument.key)}>
                    Khai báo bảng
                  </Link>
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <ul className='grid gap-3 sm:grid-cols-2 xl:grid-cols-3'>
          {tables.map((table) => (
            <li key={table.id}>
              <TableCard
                table={table}
                href={modulePageHref(page, `${ROWS}/${table.name}`)}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** What the address asks to filter by, as far as the table has such columns */
function readFilters(
  table: AppTable,
  query: Record<string, string>
): Record<string, string> {
  return Object.fromEntries(
    table.columns.flatMap(({ name, kind }) => {
      const wanted = query[FILTER + name]
      return wanted && kind !== 'json' ? [[name, wanted.slice(0, 200)]] : []
    })
  )
}

const CHOICES = { boolean: true, select: true } as Record<string, boolean>

async function RowsPage(page: ModulePageProps & { table: AppTable }) {
  const { admin, db, project, environment, module, query, table } = page
  const search = (query.q ?? '').trim().slice(0, SEARCH_MAX)
  const filters = readFilters(table, query)
  const number = readPage(query.page)
  const segment = `${ROWS}/${table.name}`
  const { value, problem } = await attempt(
    (async () => {
      const backend = await openAppBackend(db, project.id, environment.id)
      // Tables keep ids of accounts; people look for an email
      const isEmail = search.includes('@') && userColumn(table) !== undefined
      const userIds = isEmail
        ? (await attempt(findUserIds(backend, search))).value ?? []
        : []
      return listAppRows(backend, table, {
        page: number,
        search,
        userIds,
        filters,
      })
    })()
  )
  if (problem) {
    return (
      <>
        <PageHeader title={table.label} description={table.description} />
        <AppProblem
          {...problem}
          connectorsHref={settingsHref(project.slug, 'connectors')}
          declareHref={
            mayDeclare(page)
              ? modulePageHref(page, tablesDocument.key)
              : undefined
          }
        />
      </>
    )
  }

  const asked = (without?: string): Record<string, string> => ({
    ...(search ? { q: search } : {}),
    ...Object.fromEntries(
      Object.entries(filters)
        .filter(([name]) => name !== without)
        .map(([name, wanted]) => [FILTER + name, wanted])
    ),
  })
  const choices: QueryFilter[] = table.columns
    .filter(({ kind }) => CHOICES[kind])
    .map(({ name, label, kind, options }) => ({
      name: FILTER + name,
      label,
      anyLabel: `${label}: tất cả`,
      value: filters[name] ?? null,
      options:
        kind === 'boolean'
          ? [
              { value: 'true', label: `${label}: có` },
              { value: 'false', label: `${label}: không` },
            ]
          : options,
    }))
  const chips: FilterChip[] = table.columns
    .filter(({ name, kind }) => filters[name] !== undefined && !CHOICES[kind])
    .map((column) => ({
      label: `${column.label}: ${formatAppValue(column, filters[column.name])}`,
      href: modulePageHref(page, segment, asked(column.name)),
    }))
  const canSearch = table.columns.some(({ kind }) =>
    ['text', 'uuid', 'integer'].includes(kind)
  )
  const { q: _search, ...kept } = asked()
  const mayOpenUsers =
    project.modules.includes(appUsers.id) &&
    can(admin.access, `${appUsers.id}.read`, { projectId: project.id })
  return (
    <>
      <RowsBrowser
        key={`${environment.id}/${table.id}`}
        table={table}
        rows={value.rows}
        path={`${environmentApi(project.slug, environment.key)}/app-data/rows/${
          table.name
        }`}
        actorEmail={admin.email}
        canEdit={can(admin.access, `${module.id}.data`, {
          projectId: project.id,
          layer: 'base',
        })}
        total={value.total}
        search={
          canSearch
            ? {
                action: `${moduleHref(project.slug, module.id)}/${segment}`,
                keep: { env: environment.key, ...kept },
                value: search,
                label: `Tìm trong ${table.label}`,
                placeholder: userColumn(table)
                  ? 'Email, ID hoặc nội dung'
                  : 'ID hoặc nội dung',
              }
            : null
        }
        filters={choices}
        chips={chips}
        userHref={
          mayOpenUsers
            ? `${moduleHref(
                project.slug,
                appUsers.id
              )}/:id?env=${encodeURIComponent(environment.key)}`
            : null
        }
      />
      <Pager
        page={number}
        pages={countPages(value.total, ROWS_PER_PAGE)}
        href={(next) =>
          modulePageHref(page, segment, {
            ...asked(),
            ...(next > 1 ? { page: String(next) } : {}),
          })
        }
      />
    </>
  )
}

/** The form that makes a new table in the app's database */
async function CreatePage(page: ModulePageProps) {
  const { admin, db, project, environment } = page
  const connector = pickAppConnector(
    await listConnectors(db, project.id),
    environment.id
  )
  const header = (
    <PageHeader
      title='Tạo bảng'
      description={`Thêm một bảng mới vào Supabase của ${project.name}, ở ${environment.name}.`}
    />
  )
  if (!connector) {
    return (
      <>
        {header}
        <AppProblem
          code='not_configured'
          message='Môi trường này chưa nối với Supabase của app'
          connectorsHref={settingsHref(project.slug, 'connectors')}
        />
      </>
    )
  }
  return (
    <>
      {header}
      <CreateTable
        key={environment.id}
        path={`${environmentApi(
          project.slug,
          environment.key
        )}/app-data/tables`}
        actorEmail={admin.email}
        problem={await sqlProblem(db, connector.config.url ?? '')}
        rowsHref={modulePageHref(page, `${ROWS}/:name`)}
        declareHref={modulePageHref(page, tablesDocument.key)}
      />
    </>
  )
}

/**
 * The declared tables of an app, the rows of one, the form for a new one, or the
 * declaration itself
 */
export async function AppDataModulePage(page: ModulePageProps) {
  const { segments, project, environment, module } = page
  const links = {
    before: [DATA_LINK],
    extra: mayCreate(page) ? [CREATE_LINK] : [],
  }
  if (segments[0] === tablesDocument.key) {
    const api = environmentApi(project.slug, environment.key)
    return (
      <DocumentsModulePage {...page} {...links}>
        {mayDeclare(page) && (
          <DeclarationImport
            moduleId={module.id}
            documentKey={tablesDocument.key}
            listKey='tables'
            nameKey='name'
            noun='bảng'
            api={api}
            templates={TABLE_TEMPLATES.map(({ tables, ...template }) => ({
              ...template,
              rows: tables,
            }))}
            readPath={`${api}/app-data/schema`}
          />
        )}
      </DocumentsModulePage>
    )
  }
  if (segments.length === 2 && segments[0] === ROWS) {
    const table = (await loadTables(page)).find(
      ({ name }) => name === segments[1]
    )
    if (!table) notFound()
    return (
      <>
        <ModuleNav {...page} {...links} current='' />
        <RowsPage {...page} table={table} />
      </>
    )
  }
  if (segments.length === 1 && segments[0] === CREATE) {
    if (!mayCreate(page)) notFound()
    return (
      <>
        <ModuleNav {...page} {...links} current={CREATE} />
        <CreatePage {...page} />
      </>
    )
  }
  if (segments.length > 0) notFound()
  return (
    <>
      <ModuleNav {...page} {...links} current='' />
      <TablesPage {...page} />
    </>
  )
}
