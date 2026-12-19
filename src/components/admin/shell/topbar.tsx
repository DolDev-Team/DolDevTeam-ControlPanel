'use client'

import { ChevronRight, Search } from 'lucide-react'
import { usePathname } from 'next/navigation'
import { useSyncExternalStore } from 'react'
import { shortcutLabel } from '~/components/admin/ui/shortcut'
import type { AdminSession } from '~/server/auth/session'
import { pageLabel } from './nav'
import type {
  Location,
  NavGroup,
  ShellAccess,
  ShellEnvironment,
  ShellProject,
} from './nav'
import { MobileNavDrawer } from './sidebar'
import { EnvironmentSwitcher, ProjectSwitcher } from './switchers'
import { UserMenu } from './user-menu'

/** Nothing ever changes it after hydration, so there is nothing to subscribe to */
const subscribeNever = () => () => undefined

/** ⌘K or Ctrl+K, known only in the browser, so hydration stays clean */
function usePaletteShortcutLabel(): string {
  return useSyncExternalStore(
    subscribeNever,
    () => shortcutLabel('K'),
    () => ''
  )
}

interface TopbarProps {
  admin: AdminSession
  access: ShellAccess
  projects: ShellProject[]
  groups: NavGroup[]
  location: Location | null
  /** The environment on screen; only a module's pages have one */
  environment: ShellEnvironment | null
  onOpenPalette: () => void
}

/** Menu button on small screens, where you are, search and the user menu */
export function Topbar({
  admin,
  access,
  projects,
  groups,
  location,
  environment,
  onOpenPalette,
}: TopbarProps) {
  const pathname = usePathname()
  const shortcut = usePaletteShortcutLabel()
  const label = pageLabel(pathname, groups)

  return (
    <header className='adm-topbar'>
      <MobileNavDrawer groups={groups} />
      <div className='flex min-w-0 flex-1 items-center gap-1.5'>
        {location && (
          <ProjectSwitcher
            current={location.project}
            projects={projects}
            canCreate={access.canCreateProjects}
          />
        )}
        {location && environment && (
          <EnvironmentSwitcher
            current={environment}
            environments={location.project.environments}
            pathname={pathname}
          />
        )}
        {location && label && (
          <ChevronRight
            aria-hidden
            className='hidden h-3.5 w-3.5 shrink-0 text-muted-foreground lg:block'
            strokeWidth={1.75}
          />
        )}
        {label && (
          <span
            className={
              location
                ? 'hidden min-w-0 truncate text-[13px] font-medium leading-5 lg:block'
                : 'min-w-0 truncate text-[13px] font-medium leading-5'
            }
          >
            {label}
          </span>
        )}
      </div>
      <div className='flex shrink-0 items-center gap-1 md:gap-2'>
        <button
          type='button'
          className='adm-palette-trigger'
          aria-haspopup='dialog'
          aria-label='Tìm nhanh'
          aria-keyshortcuts='Meta+K Control+K'
          onClick={onOpenPalette}
        >
          <Search
            aria-hidden
            className='h-[16px] w-[16px] shrink-0 md:text-muted-foreground'
            strokeWidth={1.75}
          />
          <span className='adm-palette-trigger-label'>Tìm nhanh…</span>
          <kbd className='adm-palette-trigger-kbd'>{shortcut}</kbd>
        </button>
        <UserMenu admin={admin} />
      </div>
    </header>
  )
}
