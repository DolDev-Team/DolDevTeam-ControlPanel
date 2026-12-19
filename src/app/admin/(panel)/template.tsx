import type { ReactNode } from 'react'
import { NavigationBoundary } from '~/components/admin/shell/navigation-boundary'

/** Remounts on every navigation, which replays the fade and arms the skeleton */
export default function PanelTemplate({ children }: { children: ReactNode }) {
  return <NavigationBoundary>{children}</NavigationBoundary>
}
