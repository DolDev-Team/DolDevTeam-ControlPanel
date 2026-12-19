import { Notices } from '~/components/admin/projects/notices'
import { ConnectSite } from '~/components/admin/website/connect-site'
import { moduleHref } from '~/components/admin/shell/nav'
import { can } from '~/lib/permissions'
import { checkDelivery } from '~/server/delivery'
import { canStoreSecrets } from '~/server/secrets'
import { DocumentsModulePage, ModuleNav, listSites } from '../documents-page'
import type { ModulePageProps } from '../pages'

const CONNECT = { segment: 'connect', label: 'Kết nối website' }

/** The documents of the website, and the page that ties a website to them */
export async function WebsiteModulePage(page: ModulePageProps) {
  const { admin, db, project, environment, module, segments } = page
  const sites = await listSites(page)
  const isConnect = segments.length === 1 && segments[0] === CONNECT.segment
  if (!isConnect) {
    const href = `${moduleHref(project.slug, module.id)}/${
      CONNECT.segment
    }?env=${encodeURIComponent(environment.key)}`
    return (
      <DocumentsModulePage {...page} extra={[CONNECT]}>
        {sites.length === 0 && (
          <Notices
            items={[
              {
                text: `Chưa có website nào đọc nội dung của ${environment.name}. Những gì bạn xuất bản ở đây chưa hiện ra ở đâu cả.`,
                href,
                action: 'Kết nối website',
              },
            ]}
          />
        )}
      </DocumentsModulePage>
    )
  }
  const { addresses } = await checkDelivery(db, project, environment)
  return (
    <>
      <ModuleNav {...page} current={CONNECT.segment} extra={[CONNECT]} />
      <ConnectSite
        key={environment.id}
        projectSlug={project.slug}
        environment={{
          id: environment.id,
          key: environment.key,
          name: environment.name,
        }}
        sites={sites}
        contentUrl={addresses[0] ?? null}
        canManage={can(admin.access, 'connectors.manage', {
          projectId: project.id,
        })}
        canStoreSecrets={canStoreSecrets()}
      />
    </>
  )
}
