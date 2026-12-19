import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AppProblem } from '~/components/admin/app-backend/app-problem'
import { DeclarationImport } from '~/components/admin/app-backend/declaration-import'
import { ConfigEditor } from '~/components/admin/custom-config/config-editor'
import { environmentApi, settingsHref } from '~/components/admin/shell/nav'
import { Button } from '~/components/admin/ui/button'
import { Card } from '~/components/admin/ui/card'
import { EmptyState } from '~/components/admin/ui/empty-state'
import { PageHeader } from '~/components/admin/ui/page-header'
import type { AppConfig } from '~/lib/app-config'
import { can } from '~/lib/permissions'
import { listVersions } from '~/server/app-backend/configs'
import { attempt, openAppBackend } from '~/server/app-backend/connection'
import { declaredConfigs } from '~/server/app-backend/declared'
import {
  DocumentsModulePage,
  ModuleNav,
  modulePageHref,
} from '../documents-page'
import type { ModulePageProps } from '../pages'
import { schemasDocument } from './manifest'
import { CONFIG_TEMPLATES } from './templates'

/** Before the code of a configuration, so none can take the place of a document */
const VALUES = 'values'

const may = (
  { admin, project, module }: ModulePageProps,
  action: 'write' | 'publish'
) =>
  can(admin.access, `${module.id}.${action}`, {
    projectId: project.id,
    layer: 'base',
  })

async function ConfigPage(page: ModulePageProps & { config: AppConfig }) {
  const { admin, db, project, environment, module, config } = page
  const { value: versions, problem } = await attempt(
    openAppBackend(db, project.id, environment.id).then((backend) =>
      listVersions(backend, config)
    )
  )
  if (problem) {
    return (
      <>
        <PageHeader title={config.label} description={config.description} />
        <AppProblem
          {...problem}
          connectorsHref={settingsHref(project.slug, 'connectors')}
          declareHref={
            may(page, 'write')
              ? modulePageHref(page, schemasDocument.key)
              : undefined
          }
        />
      </>
    )
  }
  return (
    <ConfigEditor
      // A new version is a new starting point for every box
      key={`${environment.id}/${config.id}/${versions[0]?.version ?? ''}`}
      config={config}
      versions={versions}
      path={`${environmentApi(project.slug, environment.key)}/${module.id}/${
        config.key
      }`}
      environment={environment.name}
      actorEmail={admin.email}
      canPublish={may(page, 'publish')}
    />
  )
}

/** One configuration the app reads from its own database, or how they are declared */
export async function CustomConfigModulePage(page: ModulePageProps) {
  const { segments, db, project, environment, module } = page
  const configs = await declaredConfigs(db, {
    projectId: project.id,
    environmentId: environment.id,
  })
  const links = configs.map(({ key, label }) => ({
    segment: `${VALUES}/${key}`,
    label,
  }))
  if (segments[0] === schemasDocument.key) {
    return (
      <DocumentsModulePage {...page} before={links}>
        {may(page, 'write') && (
          <DeclarationImport
            moduleId={module.id}
            documentKey={schemasDocument.key}
            listKey='configs'
            nameKey='key'
            noun='cấu hình'
            api={environmentApi(project.slug, environment.key)}
            templates={CONFIG_TEMPLATES.map(
              ({ configs: rows, ...template }) => ({
                ...template,
                rows,
              })
            )}
            readPath={null}
          />
        )}
      </DocumentsModulePage>
    )
  }
  const isFirst = segments.length === 0
  const config =
    segments.length === 2 && segments[0] === VALUES
      ? configs.find(({ key }) => key === segments[1])
      : isFirst
      ? configs[0]
      : undefined
  if (!config && !isFirst) notFound()
  return (
    <>
      <ModuleNav
        {...page}
        current={config ? `${VALUES}/${config.key}` : ''}
        before={links}
      />
      {config ? (
        <ConfigPage {...page} config={config} />
      ) : (
        <>
          <PageHeader title={module.name} description={module.description} />
          <Card padded={false}>
            <EmptyState
              title='Chưa khai báo cấu hình nào'
              description='Dùng khi app đã đọc cấu hình từ một bảng của chính nó. App chưa có bảng như vậy thì dùng Cấu hình từ xa.'
              action={
                may(page, 'write') && (
                  <Button asChild variant='primary'>
                    <Link href={modulePageHref(page, schemasDocument.key)}>
                      Khai báo cấu hình
                    </Link>
                  </Button>
                )
              }
            />
          </Card>
        </>
      )}
    </>
  )
}
