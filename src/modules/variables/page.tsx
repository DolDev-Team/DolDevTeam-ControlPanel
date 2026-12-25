import { settingsHref } from '~/components/admin/shell/nav'
import { EmptyState } from '~/components/admin/ui/empty-state'
import { PageHeader } from '~/components/admin/ui/page-header'
import { VariablesScreen } from '~/components/admin/variables/variables-screen'
import { can } from '~/lib/permissions'
import { isDbError } from '~/server/db'
import { listVariables } from '~/server/repositories/variables'
import type { Variable } from '~/server/repositories/variables'
import { canStoreSecrets } from '~/server/secrets'
import type { ModulePageProps } from '../pages'

/** The project's variables, or null while the database has no table for them yet */
async function readVariables({
  db,
  project,
}: ModulePageProps): Promise<Variable[] | null> {
  try {
    return await listVariables(db, project.id)
  } catch (error) {
    if (isDbError(error) && error.code === 'missing_schema') return null
    throw error
  }
}

/** What each environment's builds are given. Secrets stay on the server */
export async function VariablesModulePage(page: ModulePageProps) {
  const { admin, project, environment, module } = page
  const variables = await readVariables(page)
  if (!variables) {
    return (
      <>
        <PageHeader title={module.name} description={module.description} />
        <EmptyState
          title='Cơ sở dữ liệu chưa có chỗ lưu biến'
          description='Hãy cập nhật cấu trúc dữ liệu ở trang Hệ thống, rồi mở lại trang này.'
        />
      </>
    )
  }
  return (
    <VariablesScreen
      title={module.name}
      description={module.description}
      slug={project.slug}
      environment={environment}
      variables={variables.filter(
        ({ environmentId }) =>
          environmentId === null || environmentId === environment.id
      )}
      canEdit={can(admin.access, `${module.id}.data`, {
        projectId: project.id,
        layer: 'base',
      })}
      canStoreSecrets={canStoreSecrets()}
      actorEmail={admin.email}
      keysHref={settingsHref(project.slug, 'keys')}
    />
  )
}
