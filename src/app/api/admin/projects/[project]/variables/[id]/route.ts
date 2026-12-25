import { stepUpSchema } from '~/lib/auth-schema'
import { changedFields } from '~/lib/objects'
import { variableUpdateSchema } from '~/lib/variables'
import { variables } from '~/modules/variables/manifest'
import { projectRoute, routeId } from '~/server/http'
import {
  deleteVariable,
  findVariable,
  updateVariable,
} from '~/server/repositories/variables'
import { CHANGE_VARIABLES, assertMayChange } from '../access'

export const dynamic = 'force-dynamic'

export const PATCH = projectRoute(
  { permission: CHANGE_VARIABLES, schema: variableUpdateSchema, stepUp: true },
  async (context) => {
    assertMayChange(context)
    const { params, body, db, admin, project, audit } = context
    const before = await findVariable(db, project.id, routeId(params))
    const { expectedUpdatedAt, ...changes } = body
    const variable = await updateVariable(db, before, changes, {
      actor: admin,
      expectedUpdatedAt,
    })
    const changed = changedFields(before, variable, ['name', 'isSecret'])
    await audit({
      action: 'variable.update',
      module: variables.id,
      environmentId: variable.environmentId,
      entityType: 'variable',
      entityId: variable.id,
      entityLabel: variable.name,
      before: changed.before,
      // That the value changed is worth knowing; what it is stays in its column
      after: { ...changed.after, valueReplaced: Boolean(changes.value) },
    })
    return variable
  }
)

export const DELETE = projectRoute(
  { permission: CHANGE_VARIABLES, schema: stepUpSchema, stepUp: true },
  async (context) => {
    assertMayChange(context)
    const { params, db, project, audit } = context
    const variable = await findVariable(db, project.id, routeId(params))
    await deleteVariable(db, project.id, variable.id)
    await audit({
      action: 'variable.delete',
      module: variables.id,
      environmentId: variable.environmentId,
      entityType: 'variable',
      entityId: variable.id,
      entityLabel: variable.name,
      before: { isSecret: variable.isSecret },
    })
    return { id: variable.id }
  }
)
