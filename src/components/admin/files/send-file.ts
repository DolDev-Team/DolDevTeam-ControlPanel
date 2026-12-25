import { AdminApiError } from '~/components/admin/ui'
import { uploadProblem } from '~/lib/files'
import type { UploadStart } from '~/lib/files'

/** Above this a lost connection may be the plan's limit, cutting the upload off */
const FREE_PLAN_BYTES = 50_000_000

/** Why nothing came back: Storage hangs up on a file far over its limit */
function lostConnection(size: number): AdminApiError {
  return new AdminApiError(
    0,
    'network',
    size > FREE_PLAN_BYTES
      ? 'Mất kết nối khi đang gửi tệp. Hãy kiểm tra mạng rồi thử lại. Nếu vẫn vậy, có thể gói Supabase không nhận tệp lớn hơn 50 MB.'
      : 'Mất kết nối khi đang gửi tệp. Hãy kiểm tra mạng rồi thử lại.'
  )
}

/**
 * Sends the bytes straight to Storage. XHR is the only way to see how far an upload is.
 * Aborting the signal stops it with an AbortError, and Storage keeps nothing.
 */
export function sendFile(
  file: File,
  { uploadUrl, contentType, maxAge }: UploadStart,
  {
    signal,
    onProgress,
  }: { signal: AbortSignal; onProgress: (fraction: number) => void }
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const stop = () => xhr.abort()
    xhr.open('PUT', uploadUrl)
    xhr.setRequestHeader('Content-Type', contentType)
    xhr.setRequestHeader('Cache-Control', `max-age=${maxAge}`)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(event.loaded / event.total)
      }
    }
    xhr.onload = () => {
      const problem = uploadProblem(xhr.status, xhr.responseText)
      if (problem === null) resolve()
      else reject(new AdminApiError(xhr.status, 'upload_refused', problem))
    }
    xhr.onerror = () => reject(lostConnection(file.size))
    xhr.onabort = () => reject(new DOMException('Cancelled', 'AbortError'))
    xhr.onloadend = () => signal.removeEventListener('abort', stop)
    if (signal.aborted) {
      reject(new DOMException('Cancelled', 'AbortError'))
      return
    }
    signal.addEventListener('abort', stop)
    xhr.send(file)
  })
}
