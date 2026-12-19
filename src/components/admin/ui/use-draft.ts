'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { draftStorageKey } from './draft-scope'

export { DraftBanner } from './draft-banner'

const INTERVAL_MS = 2000
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000

/** What is kept for one entity */
export interface DraftRecord {
  savedAt: string
  /** The server version this draft was edited from */
  baseUpdatedAt?: string | null
  value: unknown
}

/** Plain JSON equality where a missing key and undefined are the same */
export function isDeepEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (left == null || right == null) return false
  if (typeof left !== 'object' || typeof right !== 'object') return false
  if (Array.isArray(left) !== Array.isArray(right)) return false
  const a = left as Record<string, unknown>
  const b = right as Record<string, unknown>
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const key of keys) {
    if (!isDeepEqual(a[key], b[key])) return false
  }
  return true
}

/**
 * The stored draft of the person signed in, or null when absent, unreadable or
 * older than 14 days. The key holds their id, so another account never reads it.
 */
export function readDraft(
  key: string,
  now: number = Date.now()
): DraftRecord | null {
  const storageKey = draftStorageKey(key)
  if (!storageKey) return null
  try {
    const stored = window.localStorage.getItem(storageKey)
    if (stored === null) return null
    const parsed = JSON.parse(stored) as Partial<DraftRecord> | null
    const savedAt = Date.parse(parsed?.savedAt ?? '')
    if (Number.isNaN(savedAt) || now - savedAt > MAX_AGE_MS) {
      window.localStorage.removeItem(storageKey)
      return null
    }
    return parsed as DraftRecord
  } catch {
    return null
  }
}

/** Stores a draft. Blocked or full storage only costs the draft */
export function writeDraft(key: string, record: DraftRecord): void {
  const storageKey = draftStorageKey(key)
  if (!storageKey) return
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(record))
  } catch {
    // The dirty guard still protects the work while the tab stays open
  }
}

/** Removes a draft */
export function clearDraft(key: string): void {
  const storageKey = draftStorageKey(key)
  if (!storageKey) return
  try {
    window.localStorage.removeItem(storageKey)
  } catch {
    // Nothing was stored then
  }
}

export interface UseDraftOptions {
  /** Current server version, stored with the draft to tell when it went stale */
  baseUpdatedAt?: string | null
  /** A draft equal to this is no draft at all, and is removed silently */
  baseline?: unknown
}

export interface UseDraftResult {
  /** A draft from an earlier visit that the user has not answered yet */
  draft: DraftRecord | null
  /** Forgets the question and keeps writing over the stored copy from now on */
  dismiss: () => void
  /** Removes the stored copy too */
  clear: () => void
}

/**
 * Keeps a dirty form in localStorage under `dol-draft:<user>:<key>`, every 2 s and when
 * the page goes away. `value` may be a function, so that typing does not have to
 * re-render the form. While an old draft waits for an answer nothing overwrites it,
 * and the copy goes away once the form is clean again (saved or undone).
 */
export function useDraft(
  key: string | undefined,
  value: unknown,
  dirty: boolean,
  options: UseDraftOptions = {}
): UseDraftResult {
  const [draft, setDraft] = useState<DraftRecord | null>(null)
  const pending = useRef(false)
  const latest = useRef({ value, dirty, options })
  const lastWritten = useRef<string | null>(null)

  useEffect(() => {
    latest.current = { value, dirty, options }
  })

  /** Writes now, when dirty and changed since the last write */
  const flush = useCallback(() => {
    if (!key || pending.current || !latest.current.dirty) return
    // Signed out: nothing may be stored, and a login later must write it all again
    if (!draftStorageKey(key)) {
      lastWritten.current = null
      return
    }
    const current = latest.current.value
    const resolved =
      typeof current === 'function' ? (current as () => unknown)() : current
    const serialized = JSON.stringify(resolved)
    if (serialized === lastWritten.current) return
    lastWritten.current = serialized
    writeDraft(key, {
      savedAt: new Date().toISOString(),
      baseUpdatedAt: latest.current.options.baseUpdatedAt,
      value: resolved,
    })
  }, [key])

  // The question from an earlier visit
  useEffect(() => {
    if (!key) return
    const stored = readDraft(key)
    if (!stored) return
    const { baseline } = latest.current.options
    if (baseline !== undefined && isDeepEqual(stored.value, baseline)) {
      clearDraft(key)
      return
    }
    pending.current = true
    setDraft(stored)
  }, [key])

  useEffect(() => {
    if (!key || !dirty) return undefined
    const timer = window.setInterval(flush, INTERVAL_MS)
    window.addEventListener('pagehide', flush)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('pagehide', flush)
      // Leaving by soft navigation or by a Back that got past the guard
      flush()
    }
  }, [key, dirty, flush])

  // The cleanup above flushes first, so this has to run after it
  const wasDirty = useRef(false)
  useEffect(() => {
    if (key && wasDirty.current && !dirty && !pending.current) {
      clearDraft(key)
      lastWritten.current = null
    }
    wasDirty.current = dirty
  }, [key, dirty])

  const dismiss = useCallback(() => {
    pending.current = false
    setDraft(null)
  }, [])

  const clear = useCallback(() => {
    pending.current = false
    lastWritten.current = null
    setDraft(null)
    if (key) clearDraft(key)
  }, [key])

  return { draft, dismiss, clear }
}
