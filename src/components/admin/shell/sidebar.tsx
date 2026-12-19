'use client'

import * as DialogPrimitive from '@radix-ui/react-dialog'
import { Menu as MenuIcon, X } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type { MouseEvent, ReactElement } from 'react'
import { ProjectIcon } from '~/components/admin/projects/project-icon'
import { Tooltip } from '~/components/admin/ui/tooltip'
import { BRAND } from '~/lib/brand'
import { NAV_ICONS } from './icons'
import { ADMIN_HOME, activeNavHref } from './nav'
import type { NavGroup, NavItem } from './nav'
import { useMediaQuery } from './navigate'

/** Matches the rail in admin.css. Touch stays on the drawer, whose labels need no hover */
const RAIL_QUERY =
  '(min-width: 768px) and (max-width: 1023.98px) and (pointer: fine)'
const DRAWER_LIMIT_QUERY =
  '(min-width: 768px) and (pointer: fine), (min-width: 1024px)'
const PENDING_TIMEOUT_MS = 8000

/** A click that opens a new tab or window leaves this page where it is */
function opensElsewhere(event: MouseEvent): boolean {
  return (
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  )
}

/**
 * Keeps the one pill on the active row, moved with transform so it glides. The
 * first placement does not animate, and until it lands the row paints its own
 * background, so server HTML is right before JavaScript runs.
 */
function useActivePill(activeHref: string | null) {
  const navRef = useRef<HTMLElement>(null)
  const pillRef = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const nav = navRef.current
    const pill = pillRef.current
    if (!nav || !pill) return undefined
    const place = () => {
      const row = nav.querySelector<HTMLElement>('[data-active="true"]')
      if (!row || row.offsetWidth === 0) {
        pill.style.opacity = '0'
        return
      }
      pill.style.opacity = '1'
      pill.style.width = `${row.offsetWidth}px`
      pill.style.height = `${row.offsetHeight}px`
      pill.style.transform = `translate(${row.offsetLeft}px, ${row.offsetTop}px)`
      if (!nav.dataset.pillReady) {
        // Commit the first position before transitions switch on
        void pill.offsetWidth
        nav.dataset.pillReady = 'true'
      }
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(nav)
    return () => observer.disconnect()
  }, [activeHref])

  return { navRef, pillRef }
}

interface RowProps {
  item: NavItem
  active: boolean
  current: boolean
  rail: boolean
  onClick: (event: MouseEvent<HTMLAnchorElement>, href: string) => void
}

/** One sidebar row. On the 64 px rail its label moves into a tooltip */
function NavRow({ item, active, current, rail, onClick }: RowProps) {
  const Icon = NAV_ICONS[item.icon]
  const link: ReactElement = (
    <Link
      href={`${item.href}${item.query ?? ''}`}
      className='adm-nav-link'
      data-active={active ? 'true' : undefined}
      aria-current={current ? 'page' : undefined}
      onClick={(event) => onClick(event, item.href)}
    >
      {item.project ? (
        <ProjectIcon name={item.project.name} iconUrl={item.project.iconUrl} />
      ) : (
        <Icon
          aria-hidden
          className='h-[18px] w-[18px] shrink-0'
          strokeWidth={1.75}
        />
      )}
      <span className='adm-nav-label'>{item.label}</span>
    </Link>
  )
  return (
    <li>
      {rail ? (
        <Tooltip content={item.label} side='right'>
          {link}
        </Tooltip>
      ) : (
        link
      )}
    </li>
  )
}

interface NavProps {
  groups: NavGroup[]
  /** The rail reads its labels from tooltips; the drawer always shows them */
  railable: boolean
  onNavigate?: () => void
}

/** The groups and rows, with the gliding pill. Shared by sidebar and drawer */
function SidebarNav({ groups, railable, onNavigate }: NavProps) {
  const pathname = usePathname()
  const baseId = useId()
  const isRailWidth = useMediaQuery(RAIL_QUERY)
  const rail = railable && isRailWidth
  const currentHref = activeNavHref(pathname, groups)

  // The pill moves on the click, before the server answers. Tied to the path it
  // was clicked on, so it falls away by itself once the route changes.
  const [pending, setPending] = useState<{ href: string; from: string } | null>(
    null
  )
  const activeHref =
    pending && pending.from === pathname ? pending.href : currentHref
  const { navRef, pillRef } = useActivePill(activeHref)

  useEffect(() => {
    if (!pending) return undefined
    const timer = setTimeout(() => setPending(null), PENDING_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [pending])

  const handleClick = useCallback(
    (event: MouseEvent<HTMLAnchorElement>, href: string) => {
      if (event.defaultPrevented || opensElsewhere(event)) return
      setPending({ href, from: pathname })
      onNavigate?.()
    },
    [onNavigate, pathname]
  )

  return (
    <nav ref={navRef} aria-label='Điều hướng quản trị' className='adm-nav'>
      <span ref={pillRef} aria-hidden className='adm-nav-pill' />
      {groups.map((group, index) => {
        const labelId = `${baseId}-group-${index}`
        return (
          <div
            key={group.label ?? index}
            role='group'
            aria-labelledby={group.label ? labelId : undefined}
            className='adm-nav-group'
          >
            {group.label && (
              <div
                id={labelId}
                title={group.label}
                className='adm-nav-group-label'
              >
                <span className='truncate'>{group.label}</span>
              </div>
            )}
            <ul className='adm-nav-list'>
              {group.items.map((item) => (
                <NavRow
                  key={item.href}
                  item={item}
                  active={item.href === activeHref}
                  current={item.href === currentHref}
                  rail={rail}
                  onClick={handleClick}
                />
              ))}
            </ul>
          </div>
        )
      })}
    </nav>
  )
}

/** The logo that leads back to the list of projects */
function SidebarLogo({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      href={ADMIN_HOME}
      className='adm-sidebar-logo'
      aria-label={`${BRAND.name}, về danh sách project`}
      onClick={onNavigate}
    >
      <Image
        src={BRAND.logo}
        width={28}
        height={28}
        alt=''
        loading='eager'
        className='h-[28px] w-[28px] shrink-0 rounded-lg'
      />
      <span className='adm-sidebar-name'>{BRAND.name}</span>
    </Link>
  )
}

/** The fixed column from md up: 64 px icon rail on md, 248 px with labels on lg */
export function Sidebar({ groups }: Pick<NavProps, 'groups'>) {
  return (
    <aside className='adm-sidebar'>
      <div className='adm-sidebar-head'>
        <SidebarLogo />
      </div>
      <div className='adm-sidebar-scroll'>
        <SidebarNav groups={groups} railable />
      </div>
    </aside>
  )
}

/**
 * The sidebar below md, as a Radix dialog: focus stays inside while it is open,
 * Escape closes it, and focus returns to the menu button afterwards.
 */
export function MobileNavDrawer({ groups }: Pick<NavProps, 'groups'>) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])

  useEffect(() => {
    const list = window.matchMedia(DRAWER_LIMIT_QUERY)
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setOpen(false)
    }
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }, [])

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger
        className='adm-topbar-icon adm-drawer-trigger'
        aria-label='Mở menu điều hướng'
      >
        <MenuIcon aria-hidden className='h-5 w-5' strokeWidth={1.75} />
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className='admin-portal adm-overlay' />
        <DialogPrimitive.Content
          className='admin-portal adm-drawer'
          aria-describedby={undefined}
        >
          <DialogPrimitive.Title className='sr-only'>
            Menu điều hướng
          </DialogPrimitive.Title>
          <div className='adm-sidebar-head'>
            <SidebarLogo onNavigate={close} />
            <DialogPrimitive.Close
              className='adm-topbar-icon'
              aria-label='Đóng menu'
            >
              <X aria-hidden className='h-5 w-5' strokeWidth={1.75} />
            </DialogPrimitive.Close>
          </div>
          <div className='adm-sidebar-scroll'>
            <SidebarNav groups={groups} railable={false} onNavigate={close} />
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
