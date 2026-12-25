import 'server-only'
import type { AdminSession } from '~/server/auth/session'
import type { Database } from '~/server/db'
import { ApiError } from '~/server/http'
import type { RouteContext } from '~/server/http'
import { saveSetting } from '~/server/repositories/settings'
import { afterSchemaReload, panelProjectRef } from '~/server/status'
import {
  ACCESS_TOKEN_SETTING,
  isManagementError,
  listManagedProjects,
} from '~/server/supabase-management'

/** What the token routes share: checking a pasted token, and keeping it */

const TOKEN_FAULTS = ['auth', 'permission', 'not_found']

/** A refusal shown at the box the token was typed in */
function tokenFieldError(code: string, message: string): ApiError {
  return new ApiError(422, code, message, {
    fieldErrors: { accessToken: [message] },
  })
}

/** Runs a call made with a pasted token, so a fault of that token names its box */
export async function withPastedToken<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (isManagementError(error) && TOKEN_FAULTS.includes(error.code)) {
      throw tokenFieldError(error.code, error.message)
    }
    throw error
  }
}

/**
 * Refuses a token that does not work or belongs to another account. A panel whose
 * project Supabase does not host has nothing to look for: the token then only has to
 * work, for connecting the apps.
 */
export async function checkAccessToken(token: string): Promise<void> {
  const projects = await withPastedToken(() => listManagedProjects(token))
  const ref = panelProjectRef()
  if (ref && !projects.some((project) => project.ref === ref)) {
    throw tokenFieldError(
      'wrong_account',
      `Token này không thấy project ${ref} của trang quản trị. Hãy tạo token bằng tài khoản quản lý project đó, với quyền Projects (account-wide) Read only.`
    )
  }
}

/** Keeps a token, encrypted. The log says that it was saved, and nothing of it */
export async function keepAccessToken(
  db: Database,
  token: string,
  admin: AdminSession,
  audit: RouteContext<'owner', unknown>['audit']
): Promise<void> {
  await afterSchemaReload(() =>
    saveSetting(db, ACCESS_TOKEN_SETTING, { secret: token }, admin)
  )
  await audit({
    action: 'system.token_save',
    entityType: 'setting',
    entityId: ACCESS_TOKEN_SETTING,
  })
}
