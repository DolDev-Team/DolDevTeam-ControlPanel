'use client'

import { usePathname, useSearchParams } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { MigrationBanner } from '~/components/admin/system/migration-banner'
import { ReloginProvider } from '~/components/admin/ui/relogin-dialog'
import { isMac } from '~/components/admin/ui/shortcut'
import { toast } from '~/components/admin/ui/toaster'
import { wouldLeavePage } from '~/components/admin/ui/use-dirty-guard'
import type { AdminSession } from '~/server/auth/session'
import type { MigrateAccess } from '~/server/status'
import { CommandPalette } from './command-palette'
import { buildNav, locate, pickEnvironment } from './nav'
import type { ShellAccess, ShellProject } from './nav'
import { buildPaletteEntries } from './palette'
import { Sidebar } from './sidebar'
import { Topbar } from './topbar'

export interface AdminShellProps {
  admin: AdminSession
  access: ShellAccess
  /** Every project this person may see */
  projects: ShellProject[]
  schemaBehind: boolean
  /** The SQL that catches the database up. The layout passes it to owners only */
  pendingSql?: string
  /** How that SQL can run from here. null when only a person can run it */
  migrateAccess?: MigrateAccess | null
  children: ReactNode
}

/** Whether some other dialog already holds the keyboard */
function anotherDialogIsOpen(): boolean {
  return (
    document.querySelector('[role="dialog"], [role="alertdialog"]') !== null
  )
}

/**
 * Keeps a link inside the admin from swapping the page for the browser's own error
 * when there is no network. In the capture phase, so next/link never sees the click.
 */
function useOfflineLinks(): void {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || navigator.onLine) return
      const anchor =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>('a[href]')
          : null
      if (!anchor || anchor.origin !== window.location.origin) return
      const stays = !wouldLeavePage(
        {
          href: anchor.href,
          target: anchor.target,
          download: anchor.hasAttribute('download'),
          button: event.button,
          metaKey: event.metaKey,
          ctrlKey: event.ctrlKey,
          shiftKey: event.shiftKey,
          altKey: event.altKey,
        },
        window.location.href
      )
      if (stays) return
      event.preventDefault()
      event.stopPropagation()
      toast({
        title: 'Không có mạng, trang hiện tại vẫn giữ nguyên.',
        tone: 'danger',
      })
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])
}

/**
 * The frame around every panel page: sidebar, topbar, palette and banner. The
 * re-login provider sits outside the page so a form stays mounted while someone
 * signs back in. The document scrolls, not a pane, so sticky bars and mobile
 * browser chrome behave normally.
 */
export function AdminShell({
  admin,
  access,
  projects,
  schemaBehind,
  pendingSql,
  migrateAccess = null,
  children,
}: AdminShellProps) {
  const mainRef = useRef<HTMLElement>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const pathname = usePathname()
  const wantedEnvironment = useSearchParams().get('env')
  const location = useMemo(
    () => locate(pathname, projects),
    [pathname, projects]
  )
  const environment = location?.module
    ? pickEnvironment(location.project.environments, wantedEnvironment) ?? null
    : null
  const environmentKey = environment?.key ?? null
  const groups = useMemo(
    () => buildNav(pathname, projects, access, environmentKey),
    [access, environmentKey, pathname, projects]
  )
  const palette = useMemo(
    () => buildPaletteEntries(pathname, projects, access, environmentKey),
    [access, environmentKey, pathname, projects]
  )
  useOfflineLinks()

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Browser autofill sends keydown events that carry no key at all
      if (event.isComposing || (event.key !== 'k' && event.key !== 'K')) return
      if (admin.mustChangePassword) return
      if (event.shiftKey || event.altKey) return
      if (!(isMac() ? event.metaKey : event.ctrlKey)) return
      event.preventDefault()
      setPaletteOpen((open) => {
        if (open) return false
        return anotherDialogIsOpen() ? open : true
      })
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [admin.mustChangePassword])

  return (
    <ReloginProvider email={admin.email}>
      <div
        className='adm-shell'
        data-must-change={admin.mustChangePassword || undefined}
      >
        <a href='#adm-main' className='adm-skip-link'>
          Bỏ qua đến nội dung
        </a>
        <Sidebar groups={groups} />
        <div className='adm-shell-column'>
          <Topbar
            admin={admin}
            access={access}
            projects={projects}
            groups={groups}
            location={location}
            environment={environment}
            onOpenPalette={() => setPaletteOpen(true)}
          />
          {schemaBehind && (
            <MigrationBanner
              pendingSql={pendingSql}
              access={migrateAccess}
              email={admin.email}
            />
          )}
          <main ref={mainRef} id='adm-main' tabIndex={-1} className='adm-main'>
            {children}
          </main>
        </div>
      </div>
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        entries={palette}
        mainRef={mainRef}
      />
    </ReloginProvider>
  )
}
