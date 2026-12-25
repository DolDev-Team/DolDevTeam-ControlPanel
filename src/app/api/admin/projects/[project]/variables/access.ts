import { variables } from '~/modules/variables/manifest'
import { notFoundError } from '~/server/http'
import type { ProjectContext } from '~/server/http'

export const READ_VARIABLES = `${variables.id}.read`
export const CHANGE_VARIABLES = `${variables.id}.data`

/** A module the project has switched off does not exist, as on its own page */
export function assertModuleOn({
  project,
}: Pick<ProjectContext<unknown>, 'project'>): void {
  if (!project.modules.includes(variables.id)) throw notFoundError()
}

/**
 * What every change needs. A variable serves all platforms of the project, so a role that
 * covers only some of them may look but not change anything.
 */
export function assertMayChange(
  context: Pick<ProjectContext<unknown>, 'project' | 'requireLayers'>
): void {
  assertModuleOn(context)
  context.requireLayers(['base'])
}
