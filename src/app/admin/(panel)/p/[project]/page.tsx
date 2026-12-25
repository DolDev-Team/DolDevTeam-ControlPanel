import { ExternalLink } from 'lucide-react'
import Link from 'next/link'
import { ExpiryBadge } from '~/components/admin/projects/expiry-badge'
import { Notices } from '~/components/admin/projects/notices'
import { EnvironmentStatus } from '~/components/admin/projects/overview/environment-status'
import { ModuleList } from '~/components/admin/projects/overview/module-list'
import { SetupChecklist } from '~/components/admin/projects/overview/setup-checklist'
import { ProjectIcon } from '~/components/admin/projects/project-icon'
import { projectHref, settingsHref } from '~/components/admin/shell/nav'
import { Badge } from '~/components/admin/ui/badge'
import { FormSection } from '~/components/admin/ui/field'
import { PageHeader } from '~/components/admin/ui/page-header'
import { can } from '~/lib/permissions'
import { PLATFORM_LABELS } from '~/lib/platforms'
import { requireProject } from '~/server/auth/guard'
import { expiryNotices } from '~/server/notices'
import { loadProjectOverview } from '~/server/overview'

export const metadata = { title: 'Tổng quan project' }

interface Props {
  params: Promise<{ project: string }>
}

/** What each environment runs, and what the project is made of */
export default async function ProjectOverviewPage({ params }: Props) {
  const { project: slug } = await params
  const { admin, db, project, platforms, environments } = await requireProject({
    slug,
    path: projectHref(slug),
  })
  const overview = await loadProjectOverview(db, admin, {
    project,
    platforms,
    environments,
  })
  const { modules, documents, connectors } = overview
  const canManage = can(admin.access, 'project.manage', {
    projectId: project.id,
  })

  return (
    <>
      <PageHeader
        title={project.name}
        description={project.description}
        status={
          <>
            <ProjectIcon
              name={project.name}
              iconUrl={project.iconUrl}
              size={28}
              className='order-first'
            />
            {project.isArchived && <Badge>Đã lưu trữ</Badge>}
          </>
        }
      />
      <Notices items={expiryNotices(connectors, [project])} />
      <div>
        <FormSection title='Môi trường'>
          <ul className='divide-y divide-border'>
            {overview.environments.map((row) => (
              <EnvironmentStatus
                key={row.environment.id}
                project={project}
                overview={row}
              />
            ))}
          </ul>
        </FormSection>
        <SetupChecklist steps={overview.setup} />
        <FormSection title='Module'>
          {modules.length === 0 ? (
            <p className='adm-help'>
              {project.modules.length === 0
                ? 'Project này chưa bật module nào.'
                : 'Vai trò của bạn chưa mở được module nào của project này.'}{' '}
              {canManage && project.modules.length === 0 && (
                <Link
                  href={settingsHref(project.slug, 'modules')}
                  className='adm-link'
                >
                  Bật module
                </Link>
              )}
            </p>
          ) : (
            <ModuleList
              slug={project.slug}
              modules={modules}
              environments={environments}
              documents={documents}
            />
          )}
        </FormSection>

        <FormSection
          title='Nền tảng'
          aside={
            <Link
              href={settingsHref(project.slug, 'platforms')}
              className='adm-link text-[13px]'
            >
              {canManage ? 'Sửa nền tảng' : 'Xem cài đặt'}
            </Link>
          }
        >
          <ul className='grid gap-3'>
            {platforms.map(({ id, platform, identifier, storeUrl }) => (
              <li
                key={id}
                className='flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] leading-5'
              >
                <span className='w-20 font-medium'>
                  {PLATFORM_LABELS[platform]}
                </span>
                <span className='min-w-0 flex-1 text-muted-foreground [overflow-wrap:anywhere]'>
                  {identifier ?? 'Chưa điền mã ứng dụng'}
                </span>
                {storeUrl && (
                  <a
                    href={storeUrl}
                    target='_blank'
                    rel='noreferrer'
                    className='adm-link inline-flex items-center gap-1 text-[13px]'
                  >
                    Mở
                    <ExternalLink
                      aria-hidden
                      className='h-3.5 w-3.5'
                      strokeWidth={1.75}
                    />
                    <span className='sr-only'>
                      {PLATFORM_LABELS[platform]} trong tab mới
                    </span>
                  </a>
                )}
              </li>
            ))}
          </ul>
        </FormSection>

        {connectors.length > 0 && (
          <FormSection
            title='Kết nối'
            aside={
              <Link
                href={settingsHref(project.slug, 'connectors')}
                className='adm-link text-[13px]'
              >
                Xem kết nối
              </Link>
            }
          >
            <ul className='grid gap-3'>
              {connectors.map(({ id, name, checkOk, expiresAt }) => (
                <li
                  key={id}
                  className='flex flex-wrap items-center gap-2 text-[14px] leading-5'
                >
                  <span className='font-medium'>{name}</span>
                  {checkOk === false && (
                    <Badge tone='danger'>Không hoạt động</Badge>
                  )}
                  {checkOk === true && <Badge tone='success'>Hoạt động</Badge>}
                  <ExpiryBadge expiresAt={expiresAt} />
                </li>
              ))}
            </ul>
          </FormSection>
        )}
      </div>
    </>
  )
}
