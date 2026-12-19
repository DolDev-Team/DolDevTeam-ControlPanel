'use client'

import * as DialogPrimitive from '@radix-ui/react-dialog'
import { CornerDownLeft, LogOut, Plus, Search, UserCircle2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, RefObject } from 'react'
import { handFocusTo } from '~/components/admin/ui/dialog'
import { isComposingEnter } from '~/components/admin/ui/shortcut'
import { NAV_ICONS } from './icons'
import { navigateThroughGuard } from './navigate'
import { groupPaletteResults, searchPalette } from './palette'
import type { PaletteEntry, PaletteIcon } from './palette'
import { useLogout } from './use-logout'

const ICONS: Record<PaletteIcon, LucideIcon> = {
  ...NAV_ICONS,
  plus: Plus,
  account: UserCircle2,
  logout: LogOut,
}

interface BodyProps {
  entries: PaletteEntry[]
  composingRef: RefObject<boolean>
  onRun: (entry: PaletteEntry) => void
}

/** The search box and list. Mounted while open, so each opening starts fresh */
function PaletteBody({ entries, composingRef, onRun }: BodyProps) {
  const baseId = useId()
  const listRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)

  const results = useMemo(() => searchPalette(entries, query), [entries, query])
  const sections = useMemo(() => groupPaletteResults(results), [results])
  // Headings can reorder the flat list, so walk them in the order they render
  const ordered = useMemo(
    () => sections.flatMap((section) => section.entries),
    [sections]
  )
  const positions = useMemo(
    () => new Map(ordered.map((entry, index) => [entry.id, index])),
    [ordered]
  )
  const activeIndex = Math.min(active, Math.max(ordered.length - 1, 0))
  const optionId = (index: number) => `${baseId}-option-${index}`

  useEffect(() => {
    listRef.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, query])

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isComposingEnter(event) || event.nativeEvent.isComposing) return
    const last = ordered.length - 1
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive(activeIndex >= last ? 0 : activeIndex + 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive(activeIndex <= 0 ? Math.max(last, 0) : activeIndex - 1)
    } else if (event.key === 'Home' && !query) {
      event.preventDefault()
      setActive(0)
    } else if (event.key === 'End' && !query) {
      event.preventDefault()
      setActive(Math.max(last, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const entry = ordered[activeIndex]
      if (entry) onRun(entry)
    }
  }

  return (
    <>
      <div className='adm-palette-search'>
        <Search
          aria-hidden
          className='h-[18px] w-[18px] shrink-0 text-muted-foreground'
          strokeWidth={1.75}
        />
        <input
          role='combobox'
          aria-expanded
          aria-controls={`${baseId}-list`}
          aria-autocomplete='list'
          aria-activedescendant={
            ordered.length > 0 ? optionId(activeIndex) : undefined
          }
          aria-label='Tìm project, trang hoặc tác vụ'
          placeholder='Tìm project, trang, tác vụ…'
          value={query}
          autoComplete='off'
          autoCorrect='off'
          spellCheck={false}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onCompositionStart={() => {
            composingRef.current = true
          }}
          onCompositionEnd={() => {
            composingRef.current = false
          }}
          onKeyDown={handleKeyDown}
          className='adm-palette-input'
        />
      </div>

      <div
        ref={listRef}
        id={`${baseId}-list`}
        role='listbox'
        aria-label='Kết quả'
        className='adm-palette-list'
      >
        {ordered.length === 0 && (
          <div className='px-6 py-10 text-center'>
            <p className='text-sm font-medium text-foreground'>
              Không có kết quả cho “{query.trim()}”
            </p>
            <p className='mt-1 text-[13px] leading-5 text-muted-foreground'>
              Thử từ khoá ngắn hơn. Có thể gõ không dấu, như “nhat ky”.
            </p>
          </div>
        )}
        {sections.map((section) => (
          <div
            key={section.kind}
            role='group'
            aria-labelledby={`${baseId}-${section.kind}`}
          >
            <div
              id={`${baseId}-${section.kind}`}
              className='adm-palette-heading'
            >
              {section.label}
            </div>
            {section.entries.map((entry) => {
              const index = positions.get(entry.id) ?? 0
              const selected = index === activeIndex
              const Icon = ICONS[entry.icon]
              return (
                <div
                  key={entry.id}
                  id={optionId(index)}
                  role='option'
                  aria-selected={selected}
                  className='adm-palette-option'
                  onPointerMove={() => {
                    if (!selected) setActive(index)
                  }}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onRun(entry)}
                >
                  <Icon
                    aria-hidden
                    className='h-4 w-4 shrink-0'
                    strokeWidth={1.75}
                  />
                  <span className='min-w-0 truncate font-medium'>
                    {entry.label}
                  </span>
                  {entry.hint && (
                    <span className='min-w-0 shrink truncate text-[13px] text-muted-foreground'>
                      {entry.hint}
                    </span>
                  )}
                  {selected && (
                    <CornerDownLeft
                      aria-hidden
                      className='adm-palette-enter ml-auto h-3.5 w-3.5 shrink-0'
                      strokeWidth={1.75}
                    />
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>

      <div role='status' className='sr-only'>
        {ordered.length === 0
          ? 'Không có kết quả'
          : `${ordered.length} kết quả`}
      </div>
      <div aria-hidden className='adm-palette-footer'>
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> di chuyển
        </span>
        <span>
          <kbd>↵</kbd> mở
        </span>
        <span>
          <kbd>esc</kbd> đóng
        </span>
      </div>
    </>
  )
}

interface PaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  entries: PaletteEntry[]
  /** Where focus lands after moving to another page */
  mainRef: RefObject<HTMLElement | null>
}

/**
 * ⌘K. Radix handles the modal behaviour; focus returns by hand, because a dialog
 * with no Radix trigger otherwise leaves it on the body. Choosing a page closes
 * first and goes through navigateThroughGuard, so an unsaved form can object.
 */
export function CommandPalette({
  open,
  onOpenChange,
  entries,
  mainRef,
}: PaletteProps) {
  const router = useRouter()
  const logout = useLogout()
  const composingRef = useRef(false)
  const returnFocus = useRef<HTMLElement | null>(null)
  const moveFocusToMain = useRef(false)

  const run = (entry: PaletteEntry) => {
    onOpenChange(false)
    if (entry.action === 'logout') {
      logout()
    } else if (entry.href) {
      moveFocusToMain.current = true
      const { href } = entry
      // If the guard asks and the person stays, they go back to where they were
      handFocusTo(returnFocus.current)
      navigateThroughGuard(href, router.push)
    }
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className='admin-portal adm-overlay' />
        <DialogPrimitive.Content
          className='admin-portal adm-palette'
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            // Radix then focuses the input, the first focusable child
            const before = document.activeElement
            returnFocus.current =
              before instanceof HTMLElement && before !== document.body
                ? before
                : null
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            if (moveFocusToMain.current) {
              moveFocusToMain.current = false
              const guardAsked = document.querySelector('[role="dialog"]')
              if (!guardAsked) mainRef.current?.focus({ preventScroll: true })
            } else {
              returnFocus.current?.focus()
            }
          }}
          onEscapeKeyDown={(event) => {
            // Escape during Telex composition cancels the composition only
            if (composingRef.current) event.preventDefault()
          }}
        >
          <DialogPrimitive.Title className='sr-only'>
            Tìm nhanh
          </DialogPrimitive.Title>
          <PaletteBody
            entries={entries}
            composingRef={composingRef}
            onRun={run}
          />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
