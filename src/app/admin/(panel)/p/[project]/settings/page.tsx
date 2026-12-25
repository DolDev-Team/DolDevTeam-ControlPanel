import { ProjectSettings } from '~/components/admin/projects/settings/project-settings'
import { settingsHref } from '~/components/admin/shell/nav'
import { can } from '~/lib/permissions'
import { MODULES } from '~/modules/registry'
import { variables } from '~/modules/variables/manifest'
import { requireProject } from '~/server/auth/guard'
import { listClientKeys } from '~/server/repositories/client-keys'
import { listConnectors } from '~/server/repositories/connectors'
import { canStoreSecrets } from '~/server/secrets'

export const metadata = { title: 'Cài đặt project' }

interface Props {
  params: Promise<{ project: string }>
}

/** Everyone who sees the project may look; each button follows its own permission */
export default async function ProjectSettingsPage({ params }: Props) {
  const { project: slug } = await params
  const { admin, db, project, platforms, environments } = await requireProject({
    slug,
    path: settingsHref(slug),
  })
  const [keys, connectors] = await Promise.all([
    listClientKeys(db, project.id),
    listConnectors(db, project.id),
  ])
  const may = (permission: string) =>
    can(admin.access, permission, { projectId: project.id })
  return (
    <ProjectSettings
      project={project}
      platforms={platforms}
      environments={environments}
      keys={keys}
      connectors={connectors}
      modules={MODULES.map(({ id, name, description }) => ({
        id,
        name,
        description,
      }))}
      can={{
        manage: may('project.manage'),
        keys: may('keys.manage'),
        serverKeys: can(admin.access, `${variables.id}.data`, {
          projectId: project.id,
          layer: 'base',
        }),
        connectors: may('connectors.manage'),
      }}
      isOwner={admin.isOwner}
      canStoreSecrets={canStoreSecrets()}
      actorEmail={admin.email}
    />
  )
}
