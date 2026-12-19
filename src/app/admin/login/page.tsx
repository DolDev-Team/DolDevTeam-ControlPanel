import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { AdminLoginView } from '~/components/admin/login/login-view'
import { getCurrentAdmin } from '~/server/auth/guard'
import { isProduction } from '~/server/env'
import { getPanelStatus } from '~/server/status'
import { buildLoginView, resolveNextPath } from './login-data'

export const metadata: Metadata = {
  title: 'Đăng nhập',
}

/**
 * The one page open to everyone. Someone already signed in goes on to where they were
 * heading. The check behind the view is cached for 10 seconds.
 */
export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>
}) {
  const { next } = await searchParams
  const nextPath = resolveNextPath(next)
  if (await getCurrentAdmin()) redirect(nextPath)
  const view = buildLoginView(await getPanelStatus(), nextPath, {
    production: isProduction(),
  })
  return view.screen === 'login' ? (
    <AdminLoginView {...view} signedOut={next !== undefined} />
  ) : (
    <AdminLoginView {...view} />
  )
}
