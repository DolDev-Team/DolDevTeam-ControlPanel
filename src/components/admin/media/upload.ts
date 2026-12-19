import {
  isSessionExpired,
  networkError,
  parseAdminBody,
  requestRelogin,
} from '~/components/admin/ui'
import { UPLOAD_MAX_BYTES, UPLOAD_MAX_EDGE } from '~/lib/media'
import type { MediaItem } from '~/lib/media'

const WEBP_QUALITY = 0.86
const SHRINK_STEP = 0.8
const SHRINK_ATTEMPTS = 5

interface ImageSize {
  width: number
  height: number
}

export interface UploadResult {
  item: MediaItem
  created: boolean
  /** Present when the browser made the file smaller before sending it */
  optimized?: { from: number; to: number }
}

/** Size after fitting the long edge within `maxEdge`, never enlarging */
export function fitWithin(size: ImageSize, maxEdge: number): ImageSize {
  const longEdge = Math.max(size.width, size.height)
  if (longEdge <= maxEdge) return size
  const scale = maxEdge / longEdge
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  }
}

/**
 * Whether the browser should re-encode the file first. SVG never: it has no pixels to
 * shrink. A GIF within the limit keeps its bytes, since WebP made here would lose the
 * animation.
 */
export function needsOptimizing(
  file: { type: string; size: number },
  size: ImageSize | null
): boolean {
  if (file.type === 'image/svg+xml' || size === null) return false
  if (file.size > UPLOAD_MAX_BYTES) return true
  if (file.type === 'image/gif') return false
  return Math.max(size.width, size.height) > UPLOAD_MAX_EDGE
}

/** Loads an address to learn its size. null when it does not load as an image */
export function measureImage(
  url: string,
  timeoutMs = 10_000
): Promise<ImageSize | null> {
  return new Promise((resolve) => {
    const image = new window.Image()
    const timeout = window.setTimeout(() => {
      image.src = ''
      resolve(null)
    }, timeoutMs)
    image.onload = () => {
      window.clearTimeout(timeout)
      resolve(
        image.naturalWidth > 0
          ? { width: image.naturalWidth, height: image.naturalHeight }
          : null
      )
    }
    image.onerror = () => {
      window.clearTimeout(timeout)
      resolve(null)
    }
    image.src = url
  })
}

async function measureFile(file: Blob): Promise<ImageSize | null> {
  const url = URL.createObjectURL(file)
  try {
    return await measureImage(url)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** A canvas as a file. Safari cannot encode WebP and silently gives PNG */
async function encodeCanvas(canvas: HTMLCanvasElement): Promise<Blob | null> {
  const encode = (type: string) =>
    new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, type, WEBP_QUALITY)
    )
  const webp = await encode('image/webp')
  return webp?.type === 'image/webp' ? webp : encode('image/jpeg')
}

interface Prepared {
  file: Blob
  size: ImageSize | null
  optimized?: UploadResult['optimized']
}

/**
 * Scales down in the browser until the file fits. One that cannot be decoded goes up
 * unchanged, for the server to judge.
 */
async function shrink(file: File, original: ImageSize): Promise<Prepared> {
  const unchanged: Prepared = { file, size: original }
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return unchanged
  }
  try {
    let target = fitWithin(original, UPLOAD_MAX_EDGE)
    for (let attempt = 0; attempt < SHRINK_ATTEMPTS; attempt += 1) {
      const canvas = document.createElement('canvas')
      canvas.width = target.width
      canvas.height = target.height
      const context = canvas.getContext('2d')
      if (!context) return unchanged
      context.drawImage(bitmap, 0, 0, target.width, target.height)
      const blob = await encodeCanvas(canvas)
      if (!blob) return unchanged
      if (blob.size <= UPLOAD_MAX_BYTES) {
        // A screenshot of flat colour can grow; the smaller file wins
        if (blob.size >= file.size && file.size <= UPLOAD_MAX_BYTES) {
          return unchanged
        }
        return {
          file: blob,
          size: target,
          optimized: { from: file.size, to: blob.size },
        }
      }
      target = fitWithin(
        target,
        Math.max(target.width, target.height) * SHRINK_STEP
      )
    }
    return unchanged
  } finally {
    bitmap.close()
  }
}

/** Sends the bytes through XHR, the only way to see how far an upload is */
function send(
  path: string,
  name: string,
  { file, size }: Prepared,
  onProgress: (fraction: number) => void
): Promise<UploadResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/admin${path}`)
    xhr.setRequestHeader(
      'Content-Type',
      file.type || 'application/octet-stream'
    )
    // A header cannot carry Vietnamese letters
    xhr.setRequestHeader('x-file-name', encodeURIComponent(name))
    if (size) {
      xhr.setRequestHeader('x-image-width', String(size.width))
      xhr.setRequestHeader('x-image-height', String(size.height))
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(event.loaded / event.total)
      }
    }
    xhr.onerror = () => reject(networkError())
    xhr.onabort = () => reject(networkError())
    xhr.onload = () => {
      try {
        resolve(parseAdminBody<UploadResult>(xhr.status, xhr.responseText))
      } catch (error) {
        reject(error)
      }
    }
    xhr.send(file)
  })
}

/**
 * Uploads one image to a project. Large ones are scaled down first, the size always
 * travels along, and an expired session goes through the re-login dialog and tries once
 * more. The same image twice gives the same file, with `created` false.
 */
export async function uploadImage(
  path: string,
  file: File,
  onProgress: (fraction: number) => void
): Promise<UploadResult> {
  const size = await measureFile(file)
  const prepared: Prepared =
    size && needsOptimizing(file, size)
      ? await shrink(file, size)
      : { file, size }
  const attempt = () => send(path, file.name, prepared, onProgress)
  let result: UploadResult
  try {
    result = await attempt()
  } catch (error) {
    if (!isSessionExpired(error) || !(await requestRelogin())) throw error
    result = await attempt()
  }
  return { ...result, optimized: prepared.optimized }
}
