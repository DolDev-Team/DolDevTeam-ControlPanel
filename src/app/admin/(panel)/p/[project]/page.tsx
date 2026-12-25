import { ExternalLink, Lock } from 'lucide-react'
import Link from 'next/link'
import { DocumentStatus } from '~/components/admin/projects/document-status'
import { ExpiryBadge } from '~/components/admin/projects/expiry-badge'
import { Notices } from '~/components/admin/projects/notices'
import { ProjectIcon } from '~/components/admin/projects/project-icon'
import {
  moduleHref,
  projectHref,
  settingsHref,
} from '~/components/admin/shell/nav'
import { Badge } from '~/components/admin/ui/badge'
import { FormSection } from '~/components/admin/ui/field'
import { PageHeader } from '~/components/admin/ui/page-header'
import { can } from '~/lib/permissions'
import { PLATFORM_LABELS } from '~/lib/platforms'
import { findDocument } from '~/modules/registry'
import { requireProject } from '~/server/auth/guard'
import { expiryNotices } from '~/server/notices'
import { readableModules } from '~/server/panel-data'
import { listConnectors } from '~/server/repositories/connectors'
import { listDocuments } from '~/server/repositories/documents'

export const metadata = { title: 'Tổng quan project' }

interface Props {
  params: Promise<{ project: string }>
}

function EnvironmentName({
  name,
  isProtected,
}: {
  name: string
  isProtected: boolean
}) {
  return (
    <span className='flex items-center gap-1.5 text-[14px] font-medium leading-5'>
      {isProtected && (
        <Lock
          aria-label='Được bảo vệ'
          className='h-3.5 w-3.5 text-[color:var(--warn)]'
          strokeWidth={1.75}
        />
      )}
      {name}
    </span>
  )
}

/** What each environment runs, and what the project is made of */
export default async function ProjectOverviewPage({ params }: Props) {
  const { project: slug } = await params
  const { admin, db, project, platforms, environments } = await requireProject({
    slug,
    path: projectHref(slug),
  })
  const [documents, connectors] = await Promise.all([
    listDocuments(db, findDocument, project.id),
    listConnectors(db, project.id),
  ])
  const modules = readableModules(admin, project)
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
        {modules.length === 0 && (
          <FormSection title='Module'>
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
          </FormSection>
        )}
        {modules.map((module) => (
          <FormSection
            key={module.id}
            title={module.name}
            description={module.description}
          >
            {module.documents.length === 0 && (
              <ul className='grid gap-3 sm:grid-cols-2 xl:grid-cols-3'>
                {environments.map((environment) => (
                  <li key={environment.id}>
                    <Link
                      href={moduleHref(
                        project.slug,
                        module.id,
                        environment.key
                      )}
                      className='adm-tile'
                    >
                      <EnvironmentName
                        name={environment.name}
                        isProtected={environment.isProtected}
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {module.documents.map(({ key, label }) => (
              <div key={key} className='grid gap-2'>
                {module.documents.length > 1 && (
                  <h3 className='text-[14px] font-medium leading-5'>{label}</h3>
                )}
                <ul className='grid gap-3 sm:grid-cols-2 xl:grid-cols-3'>
                  {environments.map((environment) => (
                    <li key={environment.id}>
                      <Link
                        href={
                          module.documents.length > 1
                            ? moduleHref(
                                project.slug,
                                `${module.id}/${key}`,
                                environment.key
                              )
                            : moduleHref(
                                project.slug,
                                module.id,
                                environment.key
                              )
                        }
                        className='adm-tile'
                      >
                        <EnvironmentName
                          name={environment.name}
                          isProtected={environment.isProtected}
                        />
                        <DocumentStatus
                          summary={documents.find(
                            (row) =>
                              row.environmentId === environment.id &&
                              row.module === module.id &&
                              row.key === key
                          )}
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </FormSection>
        ))}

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
