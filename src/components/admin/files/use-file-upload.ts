'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AdminApiError,
  adminFetch,
  errorMessage,
  useDirtyGuard,
} from '~/components/admin/ui'
import type { FileDetails, ProjectFile, UploadStart } from '~/lib/files'
import { sendFile } from './send-file'

export type UploadState =
  | { phase: 'idle' }
  /** `percent` is what has left this device */
  | { phase: 'sending'; percent: number }
  /** The bytes are there, the panel is adding the file. Too late to cancel */
  | { phase: 'finishing' }
  /** With `canFinish` the bytes are there, and only the last step has to run again */
  | { phase: 'failed'; message: string; canFinish: boolean }

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

/** The file is in the store: an earlier answer got lost on its way here */
function isAlreadyAdded(error: unknown): boolean {
  return error instanceof AdminApiError && error.code === 'in_use'
}

/** Worth asking again with the same ticket: nothing was decided about the file */
function isPassing(error: unknown): boolean {
  return (
    error instanceof AdminApiError &&
    (error.status === 0 || error.status >= 500)
  )
}

/**
 * One upload at a time: asks the panel for an address, sends the bytes to Storage, then
 * has the panel add the file. Leaving the page asks first, and stops it.
 */
export function useFileUpload(
  /** `/projects/<slug>/files`, for adminFetch */
  path: string,
  onDone: (name: string) => void
) {
  const [state, setState] = useState<UploadState>({ phase: 'idle' })
  const running = useRef<AbortController | null>(null)
  /** What is on Storage and not in the list yet */
  const waiting = useRef<{ ticket: string; name: string } | null>(null)

  useEffect(() => () => running.current?.abort(), [])

  const finish = useCallback(async () => {
    const upload = waiting.current
    if (!upload) return
    setState({ phase: 'finishing' })
    try {
      await adminFetch<ProjectFile>(`${path}/complete`, {
        method: 'POST',
        body: { ticket: upload.ticket },
      })
    } catch (error) {
      if (!isAlreadyAdded(error)) {
        setState({
          phase: 'failed',
          message: errorMessage(error),
          canFinish: isPassing(error),
        })
        return
      }
    }
    waiting.current = null
    setState({ phase: 'idle' })
    onDone(upload.name)
  }, [onDone, path])

  const start = useCallback(
    async (file: File, details: FileDetails) => {
      const controller = new AbortController()
      const { signal } = controller
      running.current = controller
      waiting.current = null
      setState({ phase: 'sending', percent: 0 })
      try {
        const begun = await adminFetch<UploadStart>(path, {
          method: 'POST',
          body: {
            name: file.name,
            size: file.size,
            type: file.type,
            ...details,
          },
          signal,
        })
        await sendFile(file, begun, {
          signal,
          onProgress: (fraction) => {
            const percent = Math.floor(fraction * 100)
            // Many events tell the same percent; those draw nothing new
            setState((current) =>
              current.phase === 'sending' && current.percent !== percent
                ? { phase: 'sending', percent }
                : current
            )
          },
        })
        waiting.current = { ticket: begun.ticket, name: file.name }
      } catch (error) {
        setState(
          isAbort(error)
            ? { phase: 'idle' }
            : {
                phase: 'failed',
                message: errorMessage(error),
                canFinish: false,
              }
        )
        return
      } finally {
        running.current = null
      }
      await finish()
    },
    [finish, path]
  )

  const cancel = useCallback(() => running.current?.abort(), [])

  const isBusy = state.phase === 'sending' || state.phase === 'finishing'
  useDirtyGuard(isBusy, { onDiscard: cancel })

  return { state, isBusy, start, finish, cancel }
}
