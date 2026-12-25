import {
  ENV_TEXT_MAX,
  importVariablesSchema,
  parseEnvText,
} from '~/lib/variables'
import { variables } from '~/modules/variables/manifest'
import { ApiError, projectRoute } from '~/server/http'
import { importVariables } from '~/server/repositories/variables'
import { CHANGE_VARIABLES, assertMayChange } from '../access'

export const dynamic = 'force-dynamic'

/** A refusal shown under the box the text was pasted in */
function badText(message: string): ApiError {
  return new ApiError(422, 'validation', message, {
    fieldErrors: { text: [message] },
  })
}

/** Saves pasted `.env` text, all of it or none: a line it cannot read stops everything */
export const POST = projectRoute(
  {
    permission: CHANGE_VARIABLES,
    schema: importVariablesSchema,
    stepUp: true,
    maxBody: 4 * ENV_TEXT_MAX,
  },
  async (context) => {
    assertMayChange(context)
    const { body, db, admin, project, audit } = context
    const { entries, problems } = parseEnvText(body.text)
    if (problems.length > 0) {
      const [{ line, message }] = problems
      throw badText(`Dòng ${line}: ${message}`)
    }
    if (entries.length === 0) throw badText('Không có biến nào trong đoạn này')
    const result = await importVariables(
      db,
      project.id,
      body.environmentId,
      entries,
      { isSecret: body.isSecret, actor: admin }
    )
    if (result.added.length + result.changed.length > 0) {
      await audit({
        action: 'variable.import',
        module: variables.id,
        environmentId: body.environmentId,
        entityType: 'variable',
        after: { added: result.added, changed: result.changed },
      })
    }
    return result
  }
)
