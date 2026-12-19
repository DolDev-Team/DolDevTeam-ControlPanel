import { newOperatorSchema } from '~/lib/auth-schema'
import { generateOneTimePassword, hashPassword } from '~/server/auth/password'
import { toOperatorView } from '~/server/auth/session'
import { adminRoute, respond } from '~/server/http'
import { createOperator } from '~/server/repositories/operators'
import { assertAssignable, setAssignments } from '~/server/repositories/roles'
import { clearPanelStatusCache } from '~/server/status'

export const dynamic = 'force-dynamic'

/**
 * Creates an account with a password that is shown here once and never stored or
 * logged. Its holder has to replace it at first login.
 */
export const POST = adminRoute(
  { access: 'owner', schema: newOperatorSchema, stepUp: true },
  async ({ body, db, admin, audit }) => {
    // An owner may do everything, so roles on top would only mislead
    const assignments = body.isOwner ? [] : body.assignments
    await assertAssignable(db, assignments)
    const oneTimePassword = generateOneTimePassword()
    const user = await createOperator(db, {
      email: body.email,
      name: body.name,
      isOwner: body.isOwner,
      passwordHash: await hashPassword(oneTimePassword),
      mustChangePassword: true,
    })
    await setAssignments(db, user.id, assignments, admin)
    clearPanelStatusCache()
    await audit({
      action: 'operator.create',
      entityType: 'operator',
      entityId: user.id,
      entityLabel: user.name,
      after: { isOwner: user.isOwner, assignments },
    })
    return respond(
      { user: toOperatorView(user), oneTimePassword },
      { status: 201 }
    )
  }
)
