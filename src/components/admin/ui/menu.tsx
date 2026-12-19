'use client'

import * as RadixMenu from '@radix-ui/react-dropdown-menu'
import { ExternalLink } from 'lucide-react'
import Link from 'next/link'
import { ReactNode } from 'react'
import { cn } from '~/lib/utils'
import { suppressFocusTooltip } from './tooltip'

export type MenuEntry =
  | {
      label: string
      onSelect?: () => void
      href?: string
      tone?: 'danger'
      disabled?: boolean
      /** Drawn before the label */
      icon?: ReactNode
    }
  | 'separator'

export interface MenuProps {
  /** A Button or IconButton */
  trigger: ReactNode
  items: MenuEntry[]
  align?: 'start' | 'end'
  /** Fixed text above the items, such as who is signed in */
  header?: ReactNode
}

/** Panel pages stay in the tab; anything else opens a new one */
function opensInPlace(href: string): boolean {
  return href === '/admin' || href.startsWith('/admin/')
}

/**
 * Dropdown menu. Non-modal, so an item can open a dialog without the two
 * fighting over pointer events and focus.
 */
export function Menu({ trigger, items, align = 'end', header }: MenuProps) {
  return (
    <RadixMenu.Root modal={false}>
      <RadixMenu.Trigger asChild>{trigger}</RadixMenu.Trigger>
      <RadixMenu.Portal>
        <RadixMenu.Content
          align={align}
          sideOffset={4}
          collisionPadding={8}
          onCloseAutoFocus={suppressFocusTooltip}
          className='admin-portal adm-popover'
        >
          {header && (
            <>
              <div className='max-w-[260px] px-[10px] py-2'>{header}</div>
              <RadixMenu.Separator className='adm-menu-separator' />
            </>
          )}
          {items.map((item, index) => {
            if (item === 'separator') {
              return (
                <RadixMenu.Separator
                  key={`separator-${index}`}
                  className='adm-menu-separator'
                />
              )
            }
            const className = cn(
              'adm-option',
              item.tone === 'danger' && 'adm-option--danger'
            )
            if (item.href) {
              return (
                <RadixMenu.Item
                  key={item.label}
                  asChild
                  disabled={item.disabled}
                  onSelect={item.onSelect}
                  className={className}
                >
                  {opensInPlace(item.href) ? (
                    <Link href={item.href}>
                      {item.icon}
                      <span className='min-w-0 truncate'>{item.label}</span>
                    </Link>
                  ) : (
                    <a href={item.href} target='_blank' rel='noopener'>
                      <span className='flex-1'>{item.label}</span>
                      <ExternalLink aria-hidden='true' />
                      <span className='sr-only'> (mở tab mới)</span>
                    </a>
                  )}
                </RadixMenu.Item>
              )
            }
            return (
              <RadixMenu.Item
                key={item.label}
                disabled={item.disabled}
                onSelect={item.onSelect}
                className={className}
              >
                {item.icon}
                {item.label}
              </RadixMenu.Item>
            )
          })}
        </RadixMenu.Content>
      </RadixMenu.Portal>
    </RadixMenu.Root>
  )
}
