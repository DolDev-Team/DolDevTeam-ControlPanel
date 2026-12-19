'use client'

import * as RadixTabs from '@radix-ui/react-tabs'
import { createContext, ReactNode, useContext, useEffect, useRef } from 'react'
import { cn } from '~/lib/utils'

export interface TabItem {
  value: string
  label: ReactNode
  errorCount?: number
}

export interface TabsProps {
  value: string
  onValueChange: (v: string) => void
  items: TabItem[]
  children: ReactNode
  'aria-label'?: string
  className?: string
}

const ActiveTabContext = createContext<string | null>(null)

/** In the HTML standard, not yet in TypeScript's DOM types */
const NO_RING: FocusOptions & { focusVisible: boolean } = {
  focusVisible: false,
}

/** Underlined tabs with error-count badges; scrolls sideways on small screens */
export function Tabs({
  value,
  onValueChange,
  items,
  children,
  'aria-label': ariaLabel,
  className,
}: TabsProps) {
  const listRef = useRef<HTMLDivElement>(null)

  // Only sideways: a switch to a tab with errors must not jump the page
  useEffect(() => {
    const list = listRef.current
    const tab = list?.querySelector<HTMLElement>('[data-state="active"]')
    if (!list || !tab) return
    const left = tab.offsetLeft - list.offsetLeft
    if (left < list.scrollLeft) list.scrollLeft = left
    else if (left + tab.offsetWidth > list.scrollLeft + list.clientWidth) {
      list.scrollLeft = left + tab.offsetWidth - list.clientWidth
    }
  }, [value])

  return (
    <RadixTabs.Root
      value={value}
      onValueChange={onValueChange}
      className={className}
    >
      <RadixTabs.List
        ref={listRef}
        aria-label={ariaLabel}
        className='adm-tabs-list'
      >
        {items.map((item) => (
          <RadixTabs.Trigger
            key={item.value}
            value={item.value}
            className='adm-tab'
            onMouseDown={(event) => {
              // Radix calls focus() from script here, which Chrome paints as keyboard
              // focus. Taking the click first leaves it to the browser's own rule: a
              // mouse shows no ring, and the arrow keys still work from this tab.
              if (event.button !== 0 || event.ctrlKey) return
              event.preventDefault()
              event.currentTarget.focus(NO_RING)
              onValueChange(item.value)
            }}
          >
            <span>{item.label}</span>
            {item.errorCount ? (
              <span className='adm-tab-count'>
                <span aria-hidden='true'>{item.errorCount}</span>
                <span className='sr-only'>, {item.errorCount} lỗi</span>
              </span>
            ) : null}
          </RadixTabs.Trigger>
        ))}
      </RadixTabs.List>
      <ActiveTabContext.Provider value={value}>
        {children}
      </ActiveTabContext.Provider>
    </RadixTabs.Root>
  )
}

export interface TabPanelProps {
  value: string
  children: ReactNode
  className?: string
}

/** Stays mounted while inactive, so form fields keep their values and errors */
export function TabPanel({ value, children, className }: TabPanelProps) {
  const active = useContext(ActiveTabContext)
  return (
    <RadixTabs.Content
      value={value}
      forceMount
      hidden={active !== value}
      className={cn('adm-tab-panel', className)}
    >
      {children}
    </RadixTabs.Content>
  )
}
