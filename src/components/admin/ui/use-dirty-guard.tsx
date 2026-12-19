'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { Button } from './button'
import { Dialog } from './dialog'

export interface DirtyGuardOptions {
  /** Saves this form. False keeps the user on the page, with its errors showing */
  onSave?: () => Promise<boolean>
  /** Called on 'Bỏ thay đổi', to reset the form and remove its draft */
  onDiscard?: () => void
}

/** One mounted form */
export interface GuardEntry extends DirtyGuardOptions {
  dirty: boolean
}

/** What the user was trying to do when the dialog opened */
type PendingLeave =
  | { kind: 'link'; href: string }
  | { kind: 'back' }
  | { kind: 'action'; run: () => void }

const SENTINEL_TAG = 'dolGuard'
const LEAVING_RESET_MS = 5000
const DIALOG_EXIT_LIMIT_MS = 500
const CONFIRM_TEXT =
  'Bạn có thay đổi chưa lưu. Rời trang và bỏ các thay đổi này?'

/*
 * A page can hold several forms (Trang chủ has four), but the browser has one click,
 * one Back and one dialog, so these live in one registry for the whole page.
 */
const entries = new Set<GuardEntry>()
const pendingListeners = new Set<() => void>()
let pending: PendingLeave | null = null
let hostCount = 0
let onSentinel = false
let sentinelUrl = ''
let leaving = false
let leavingTimer: number | undefined
let savingToLeave = false

/** Whether any form on the page holds unsaved work */
function anyDirty(): boolean {
  if (leaving) return false
  for (const entry of entries) if (entry.dirty) return true
  return false
}

/** Sets what the dialog is asking about */
function setPending(next: PendingLeave | null): void {
  pending = next
  pendingListeners.forEach((listener) => listener())
}

/** Whether a history state carries the mark of the sentinel */
function isTaggedState(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    SENTINEL_TAG in (state as object)
  )
}

/** The current history.state with the mark added. Next.js fields stay in it */
function taggedState(): Record<string, unknown> {
  const state: unknown = window.history.state
  return {
    ...(typeof state === 'object' && state !== null ? state : {}),
    [SENTINEL_TAG]: true,
  }
}

/** Adds an entry on top of the current one, so Back lands here and not elsewhere */
function pushSentinel(): void {
  sentinelUrl = window.location.href
  onSentinel = true
  window.history.pushState(taggedState(), '', sentinelUrl)
}

/** Facts about a click on a link */
export interface LinkClick {
  /** The resolved href */
  href: string
  target: string
  download: boolean
  button: number
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}

/**
 * Whether a click on a link would take this tab away from the page. New tabs, modified
 * clicks, downloads, mail and phone links and same-page anchors all lose nothing.
 */
export function wouldLeavePage(click: LinkClick, currentHref: string): boolean {
  if (click.button !== 0) return false
  if (click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) {
    return false
  }
  if (click.download) return false
  if (click.target !== '' && click.target !== '_self') return false
  let next: URL
  let current: URL
  try {
    next = new URL(click.href, currentHref)
    current = new URL(currentHref)
  } catch {
    return false
  }
  if (next.protocol !== 'http:' && next.protocol !== 'https:') return false
  const samePage =
    next.origin === current.origin &&
    next.pathname === current.pathname &&
    next.search === current.search
  return !(samePage && next.hash !== '')
}

/** Lets the user go where they were going */
function performLeave(
  leave: PendingLeave,
  push?: (href: string) => void
): void {
  leaving = true
  window.clearTimeout(leavingTimer)
  leavingTimer = window.setTimeout(() => {
    leaving = false
  }, LEAVING_RESET_MS)
  if (leave.kind === 'action') {
    leave.run()
  } else if (leave.kind === 'back') {
    // Past the sentinel and past the entry beneath it
    onSentinel = false
    window.history.go(-2)
  } else {
    const url = new URL(leave.href, window.location.href)
    if (push && url.origin === window.location.origin) {
      push(`${url.pathname}${url.search}${url.hash}`)
    } else {
      window.location.assign(url.href)
    }
  }
}

/** Opens the dialog, or the browser's own confirm when no host is mounted */
function ask(leave: PendingLeave): void {
  if (hostCount > 0) {
    setPending(leave)
    return
  }
  if (window.confirm(CONFIRM_TEXT)) performLeave(leave)
}

/**
 * Runs what would end this page, asking first when a form holds unsaved work: Lưu and
 * Bỏ thay đổi go on to run it, Ở lại does not. For code with no form of its own.
 */
export function guardLeave(run: () => void): void {
  if (anyDirty()) ask({ kind: 'action', run })
  else run()
}

/** Capture phase, so next/link never sees a click the dialog has taken */
function onDocumentClick(event: MouseEvent): void {
  if (event.defaultPrevented || !anyDirty()) return
  const anchor =
    event.target instanceof Element
      ? event.target.closest<HTMLAnchorElement>('a[href]')
      : null
  if (!anchor) return
  const click: LinkClick = {
    href: anchor.href,
    target: anchor.target,
    download: anchor.hasAttribute('download'),
    button: event.button,
    metaKey: event.metaKey,
    ctrlKey: event.ctrlKey,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
  }
  if (!wouldLeavePage(click, window.location.href)) return
  event.preventDefault()
  event.stopPropagation()
  ask({ kind: 'link', href: anchor.href })
}

/**
 * Back from the sentinel lands on the entry beneath it, same URL. Dirty: put the
 * sentinel back and ask. Clean: the sentinel is left over from before a save and the
 * user must not feel it, so keep going back.
 *
 * The router's own listener always runs first: Chrome keeps registration order for a
 * popstate on window, capture or not (measured on 156), and the router registered at
 * hydration. It may even commit and rewrite history.state before this runs, so only
 * event.state says for certain where Back landed. What it did is harmless: same URL.
 */
function onPopState(event: PopStateEvent): void {
  const wasOnSentinel = onSentinel
  onSentinel = isTaggedState(event.state)
  if (!wasOnSentinel || onSentinel || window.location.href !== sentinelUrl) {
    return
  }
  if (anyDirty()) {
    pushSentinel()
    ask({ kind: 'back' })
  } else {
    window.history.back()
  }
}

/** Covers closing the tab, reloading and typing an address */
function onBeforeUnload(event: BeforeUnloadEvent): void {
  if (!anyDirty()) return
  event.preventDefault()
  event.returnValue = ''
}

/** Adds a form to the registry; the first one installs the listeners */
export function registerGuardEntry(entry: GuardEntry): void {
  if (entries.size === 0) {
    onSentinel = isTaggedState(window.history.state)
    sentinelUrl = window.location.href
    document.addEventListener('click', onDocumentClick, true)
    window.addEventListener('popstate', onPopState)
    window.addEventListener('beforeunload', onBeforeUnload)
  }
  entries.add(entry)
}

/** Removes a form; the last one removes the listeners */
export function unregisterGuardEntry(entry: GuardEntry): void {
  entries.delete(entry)
  if (entries.size > 0) return
  document.removeEventListener('click', onDocumentClick, true)
  window.removeEventListener('popstate', onPopState)
  window.removeEventListener('beforeunload', onBeforeUnload)
  onSentinel = false
  leaving = false
  window.clearTimeout(leavingTimer)
  setPending(null)
}

/** Records whether a form holds unsaved work. The first change adds the sentinel */
export function setGuardEntryDirty(entry: GuardEntry, dirty: boolean): void {
  entry.dirty = dirty
  if (!dirty) return
  leaving = false
  if (!onSentinel) pushSentinel()
}

/** Puts the mark back on the entry that really is the sentinel */
function retagSentinel(): void {
  if (
    onSentinel &&
    !isTaggedState(window.history.state) &&
    window.location.href === sentinelUrl
  ) {
    window.history.replaceState(taggedState(), '', sentinelUrl)
  }
}

/**
 * Puts the mark back after router.refresh() rewrote history.state and dropped it.
 * Without it, coming back to this entry later would cost one extra press of Back.
 * In a task of its own: the router's commit can land between the listeners of one
 * popstate, before onPopState has corrected `onSentinel`, and would mark the entry
 * Back just landed on. Returns the function that cancels it.
 */
export function scheduleRetag(): () => void {
  const timer = window.setTimeout(retagSentinel)
  return () => window.clearTimeout(timer)
}

/**
 * Takes the sentinel off the history before a form replaces its own page, as a create
 * form does when it opens the editor. Replacing the sentinel alone would leave the
 * entry beneath it, so Back from the editor would land on the blank form.
 */
export function leaveSentinel(): Promise<void> {
  if (!onSentinel) return Promise.resolve()
  onSentinel = false
  return new Promise((resolve) => {
    window.addEventListener('popstate', () => resolve(), { once: true })
    window.history.back()
  })
}

/**
 * True while the dialog's Lưu is saving on the way out. A create form then stays where
 * it is rather than opening its editor, and the guard takes the person where they were
 * going, as it does after saving an existing record.
 */
export function isSavingToLeave(): boolean {
  return savingToLeave
}

/**
 * Stops the user losing unsaved work. While `dirty`, a click on a link or Back
 * opens the dialog Lưu / Bỏ thay đổi / Ở lại, and closing the tab asks through the
 * browser. The dialog itself is `DirtyGuardHost`, rendered by ReloginProvider, so a
 * form has nothing to place. `requestLeave` guards a navigation done from code.
 */
export function useDirtyGuard(
  dirty: boolean,
  options: DirtyGuardOptions = {}
): { requestLeave: (run: () => void) => void } {
  const entry = useRef<GuardEntry>({ dirty: false })

  useEffect(() => {
    const current = entry.current
    registerGuardEntry(current)
    return () => unregisterGuardEntry(current)
  }, [])

  useEffect(() => {
    entry.current.onSave = options.onSave
    entry.current.onDiscard = options.onDiscard
  })

  useEffect(() => {
    setGuardEntryDirty(entry.current, dirty)
  }, [dirty])

  useEffect(scheduleRetag)

  return { requestLeave: guardLeave }
}

/** The store's subscribe function for useSyncExternalStore */
function subscribePending(listener: () => void): () => void {
  pendingListeners.add(listener)
  return () => pendingListeners.delete(listener)
}

/** The store's snapshot */
function getPending(): PendingLeave | null {
  return pending
}

/** Nothing is pending on the server */
function getServerPending(): null {
  return null
}

/** Resolves once no modal is left on the page and focus has been handed back */
async function dialogGone(): Promise<void> {
  const started = performance.now()
  for (;;) {
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const open = document.querySelector('[role="dialog"], [role="alertdialog"]')
    if (!open || performance.now() - started > DIALOG_EXIT_LIMIT_MS) break
  }
  await new Promise((resolve) => setTimeout(resolve, 0))
}

/** The one dialog of the guard. Rendered by ReloginProvider */
export function DirtyGuardHost() {
  const current = useSyncExternalStore(
    subscribePending,
    getPending,
    getServerPending
  )
  const router = useRouter()

  useEffect(() => {
    hostCount += 1
    return () => {
      hostCount -= 1
    }
  }, [])

  const dirtyEntries = [...entries].filter((entry) => entry.dirty)
  const canSave =
    dirtyEntries.length > 0 && dirtyEntries.every((entry) => entry.onSave)

  /**
   * Saves every dirty form, then leaves. The dialog closes first: it gives focus back
   * as it goes, which would pull the cursor away from a field with an error. The save
   * bar shows the progress, and a failure stays on the page and shows why.
   */
  const save = async () => {
    if (!current) return
    setPending(null)
    await dialogGone()
    savingToLeave = true
    try {
      for (const entry of dirtyEntries) {
        if (entry.onSave && !(await entry.onSave())) return
      }
    } finally {
      savingToLeave = false
    }
    performLeave(current, router.push)
  }

  /** Throws the changes away, then leaves */
  const discard = () => {
    if (!current) return
    dirtyEntries.forEach((entry) => entry.onDiscard?.())
    setPending(null)
    performLeave(current, router.push)
  }

  return (
    <Dialog
      open={current !== null}
      onOpenChange={(open) => {
        if (!open) setPending(null)
      }}
      size='sm'
      title='Bạn có thay đổi chưa lưu'
      description='Nếu rời trang bây giờ, những thay đổi này sẽ mất.'
      footer={
        <>
          <Button
            type='button'
            variant='ghost'
            onClick={() => setPending(null)}
          >
            Ở lại
          </Button>
          <Button type='button' variant='secondary' onClick={discard}>
            Bỏ thay đổi
          </Button>
          {canSave ? (
            <Button type='button' variant='primary' onClick={() => void save()}>
              Lưu
            </Button>
          ) : null}
        </>
      }
    />
  )
}
