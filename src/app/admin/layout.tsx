import type { Metadata } from 'next'
import { ReactNode } from 'react'
import { Toaster } from '~/components/admin/ui/toaster'
import { BRAND } from '~/lib/brand'
import '~/styles/admin.css'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: {
    default: BRAND.name,
    template: `%s | ${BRAND.name}`,
  },
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false },
  },
}

/** Root of every admin route: tokens, type, toasts. Auth lives in (panel). */
export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <div className='admin-root'>
      {children}
      <Toaster />
    </div>
  )
}
