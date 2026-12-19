'use client'

const DRAFT_PREFIX = 'dol-panel-draft:'
const SESSION_CHANNEL = 'dol-panel-session'

/** Whose browser storage this page may use; null means nobody's */
let scope: string | null = null

/**
 * Set by a logout, here or in another tab: nothing more may be stored in this browser.
 * A form left open keeps its text in memory and can still sign in again and save.
 */
let signedOut = false

let channel: BroadcastChannel | null = null

/** What one tab tells the others */
type SessionMessage =
  | { type: 'signed-out' }
  | { type: 'signed-in'; userId: string }

/** Removes every account's drafts from this browser */
function removeStoredDrafts(): void {
  try {
    const { localStorage } = window
    const keys = Array.from({ length: localStorage.length }, (_, index) =>
      localStorage.key(index)
    )
    for (const key of keys) {
      if (key?.startsWith(DRAFT_PREFIX)) {
        localStorage.removeItem(key)
      }
    }
  } catch {
    // Without storage there is nothing to forget
  }
}

/** Sends to the other tabs. A browser without the channel only misses the courtesy */
function announce(message: SessionMessage): void {
  try {
    const sender = new BroadcastChannel(SESSION_CHANNEL)
    sender.postMessage(message)
    sender.close()
  } catch {
    // Each tab still stops writing on its own logout
  }
}

/** Follows what the other tabs do, for as long as this page lives */
function listenToOtherTabs(): void {
  if (channel || typeof BroadcastChannel === 'undefined') return
  try {
    channel = new BroadcastChannel(SESSION_CHANNEL)
  } catch {
    return
  }
  channel.onmessage = ({ data }: MessageEvent<SessionMessage>) => {
    if (data?.type === 'signed-out') {
      signedOut = true
      // This tab may have been writing as the other one cleared
      removeStoredDrafts()
    } else if (data?.type === 'signed-in' && data.userId === scope) {
      signedOut = false
    }
  }
}

/**
 * Names whose drafts this page uses. Rendered by the layout above every form,
 * so it runs before any of their effects read a key. Nothing on the server
 * reads it, and there a module value would outlive the request.
 */
export function DraftScope({ userId }: { userId: string }) {
  if (typeof window !== 'undefined') {
    scope = userId
    listenToOtherTabs()
  }
  return null
}

/** The key of a draft, or null when no account is known or it has signed out */
export function draftStorageKey(key: string): string | null {
  return scope && !signedOut ? `${DRAFT_PREFIX}${scope}:${key}` : null
}

/**
 * For an explicit logout: removes every account's drafts from this browser, and stops
 * this page and the other open tabs writing them back. The 'pagehide' flush would
 * otherwise restore the text a moment later. A session that merely expired does not
 * come here, because keeping the form through a re-login is what drafts are for.
 */
export function forgetAllDrafts(): void {
  signedOut = true
  removeStoredDrafts()
  announce({ type: 'signed-out' })
}

/** After a login: this tab may store drafts again, and so may others of this account */
export function resumeDrafts(userId: string): void {
  scope = userId
  signedOut = false
  announce({ type: 'signed-in', userId })
}
