'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

/** Long enough for the dialog's 180 ms exit, which needs it still mounted */
export const DIALOG_EXIT_MS = 220

/** What a dialog is on. `session` is its key, so each opening has a fresh form */
export interface DialogState<T> {
  session: number
  open: boolean
  value: T
}

/** Which dialog of a page is open, keeping its content through the exit animation */
export function useDialogState<T>() {
  const [state, setState] = useState<DialogState<T> | null>(null)
  const session = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  const show = useCallback((value: T) => {
    clearTimeout(timer.current)
    session.current += 1
    setState({ session: session.current, open: true, value })
  }, [])

  const hide = useCallback(() => {
    setState((current) => current && { ...current, open: false })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setState(null), DIALOG_EXIT_MS)
  }, [])

  return { state, show, hide }
}

/** For after a row is deleted: its menu button is gone, and focus would be lost */
export function focusMainAfterDialog(): void {
  setTimeout(() => {
    const active = document.activeElement
    if (!active || active === document.body) {
      document.getElementById('adm-main')?.focus({ preventScroll: true })
    }
  }, DIALOG_EXIT_MS + 20)
}
