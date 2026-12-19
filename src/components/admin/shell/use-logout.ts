'use client'

import { useCallback, useRef } from 'react'
import { AdminApiError, adminFetch } from '~/components/admin/ui/admin-fetch'
import { forgetAllDrafts } from '~/components/admin/ui/draft-scope'
import { toast } from '~/components/admin/ui/toaster'
import { guardLeave } from '~/components/admin/ui/use-dirty-guard'

const LOGIN_HREF = '/admin/login'

/** Leaves nothing unsaved behind for whoever uses this browser next */
function leave(): void {
  forgetAllDrafts()
  window.location.replace(LOGIN_HREF)
}

/**
 * Signs out, then replaces the page so Back cannot return to it. Over unsaved work it
 * asks first: the session and the drafts are gone once this starts, so the question
 * cannot wait for the browser's own prompt as the page unloads. A 401 means the session
 * is already gone, which is the same result. Any other failure stays here and says so:
 * pretending to be signed out on a shared machine would be worse.
 */
export function useLogout(): () => void {
  const running = useRef(false)
  const signOut = useCallback(async () => {
    if (running.current) return
    running.current = true
    try {
      await adminFetch('/auth/logout', { method: 'POST', retryOn401: false })
      leave()
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) {
        leave()
        return
      }
      running.current = false
      toast({
        title: 'Chưa đăng xuất được',
        description: 'Hãy kiểm tra kết nối mạng rồi thử lại.',
        tone: 'danger',
      })
    }
  }, [])
  return useCallback(() => guardLeave(() => void signOut()), [signOut])
}
