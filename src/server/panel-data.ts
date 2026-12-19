import 'server-only'
import type { ShellAccess, ShellProject } from '~/components/admin/shell/nav'
import { can } from '~/lib/permissions'
import { MODULES } from '~/modules/registry'
import type { ModuleManifest } from '~/modules/types'
import type { AdminSession } from './auth/session'
import { getDb, isDbError } from './db'
import { listEnvironments, listProjects } from './repositories/projects'
import type { Environment, Project } from './repositories/projects'

/** The modules a project has switched on and this person may open */
export function readableModules(
  { access }: Pick<AdminSession, 'access'>,
  project: Project
): ModuleManifest[] {
  return MODULES.filter(
    ({ id }) =>
      project.modules.includes(id) &&
      can(access, `${id}.read`, { projectId: project.id })
  )
}

/** Only the projects this person may see */
export function visibleProjects(
  { access }: Pick<AdminSession, 'access'>,
  projects: Project[]
): Project[] {
  return projects.filter(({ id }) =>
    can(access, 'project.read', { projectId: id })
  )
}

function toShellProject(
  admin: AdminSession,
  project: Project,
  environments: Environment[]
): ShellProject {
  return {
    slug: project.slug,
    name: project.name,
    iconUrl: project.iconUrl,
    isArchived: project.isArchived,
    environments: environments
      .filter(({ projectId }) => projectId === project.id)
      .map(({ key, name, isProtected }) => ({ key, name, isProtected })),
    modules: readableModules(admin, project).map(({ id, name, icon }) => ({
      id,
      name,
      icon,
    })),
  }
}

export interface ShellData {
  access: ShellAccess
  projects: ShellProject[]
}

/**
 * What the frame around every page draws. A database that does not answer leaves the
 * list empty rather than taking the frame down: the page inside says what is wrong.
 */
export async function loadShell(admin: AdminSession): Promise<ShellData> {
  let projects: ShellProject[] = []
  let canReadActivity = admin.isOwner
  try {
    const db = await getDb()
    const [all, environments] = await Promise.all([
      listProjects(db),
      listEnvironments(db),
    ])
    const visible = visibleProjects(admin, all)
    projects = visible.map((project) =>
      toShellProject(admin, project, environments)
    )
    canReadActivity ||= visible.some(({ id }) =>
      can(admin.access, 'audit.read', { projectId: id })
    )
  } catch (error) {
    if (!isDbError(error)) throw error
    // eslint-disable-next-line no-console
    console.warn(`Shell data not loaded: ${error.code}`)
  }
  return {
    access: {
      isOwner: admin.isOwner,
      canReadActivity,
      canCreateProjects: can(admin.access, 'project.create', {
        projectId: null,
      }),
    },
    projects,
  }
}
