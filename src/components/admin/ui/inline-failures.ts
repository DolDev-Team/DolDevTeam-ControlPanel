import { AdminApiError, errorMessage } from './admin-fetch'

/**
 * Makes a refusal show inside the dialog or section that asked, instead of as a
 * passing toast: self-demote, last owner, a lock or a lost connection are answers
 * people have to read. A conflict and errors on a field keep their usual path.
 */
export function asInlineFailure(error: unknown): unknown {
  const handled =
    error instanceof AdminApiError &&
    (error.code === 'conflict' || error.fieldErrors !== undefined)
  if (handled) return error
  const status = error instanceof AdminApiError ? error.status : 0
  const code = error instanceof AdminApiError ? error.code : 'unknown'
  const message = errorMessage(error)
  return new AdminApiError(status, code, message, {
    fieldErrors: { root: [message] },
  })
}
