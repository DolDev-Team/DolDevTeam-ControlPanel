'use client'

import * as RadixToast from '@radix-ui/react-toast'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import { useSyncExternalStore } from 'react'

export interface ToastInput {
  title: string
  description?: string
  tone?: 'default' | 'success' | 'danger'
}

interface ToastRecord extends ToastInput {
  id: number
  open: boolean
}

const TOAST_LIMIT = 3
const TOAST_DURATION_MS = 4000
/** Something went wrong: long enough to read why and what to do */
const DANGER_TOAST_DURATION_MS = 10_000
/** Leaves time for the exit animation before the record is dropped */
const TOAST_REMOVE_DELAY_MS = 200

const NO_TOASTS: ToastRecord[] = []
let records: ToastRecord[] = NO_TOASTS
let nextId = 1
const listeners = new Set<() => void>()

/** Replaces the toast list and tells every subscribed Toaster */
function publish(next: ToastRecord[]) {
  records = next
  listeners.forEach((listener) => listener())
}

/** Starts the exit of one toast, then forgets it */
function dismiss(id: number) {
  publish(records.map((r) => (r.id === id ? { ...r, open: false } : r)))
  setTimeout(() => {
    publish(records.filter((r) => r.id !== id))
  }, TOAST_REMOVE_DELAY_MS)
}

/** Shows a toast from anywhere in the admin. At most 3 show; the oldest goes first. */
export function toast(input: ToastInput): number {
  const id = nextId++
  const visible = records.filter((r) => r.open)
  const overflow = visible.slice(
    0,
    Math.max(0, visible.length - TOAST_LIMIT + 1)
  )
  publish([...records, { ...input, id, open: true }])
  overflow.forEach((r) => dismiss(r.id))
  return id
}

/** Subscribes a component to the toast list */
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const ICONS = { default: Info, success: CheckCircle2, danger: AlertCircle }

/** Renders the toast region. Rendered once, by admin/layout.tsx. */
export function Toaster() {
  const items = useSyncExternalStore(
    subscribe,
    () => records,
    () => NO_TOASTS
  )

  return (
    <RadixToast.Provider
      label='Thông báo'
      duration={TOAST_DURATION_MS}
      swipeDirection='right'
    >
      {items.map(({ id, title, description, tone = 'default', open }) => {
        const Icon = ICONS[tone]
        return (
          <RadixToast.Root
            key={id}
            open={open}
            onOpenChange={(next) => {
              if (!next) dismiss(id)
            }}
            type={tone === 'danger' ? 'foreground' : 'background'}
            duration={tone === 'danger' ? DANGER_TOAST_DURATION_MS : undefined}
            className={`admin-portal adm-toast adm-toast--${tone}`}
          >
            <Icon aria-hidden='true' className='adm-toast-icon' />
            <div className='adm-toast-text'>
              <RadixToast.Title className='adm-toast-title'>
                {title}
              </RadixToast.Title>
              {description && (
                <RadixToast.Description className='adm-toast-desc'>
                  {description}
                </RadixToast.Description>
              )}
            </div>
            <RadixToast.Close
              aria-label='Đóng thông báo'
              className='adm-toast-close'
            >
              <X aria-hidden='true' />
            </RadixToast.Close>
          </RadixToast.Root>
        )
      })}
      <RadixToast.Viewport label='Thông báo' className='adm-toast-viewport' />
    </RadixToast.Provider>
  )
}
