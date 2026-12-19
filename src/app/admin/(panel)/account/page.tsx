import { notFound } from 'next/navigation'
import { AccountAdmin } from '~/components/admin/account/account-admin'
import { ACCOUNT_PATH, requireAdmin } from '~/server/auth/guard'
import { toOperatorView } from '~/server/auth/session'
import { getDb } from '~/server/db'
import { findOperator } from '~/server/repositories/operators'

export const metadata = { title: 'Tài khoản' }

/** Own name and password; the one page a temporary password can reach */
export default async function AccountPage() {
  const admin = await requireAdmin({ path: ACCOUNT_PATH })
  const user = await findOperator(await getDb(), admin.id)
  if (!user) notFound()
  return (
    <AccountAdmin user={toOperatorView(user)} roleNames={admin.roleNames} />
  )
}
