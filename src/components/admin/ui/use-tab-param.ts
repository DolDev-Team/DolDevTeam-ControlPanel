'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { useCallback, useState } from 'react'

/**
 * history.state without the mark of Next.js. The router ignores a state that carries
 * it, and would put the address it still knows back at the next router.refresh().
 */
function ownHistoryState(): Record<string, unknown> {
  const state = { ...(window.history.state as Record<string, unknown> | null) }
  delete state.__NA
  return state
}

/**
 * The open tab, kept in the address as `?tab=`, so a reload or a shared link comes
 * back to it. replaceState alone: switching tabs reads nothing from the server and
 * adds nothing to the history. A link to another tab still works, since the address
 * is watched as well.
 */
export function useTabParam<T extends string>(
  tabs: readonly T[]
): [T, (tab: string) => void] {
  const pathname = usePathname()
  const wanted = useSearchParams().get('tab')
  const fromAddress = tabs.find((tab) => tab === wanted) ?? tabs[0]
  const [seen, setSeen] = useState(fromAddress)
  const [tab, setTab] = useState(fromAddress)
  if (seen !== fromAddress) {
    setSeen(fromAddress)
    setTab(fromAddress)
  }
  const select = useCallback(
    (next: string) => {
      const found = tabs.find((candidate) => candidate === next)
      if (!found) return
      setTab(found)
      window.history.replaceState(
        ownHistoryState(),
        '',
        found === tabs[0] ? pathname : `${pathname}?tab=${found}`
      )
    },
    [pathname, tabs]
  )
  return [tab, select]
}
