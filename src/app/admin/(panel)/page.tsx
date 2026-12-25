import { Plus } from 'lucide-react'
import Link from 'next/link'
import { AuditList } from '~/components/admin/activity/audit-list'
import { Notices } from '~/components/admin/projects/notices'
import { OverviewCard } from '~/components/admin/projects/overview/overview-card'
import {
  ACTIVITY_HREF,
  ADMIN_HOME,
  NEW_PROJECT_HREF,
} from '~/components/admin/shell/nav'
import { Button } from '~/components/admin/ui/button'
import { Card } from '~/components/admin/ui/card'
import { EmptyState } from '~/components/admin/ui/empty-state'
import { PageHeader } from '~/components/admin/ui/page-header'
import { can } from '~/lib/permissions'
import { requireAdmin } from '~/server/auth/guard'
import { getDb } from '~/server/db'
import { expiryNotices, panelNotices } from '~/server/notices'
import { listRecentActivity, loadPanelOverview } from '~/server/overview'
import type { ProjectOverview } from '~/server/overview'
import { getPanelStatus } from '~/server/status'

export const metadata = { title: 'Tất cả project' }

/** The whole team's work in one line, leaving out every count that is zero */
function summaryOf(active: ProjectOverview[]): string {
  const sum = (count: (alerts: ProjectOverview['alerts']) => number) =>
    active.reduce((total, { alerts }) => total + count(alerts), 0)
  const inMaintenance = sum(({ isInMaintenance }) => Number(isInMaintenance))
  const drafts = sum((alerts) => alerts.drafts)
  const broken = sum(({ brokenConnectors }) => brokenConnectors)
  const unfinished = sum(({ isSetupIncomplete }) => Number(isSetupIncomplete))
  return [
    `${active.length} project`,
    inMaintenance > 0 && `${inMaintenance} đang bảo trì`,
    drafts > 0 && `${drafts} bản nháp chưa xuất bản`,
    broken > 0 && `${broken} kết nối lỗi`,
    unfinished > 0 && `${unfinished} chưa thiết lập xong`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A grid of projects, the same for live and archived ones */
function ProjectGrid({ items }: { items: ProjectOverview[] }) {
  return (
    <ul className='grid gap-4 md:grid-cols-2 xl:grid-cols-3'>
      {items.map((overview) => (
        <li key={overview.project.id}>
          <OverviewCard overview={overview} />
        </li>
      ))}
    </ul>
  )
}

/** Every project this person may see, and what needs attention across them */
export default async function ProjectsPage() {
  const admin = await requireAdmin({ path: ADMIN_HOME })
  const db = await getDb()
  const [overviews, status] = await Promise.all([
    loadPanelOverview(db, admin),
    getPanelStatus({ signedIn: true }),
  ])
  const projects = overviews.map(({ project }) => project)
  const activity = await listRecentActivity(db, admin, projects)
  const active = overviews.filter(({ project }) => !project.isArchived)
  const archived = overviews.filter(({ project }) => project.isArchived)
  const canCreate = can(admin.access, 'project.create', { projectId: null })

  const addProject = canCreate && (
    <Button asChild variant='primary'>
      <Link href={NEW_PROJECT_HREF}>
        <Plus aria-hidden strokeWidth={1.75} />
        Thêm project
      </Link>
    </Button>
  )

  return (
    <>
      <PageHeader
        title='Tất cả project'
        description={active.length > 0 ? summaryOf(active) : undefined}
        actions={projects.length > 0 ? addProject : undefined}
      />
      <Notices
        items={[
          ...(admin.isOwner ? panelNotices(status) : []),
          ...expiryNotices(
            overviews.flatMap(({ connectors }) => connectors),
            projects
          ),
        ]}
      />
      {projects.length === 0 && (
        <Card padded={false}>
          <EmptyState
            title='Chưa có project nào'
            description={
              canCreate
                ? 'Thêm app đầu tiên để bắt đầu. Chỉ cần tên và nền tảng, những thứ khác bổ sung sau cũng được.'
                : 'Bạn chưa được gán vai trò ở project nào. Hãy nhờ chủ sở hữu gán vai trò cho bạn.'
            }
            action={addProject || undefined}
          />
        </Card>
      )}
      <ProjectGrid items={active} />
      {activity.length > 0 && (
        <section className='mt-10'>
          <div className='mb-4 flex flex-wrap items-baseline justify-between gap-x-4'>
            <h2 className='adm-section-title'>Việc gần đây</h2>
            <Link href={ACTIVITY_HREF} className='adm-link text-[13px]'>
              Xem nhật ký
            </Link>
          </div>
          <Card padded={false}>
            <AuditList
              rows={activity}
              placeOf={({ projectId }) =>
                projects.find(({ id }) => id === projectId)?.name
              }
            />
          </Card>
        </section>
      )}
      {archived.length > 0 && (
        <section className='mt-10'>
          <h2 className='adm-section-title mb-4'>Đã lưu trữ</h2>
          <ProjectGrid items={archived} />
        </section>
      )}
    </>
  )
}
