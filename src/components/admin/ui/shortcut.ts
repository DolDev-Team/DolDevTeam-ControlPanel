'use client'

import { useSyncExternalStore } from 'react'

/** The fields both a DOM and a React keyboard event carry */
interface KeyEventLike {
  key: string
  keyCode?: number
  isComposing?: boolean
  nativeEvent?: { isComposing?: boolean; keyCode?: number }
}

/** Whether this browser runs on a Mac. Always false on the server */
export function isMac(): boolean {
  if (typeof navigator === 'undefined') return false
  return /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent)
}

/** A shortcut as this platform writes it: '⌘S' on a Mac, 'Ctrl+S' elsewhere */
export function shortcutLabel(key: string, mac: boolean = isMac()): string {
  return mac ? `⌘${key}` : `Ctrl+${key}`
}

/** ⌘S or Ctrl+S, with no other modifier */
export function isSaveShortcut(
  event: Pick<
    KeyboardEvent,
    'key' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'
  >
): boolean {
  return (
    (event.metaKey || event.ctrlKey) &&
    !event.shiftKey &&
    !event.altKey &&
    event.key.toLowerCase() === 's'
  )
}

/** Whether a dialog has the user's attention, and the keyboard with it */
export function modalIsOpen(): boolean {
  return (
    document.querySelector(
      '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]'
    ) !== null
  )
}

/** No store to watch: the platform never changes while the page is open */
function subscribeToNothing(): () => void {
  return () => undefined
}

/**
 * shortcutLabel for rendering. The server cannot know the platform, so it writes
 * the Ctrl form and the browser corrects it after hydration without a mismatch.
 */
export function useShortcutLabel(key: string): string {
  const mac = useSyncExternalStore(subscribeToNothing, isMac, () => false)
  return shortcutLabel(key, mac)
}

/**
 * Whether this Enter only confirms text being composed with an IME, such as Telex.
 * Safari reports isComposing false on that keydown but keeps keyCode 229.
 */
export function isComposingEnter(event: KeyEventLike): boolean {
  if (event.key !== 'Enter' && event.key !== 'Process') return false
  return (
    event.isComposing === true ||
    event.nativeEvent?.isComposing === true ||
    event.keyCode === 229 ||
    event.nativeEvent?.keyCode === 229
  )
}
