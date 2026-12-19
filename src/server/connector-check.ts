import 'server-only'
import { connectorType } from '~/lib/connectors'
import { appBackend, appFetch, isAppBackendError } from './app-backend/client'
import type { Database } from './db/types'
import { contentAddresses } from './delivery'
import { readConnectorSecret } from './repositories/connectors'
import type { Connector } from './repositories/connectors'
import { checkSite } from './sites'

export interface CheckResult {
  ok: boolean
  /** One sentence for the person who pressed the button. Never holds a value */
  message: string
}

const fail = (message: string): CheckResult => ({ ok: false, message })

/** Asks the app's Supabase project for one user, which only a Secret key may do */
async function checkSupabase(url: string, key: string): Promise<CheckResult> {
  try {
    await appFetch(appBackend(url, key), '/auth/v1/admin/users', {
      query: { page: '1', per_page: '1' },
    })
    return { ok: true, message: 'Kết nối hoạt động.' }
  } catch (error) {
    if (!isAppBackendError(error)) throw error
    return fail(`${error.message}.`)
  }
}

/** Whether the service accepts the stored secret */
export async function checkConnector(
  db: Database,
  connector: Connector
): Promise<CheckResult> {
  if (!connectorType(connector.type)?.canTest) {
    return fail('Loại kết nối này không kiểm tra được từ đây.')
  }
  if (connector.secretHint === null) return fail('Kết nối chưa có khoá.')
  const secret = await readConnectorSecret(db, connector.id)
  if (secret === null) {
    return fail(
      'Không giải mã được khoá đã lưu: APP_ENCRYPTION_KEY đã đổi. Hãy nhập lại khoá.'
    )
  }
  const url = connector.config.url ?? ''
  return connector.type === 'website'
    ? checkSite(url, secret, await contentAddresses(db, connector))
    : checkSupabase(url, secret)
}
