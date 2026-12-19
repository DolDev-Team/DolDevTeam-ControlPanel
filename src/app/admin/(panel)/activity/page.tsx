import { notFound } from 'next/navigation'
import { AuditList } from '~/components/admin/activity/audit-list'
import { ACTIVITY_HREF } from '~/components/admin/shell/nav'
import { Card } from '~/components/admin/ui/card'
import { PageHeader } from '~/components/admin/ui/page-header'
import { Pager } from '~/components/admin/ui/pager'
import { QueryFilters } from '~/components/admin/ui/query-filters'
import type { QueryFilter } from '~/components/admin/ui/query-filters'
import { AUDIT_ACTIONS } from '~/lib/audit-actions'
import { countPages, readPage } from '~/lib/paging'
import { can } from '~/lib/permissions'
import { requireAdmin } from '~/server/auth/guard'
import { getDb } from '~/server/db'
import { listAudit } from '~/server/repositories/audit'
import { listOperators } from '~/server/repositories/operators'
import { listProjects } from '~/server/repositories/projects'

export const metadata = { title: 'Nhật ký' }

const PAGE_SIZE = 50

type Query = Record<
  'project' | 'action' | 'actor' | 'page',
  string | string[] | undefined
>

interface Props {
  searchParams: Promise<Partial<Query>>
}

/**
 * Who did what. An owner reads everything; anyone else reads one project at a time,
 * among those where their role holds audit.read.
 */
export default async function ActivityPage({ searchParams }: Props) {
  const admin = await requireAdmin({ path: ACTIVITY_HREF })
  const db = await getDb()
  const projects = await listProjects(db)
  const readable = projects.filter(({ id }) =>
    can(admin.access, 'audit.read', { projectId: id })
  )
  if (!admin.isOwner && readable.length === 0) notFound()

  const query = await searchParams
  const project =
    readable.find(({ slug }) => slug === query.project) ??
    (admin.isOwner ? null : readable[0])
  const action =
    typeof query.action === 'string' &&
    Object.hasOwn(AUDIT_ACTIONS, query.action)
      ? query.action
      : null
  const operators = admin.isOwner ? (await listOperators(db)).rows : []
  const actor = operators.find(({ id }) => id === query.actor) ?? null
  const page = readPage(query.page)

  const log = await listAudit(
    db,
    {
      projectId: project?.id,
      action: action ?? undefined,
      actorId: actor?.id,
    },
    { page, pageSize: PAGE_SIZE }
  )
  const pages = countPages(log.total, PAGE_SIZE)
  const pageHref = (number: number) => {
    const params = new URLSearchParams()
    if (project) params.set('project', project.slug)
    if (action) params.set('action', action)
    if (actor) params.set('actor', actor.id)
    if (number > 1) params.set('page', String(number))
    return params.size > 0 ? `${ACTIVITY_HREF}?${params}` : ACTIVITY_HREF
  }

  const filters: QueryFilter[] = [
    {
      name: 'project',
      label: 'Project',
      anyLabel: admin.isOwner ? 'Mọi project' : undefined,
      value: project?.slug ?? null,
      options: readable.map(({ slug, name }) => ({ value: slug, label: name })),
    },
    {
      name: 'action',
      label: 'Việc',
      anyLabel: 'Mọi việc',
      value: action,
      options: Object.entries(AUDIT_ACTIONS).map(([value, label]) => ({
        value,
        label,
      })),
    },
    ...(admin.isOwner
      ? [
          {
            name: 'actor',
            label: 'Người thực hiện',
            anyLabel: 'Mọi người',
            value: actor?.id ?? null,
            options: operators.map(({ id, name }) => ({
              value: id,
              label: name,
            })),
          },
        ]
      : []),
  ]

  return (
    <>
      <PageHeader
        title='Nhật ký'
        description='Ai đã làm gì, và đổi từ đâu sang đâu. Không có mật khẩu hay khoá nào ở đây.'
      />
      <QueryFilters filters={filters} />
      <Card padded={false}>
        {log.rows.length === 0 ? (
          <p className='adm-help p-6 text-center'>
            Không có mục nào khớp với bộ lọc.
          </p>
        ) : (
          <AuditList
            rows={log.rows}
            placeOf={({ projectId }) =>
              projects.find(({ id }) => id === projectId)?.name
            }
          />
        )}
      </Card>
      <Pager
        page={page}
        pages={pages}
        href={pageHref}
        previousLabel='Mới hơn'
        nextLabel='Cũ hơn'
      />
    </>
  )
}
