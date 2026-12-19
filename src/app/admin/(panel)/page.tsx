import { Plus } from 'lucide-react'
import Link from 'next/link'
import { Notices } from '~/components/admin/projects/notices'
import { ProjectCard } from '~/components/admin/projects/project-card'
import { ADMIN_HOME, NEW_PROJECT_HREF } from '~/components/admin/shell/nav'
import { Button } from '~/components/admin/ui/button'
import { Card } from '~/components/admin/ui/card'
import { EmptyState } from '~/components/admin/ui/empty-state'
import { PageHeader } from '~/components/admin/ui/page-header'
import { can } from '~/lib/permissions'
import { findDocument } from '~/modules/registry'
import { requireAdmin } from '~/server/auth/guard'
import { getDb } from '~/server/db'
import { expiryNotices, panelNotices } from '~/server/notices'
import { visibleProjects } from '~/server/panel-data'
import { listConnectors } from '~/server/repositories/connectors'
import { listDocuments } from '~/server/repositories/documents'
import { listPlatforms, listProjects } from '~/server/repositories/projects'
import { getPanelStatus } from '~/server/status'

export const metadata = { title: 'Tất cả project' }

/** Every project this person may see, and what needs attention across them */
export default async function ProjectsPage() {
  const admin = await requireAdmin({ path: ADMIN_HOME })
  const db = await getDb()
  const [all, platforms, documents, connectors, status] = await Promise.all([
    listProjects(db),
    listPlatforms(db),
    listDocuments(db, findDocument),
    listConnectors(db),
    getPanelStatus({ signedIn: true }),
  ])
  const projects = visibleProjects(admin, all)
  const active = projects.filter(({ isArchived }) => !isArchived)
  const archived = projects.filter(({ isArchived }) => isArchived)
  const canCreate = can(admin.access, 'project.create', { projectId: null })

  const addProject = canCreate && (
    <Button asChild variant='primary'>
      <Link href={NEW_PROJECT_HREF}>
        <Plus aria-hidden strokeWidth={1.75} />
        Thêm project
      </Link>
    </Button>
  )
  const cardOf = (project: (typeof projects)[number]) => (
    <li key={project.id}>
      <ProjectCard
        project={project}
        platforms={platforms
          .filter(({ projectId }) => projectId === project.id)
          .map(({ platform }) => platform)}
        drafts={
          documents.filter(
            ({ projectId, module, hasChanges }) =>
              projectId === project.id &&
              hasChanges &&
              project.modules.includes(module) &&
              can(admin.access, `${module}.read`, { projectId })
          ).length
        }
      />
    </li>
  )

  return (
    <>
      <PageHeader
        title='Tất cả project'
        actions={projects.length > 0 ? addProject : undefined}
      />
      <Notices
        items={[
          ...(admin.isOwner ? panelNotices(status) : []),
          ...expiryNotices(connectors, projects),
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
      <ul className='grid gap-4 md:grid-cols-2 xl:grid-cols-3'>
        {active.map(cardOf)}
      </ul>
      {archived.length > 0 && (
        <section className='mt-10'>
          <h2 className='adm-section-title mb-4'>Đã lưu trữ</h2>
          <ul className='grid gap-4 md:grid-cols-2 xl:grid-cols-3'>
            {archived.map(cardOf)}
          </ul>
        </section>
      )}
    </>
  )
}
