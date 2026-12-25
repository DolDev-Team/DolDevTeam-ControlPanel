import { notFound } from 'next/navigation'
import { NewProjectWizard } from '~/components/admin/projects/new-project'
import { NEW_PROJECT_HREF } from '~/components/admin/shell/nav'
import { can } from '~/lib/permissions'
import { MODULES } from '~/modules/registry'
import { requireAdmin } from '~/server/auth/guard'
import { canStoreSecrets } from '~/server/secrets'

export const metadata = { title: 'Thêm project' }

export default async function NewProjectPage() {
  const { access, email } = await requireAdmin({ path: NEW_PROJECT_HREF })
  if (!can(access, 'project.create', { projectId: null })) notFound()
  return (
    <NewProjectWizard
      modules={MODULES.map(({ id, name, description }) => ({
        id,
        name,
        description,
      }))}
      canConnect={can(access, 'connectors.manage', { projectId: null })}
      canStoreSecrets={canStoreSecrets()}
      actorEmail={email}
    />
  )
}
