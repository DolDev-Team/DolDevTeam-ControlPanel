import { newVariableSchema } from '~/lib/variables'
import { variables } from '~/modules/variables/manifest'
import { projectRoute, respond } from '~/server/http'
import { createVariable, listVariables } from '~/server/repositories/variables'
import {
  CHANGE_VARIABLES,
  READ_VARIABLES,
  assertMayChange,
  assertModuleOn,
} from './access'

export const dynamic = 'force-dynamic'

/** Every variable of the project. A secret comes with its hint, never its value */
export const GET = projectRoute(
  { permission: READ_VARIABLES },
  async (context) => {
    assertModuleOn(context)
    return listVariables(context.db, context.project.id)
  }
)

export const POST = projectRoute(
  { permission: CHANGE_VARIABLES, schema: newVariableSchema, stepUp: true },
  async (context) => {
    assertMayChange(context)
    const { body, db, admin, project, audit } = context
    const variable = await createVariable(db, project.id, body, admin)
    await audit({
      action: 'variable.create',
      module: variables.id,
      environmentId: variable.environmentId,
      entityType: 'variable',
      entityId: variable.id,
      entityLabel: variable.name,
      after: { isSecret: variable.isSecret },
    })
    return respond(variable, { status: 201 })
  }
)
