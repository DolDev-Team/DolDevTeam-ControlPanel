import 'server-only'
import type { Database } from '../db/types'
import { ApiError } from '../http'
import {
  projectRefOf,
  requireManagementToken,
  runSql,
} from '../supabase-management'
import { checkAppKey } from './client'
import type { AppBackend } from './client'

/**
 * What runs SQL this panel wrote in the database of an app. The token of the account
 * reaches every project of the team, while a connection points wherever the person who
 * manages it says. So the connection first proves it holds the Secret key of that very
 * project: nobody gets further with the token than with their own key.
 */
export async function openAppSql(
  db: Database,
  backend: AppBackend
): Promise<(sql: string) => Promise<void>> {
  const ref = projectRefOf(backend.url)
  if (!ref) {
    throw new ApiError(
      409,
      'not_hosted',
      'Kết nối của app không trỏ tới một project *.supabase.co. Hãy sao chép SQL rồi chạy trong SQL Editor.'
    )
  }
  const token = await requireManagementToken(db)
  await checkAppKey(backend)
  return async (sql) => {
    await runSql(token, ref, sql)
  }
}
