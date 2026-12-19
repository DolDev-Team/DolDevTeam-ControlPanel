'use client'

import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react'
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react'
import { IconButton } from './button'

export interface SortableListProps<T> {
  items: T[]
  getId: (item: T) => string
  /** The row's name, so its move buttons say what they move: 'Chuyển Swift lên' */
  getLabel: (item: T) => string
  /** `handle` holds the grip and the move buttons, placed wherever the row wants */
  renderItem: (item: T, handle: ReactNode, index: number) => ReactNode
  /** The ids in their new order */
  onReorder: (ids: string[]) => void
  disabled?: boolean
  'aria-label': string
}

/** A drag in progress. Styles are written directly: a move must not re-render rows */
interface Drag {
  pointerId: number
  from: number
  over: number
  startY: number
  /** Top and height of each row when the drag began */
  rows: { top: number; height: number }[]
  /** How far neighbours move to make room */
  shift: number
  /** Removes the Escape listener */
  stopKeys: () => void
}

/** Where the dragged row belongs, given how far it has moved */
export function dropIndex(
  rows: { top: number; height: number }[],
  from: number,
  deltaY: number
): number {
  const dragged = rows[from]
  const centre = dragged.top + dragged.height / 2 + deltaY
  let target = from
  rows.forEach((row, index) => {
    const middle = row.top + row.height / 2
    if (index < from && centre < middle && index < target) target = index
    if (index > from && centre > middle && index > target) target = index
  })
  return target
}

/** A list with one entry moved to a new position */
export function moveEntry<T>(list: T[], from: number, to: number): T[] {
  const next = [...list]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

/**
 * A list reordered by dragging the grip, by its move buttons or by the arrow keys on
 * the grip. The order belongs to the caller: this only says what it should become.
 */
export function SortableList<T>({
  items,
  getId,
  getLabel,
  renderItem,
  onReorder,
  disabled = false,
  'aria-label': ariaLabel,
}: SortableListProps<T>) {
  const [announcement, setAnnouncement] = useState('')
  const listRef = useRef<HTMLUListElement>(null)
  const drag = useRef<Drag | null>(null)
  const pendingFocus = useRef<{ id: string; selector: string } | null>(null)
  const ids = items.map(getId)

  useEffect(() => {
    const focus = pendingFocus.current
    if (!focus) return
    pendingFocus.current = null
    listRef.current
      ?.querySelector<HTMLElement>(
        `[data-sort-row="${CSS.escape(focus.id)}"] ${focus.selector}`
      )
      ?.focus()
  })

  useEffect(() => () => drag.current?.stopKeys(), [])

  const move = (from: number, to: number) => {
    setAnnouncement(`Đã chuyển tới vị trí ${to + 1} trên ${ids.length}`)
    onReorder(moveEntry(ids, from, to))
  }

  /** Moves a row by a key or a button, and keeps the focus where it was on that row */
  const moveTo = (id: string, to: number, selector: string) => {
    const from = ids.indexOf(id)
    if (from === -1 || to < 0 || to >= ids.length || to === from) return
    pendingFocus.current = { id, selector }
    move(from, to)
  }

  const rowElements = (): HTMLElement[] =>
    Array.from(listRef.current?.children ?? []) as HTMLElement[]

  const clearDragStyles = () => {
    for (const row of rowElements()) {
      row.style.transform = ''
      row.style.transition = ''
      row.style.zIndex = ''
      row.style.position = ''
      row.removeAttribute('data-dragging')
    }
  }

  /** Follows the pointer and opens the gap, on the compositor only */
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = drag.current
    if (!current || event.pointerId !== current.pointerId) return
    const deltaY = event.clientY - current.startY
    const over = dropIndex(current.rows, current.from, deltaY)
    current.over = over
    rowElements().forEach((row, index) => {
      if (index === current.from) {
        row.style.transform = `translateY(${deltaY}px)`
        return
      }
      const isInGap =
        index >= Math.min(current.from + 1, over) &&
        index <= Math.max(current.from - 1, over)
      const direction = over > current.from ? -1 : 1
      row.style.transform = isInGap
        ? `translateY(${direction * current.shift}px)`
        : ''
    })
  }

  /** Ends a drag, keeping the result unless it was cancelled */
  const finishDrag = (keep: boolean) => {
    const current = drag.current
    if (!current) return
    drag.current = null
    clearDragStyles()
    current.stopKeys()
    if (keep && current.over !== current.from) move(current.from, current.over)
  }

  /** Lifts the row under the grip */
  const onPointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    from: number
  ) => {
    if (disabled || event.button !== 0) return
    const rows = rowElements()
    const element = rows[from]
    if (!element) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const measured = rows.map((row) => {
      const rect = row.getBoundingClientRect()
      return { top: rect.top, height: rect.height }
    })
    const gap =
      measured.length > 1
        ? measured[1].top - (measured[0].top + measured[0].height)
        : 0
    /** Escape during a drag puts the row back */
    const onKey = (key: KeyboardEvent) => {
      if (key.key !== 'Escape') return
      key.stopPropagation()
      finishDrag(false)
    }
    window.addEventListener('keydown', onKey, true)
    drag.current = {
      pointerId: event.pointerId,
      from,
      over: from,
      startY: event.clientY,
      rows: measured,
      shift: measured[from].height + gap,
      stopKeys: () => window.removeEventListener('keydown', onKey, true),
    }
    const motion = window.matchMedia('(prefers-reduced-motion: no-preference)')
    for (const row of rows) {
      row.style.transition =
        row !== element && motion.matches ? 'transform 120ms ease' : ''
    }
    element.style.position = 'relative'
    element.style.zIndex = '10'
    element.setAttribute('data-dragging', '')
  }

  /** Arrow keys on the grip move the row; Home and End go all the way */
  const onGripKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    from: number
  ) => {
    const targets: Record<string, number> = {
      ArrowUp: from - 1,
      ArrowDown: from + 1,
      Home: 0,
      End: ids.length - 1,
    }
    if (disabled || !(event.key in targets)) return
    event.preventDefault()
    moveTo(ids[from], targets[event.key], 'button[data-grip]')
  }

  return (
    <>
      <ul ref={listRef} aria-label={ariaLabel} className='space-y-2'>
        {items.map((item, index) => {
          const id = ids[index]
          const name = getLabel(item)
          const handle = (
            <span className='inline-flex items-center gap-0.5'>
              <button
                type='button'
                data-grip
                disabled={disabled}
                aria-label={`Sắp xếp ${name}, vị trí ${index + 1} trên ${
                  ids.length
                }. Kéo hoặc dùng phím mũi tên`}
                onPointerDown={(event) => onPointerDown(event, index)}
                onPointerMove={onPointerMove}
                onPointerUp={() => finishDrag(true)}
                onPointerCancel={() => finishDrag(false)}
                onKeyDown={(event) => onGripKeyDown(event, index)}
                className='adm-btn adm-btn--ghost adm-btn--icon adm-btn--sm cursor-grab touch-none active:cursor-grabbing'
              >
                <GripVertical aria-hidden strokeWidth={1.75} />
              </button>
              <IconButton
                label={`Chuyển ${name} lên`}
                size='sm'
                data-move-up
                disabled={disabled || index === 0}
                onClick={() => moveTo(id, index - 1, 'button[data-move-up]')}
              >
                <ArrowUp aria-hidden strokeWidth={1.75} />
              </IconButton>
              <IconButton
                label={`Chuyển ${name} xuống`}
                size='sm'
                data-move-down
                disabled={disabled || index === ids.length - 1}
                onClick={() => moveTo(id, index + 1, 'button[data-move-down]')}
              >
                <ArrowDown aria-hidden strokeWidth={1.75} />
              </IconButton>
            </span>
          )
          return (
            <li key={id} data-sort-row={id}>
              {renderItem(item, handle, index)}
            </li>
          )
        })}
      </ul>
      <span aria-live='polite' className='sr-only'>
        {announcement}
      </span>
    </>
  )
}
