import 'server-only'
import type { AdminLoginViewProps } from '~/components/admin/login/login-view'
import { safeAdminPath } from '~/server/auth/session'
import type { DbErrorAdvice } from '~/server/db/errors'
import { migrationSql } from '~/server/db/migrations'
import type { ServerEnv } from '~/server/db/types'
import { SETUP_STEPS, STATIC_SETUP_STEPS, getSetupView } from '~/server/status'
import type { PanelStatus } from '~/server/status'

const OUTAGE_NOTICE =
  'Tạm thời không kết nối được cơ sở dữ liệu. Bạn vẫn có thể thử đăng nhập; nếu chưa được, hãy thử lại sau ít phút.'

const FIRST_LOGIN_NOTICE =
  'Chưa có ai dùng trang này. Đăng nhập bằng ADMIN_EMAIL và ADMIN_PASSWORD trong .env để tạo tài khoản chủ sở hữu đầu tiên.'

export const ADVICE_TEXT: Record<DbErrorAdvice, string> = {
  expose_public_schema:
    'Hãy bật schema public trong Data API settings của Supabase.',
  database_not_configured: 'Cơ sở dữ liệu chưa được cấu hình.',
}

/** A query value may be missing or repeated; only a single safe path survives */
export function resolveNextPath(next: string | string[] | undefined): string {
  return safeAdminPath(typeof next === 'string' ? next : null)
}

/** The SQL for this state: only what is pending, none where SQL cannot help */
function sqlFor(status: PanelStatus, production: boolean): string | null {
  if (production) return migrationSql()
  const { state, schemaVersion } = status
  if (state === 'missing_schema' || state === 'permission') {
    return migrationSql()
  }
  return state === 'schema_behind' ? migrationSql(schemaVersion ?? 0) : null
}

/**
 * Turns a status into the plain props of the login view. Everything that may differ
 * per state is dropped for production here, before it can reach any markup.
 */
export function buildLoginView(
  status: PanelStatus,
  nextPath: string,
  options: { production: boolean; env?: ServerEnv }
): AdminLoginViewProps {
  const { production } = options
  const view = getSetupView(status, options)
  if (view.screen === 'login') {
    let notice = null
    if (view.banner) {
      notice = view.state
        ? {
            tone: 'warning' as const,
            title: SETUP_STEPS[view.state].title,
            text: SETUP_STEPS[view.state].action,
          }
        : { tone: 'warning' as const, text: OUTAGE_NOTICE }
    } else if (view.state === 'no_admin') {
      notice = { tone: 'info' as const, text: FIRST_LOGIN_NOTICE }
    }
    return { screen: 'login', nextPath, notice }
  }
  return {
    screen: 'guide',
    production,
    state: view.state,
    step: view.state ? SETUP_STEPS[view.state] : null,
    missing: view.missing,
    envWarnings: view.envWarnings,
    showVercelNote: view.showVercelNote,
    advice: !production && status.advice ? ADVICE_TEXT[status.advice] : null,
    staticSteps: STATIC_SETUP_STEPS,
    sql: sqlFor(status, production),
  }
}
