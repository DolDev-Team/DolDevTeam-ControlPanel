/** Images of a project, as the server lists them and the picker shows them */

export interface MediaItem {
  /** The file's name in the project's folder, which is also how it is deleted */
  file: string
  url: string
  /** What people called it, as far as an address can hold it */
  name: string
  /** 0 when the browser could not measure it, as with some SVG files */
  width: number
  height: number
  size: number
  createdAt: string
}

export const UPLOAD_MAX_BYTES = 4_000_000
/** An image larger than this on a side is scaled down before it is sent */
export const UPLOAD_MAX_EDGE = 2400
export const IMAGE_MAX_PIXELS = 20_000

export const IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/svg+xml',
]

/** 6,2 MB or 480 KB, with the Vietnamese decimal comma */
export function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000) {
    const text = (bytes / 1_000_000).toFixed(1).replace('.0', '')
    return `${text.replace('.', ',')} MB`
  }
  return `${Math.max(1, Math.round(bytes / 1000))} KB`
}
