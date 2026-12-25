import { Notices } from '~/components/admin/projects/notices'
import { ConnectSite } from '~/components/admin/website/connect-site'
import { moduleHref } from '~/components/admin/shell/nav'
import { can } from '~/lib/permissions'
import { checkDelivery } from '~/server/delivery'
import { canStoreSecrets } from '~/server/secrets'
import { siteOrigin } from '~/server/sites'
import { DocumentsModulePage, ModuleNav, listSites } from '../documents-page'
import type { ModulePageProps } from '../pages'

const CONNECT = { segment: 'connect', label: 'Kết nối website' }

/** The website's own admin, which has all of its content, also what is not here */
function SiteAdminLine({ origin }: { origin: string }) {
  const href = `${origin}/admin`
  return (
    <p className='adm-help mb-6'>
      Toàn bộ nội dung website, cả tin tức và trang riêng, sửa được ở{' '}
      <a
        href={href}
        target='_blank'
        rel='noreferrer'
        className='adm-link break-words'
      >
        {href.replace(/^https?:\/\//, '')}
      </a>
      .
    </p>
  )
}

/** The documents of the website, and the page that ties a website to them */
export async function WebsiteModulePage(page: ModulePageProps) {
  const { admin, db, project, environment, module, segments } = page
  const sites = await listSites(page)
  const isConnect = segments.length === 1 && segments[0] === CONNECT.segment
  const origin =
    sites
      .map(({ config }) => siteOrigin(config.url ?? ''))
      .find((address) => address !== null) ?? null
  if (!isConnect) {
    const href = `${moduleHref(project.slug, module.id)}/${
      CONNECT.segment
    }?env=${encodeURIComponent(environment.key)}`
    return (
      <DocumentsModulePage {...page} extra={[CONNECT]}>
        {origin && <SiteAdminLine origin={origin} />}
        {sites.length === 0 && (
          <Notices
            items={[
              {
                text: `Chưa nối website nào với ${environment.name}, nên không website nào được báo khi bạn xuất bản. Website đọc chung cơ sở dữ liệu này tự đổi sau khoảng 10 phút, website khác thì chưa thấy gì.`,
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
