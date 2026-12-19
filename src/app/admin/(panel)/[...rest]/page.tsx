import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { requireAdmin } from '~/server/auth/guard'

export const metadata: Metadata = {
  title: 'Không tìm thấy trang',
}

interface Props {
  params: Promise<{ rest: string[] }>
}

/**
 * Any other address under /admin. The guard comes first: signed out, a wrong
 * address goes to the login page like a right one, so nothing can be probed.
 */
export default async function UnknownAdminPage({ params }: Props) {
  await requireAdmin({ path: `/admin/${(await params).rest.join('/')}` })
  notFound()
}
