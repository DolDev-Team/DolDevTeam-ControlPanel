'use client'

import { Suspense, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { SkeletonPage } from '~/components/admin/ui/skeleton'

/** Set once the first page has hydrated; a full page load resets it */
let hasHydrated = false

/**
 * The skeleton for moving between pages, and the content fade. This replaces
 * (panel)/loading.tsx on purpose: a loading.tsx wraps the page in Suspense during
 * server rendering too, so the page's guard runs after the 200 has gone out, and
 * signed out answers 200 with a meta refresh instead of 307, a wrong address 200
 * instead of 404 (measured on 16.4.5). Rendering the boundary only after hydration
 * keeps those answers honest. The template remounts per navigation, and a new
 * Suspense shows its fallback even inside the router's transition.
 */
export function NavigationBoundary({ children }: { children: ReactNode }) {
  const [afterHydration] = useState(() => hasHydrated)

  useEffect(() => {
    hasHydrated = true
  }, [])

  const content = <div className='adm-content-fade'>{children}</div>
  return afterHydration ? (
    <Suspense fallback={<SkeletonPage />}>{content}</Suspense>
  ) : (
    content
  )
}
