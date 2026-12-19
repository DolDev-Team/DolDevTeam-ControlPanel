import 'server-only'
import { createHash } from 'node:crypto'
import { slugify } from '~/lib/fold'
import { IMAGE_MAX_PIXELS } from '~/lib/media'
import type { MediaItem } from '~/lib/media'
import type { Database } from './db/types'
import { RepositoryError, notFound } from './repositories/shared'
import type { Project } from './repositories/projects'
import {
  MEDIA_BUCKET,
  deleteObjects,
  listObjects,
  publicUrl,
  uploadObject,
} from './storage'

/**
 * The images of a project, one folder of Storage each. There is no table: everything
 * known about an image is in its file name, so the list and the files cannot disagree.
 */

/** The name changes with the content, so a copy can be kept for good */
const IMAGE_MAX_AGE = 31_536_000
const HASH_LENGTH = 16
const NAME_MAX = 60

const FILE_NAME =
  /^([0-9a-f]{16})-(\d{1,5})x(\d{1,5})-([a-z0-9-]+)\.(png|jpg|gif|webp|avif|svg)$/

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const AVIF_BRANDS = ['avif', 'avis']
/** An SVG may open with an XML declaration, comments or a doctype */
const SVG_START =
  /^\s*(?:<\?xml[^>]*\?>\s*|<!--[\s\S]*?-->\s*|<!doctype[^>]*>\s*)*<svg[\s>]/i
/** How much of a file is enough to recognise it as text */
const TEXT_SNIFF_BYTES = 4096

/** Whether the bytes hold this ASCII text at this offset */
function hasAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false
  for (let index = 0; index < text.length; index += 1) {
    if (bytes[offset + index] !== text.charCodeAt(index)) return false
  }
  return true
}

/** AVIF names itself in the brands of its `ftyp` box, not at a fixed offset */
function isAvif(bytes: Uint8Array): boolean {
  if (!hasAscii(bytes, 4, 'ftyp') || bytes.length < 12) return false
  const size =
    ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0
  const end = Math.min(size, bytes.length)
  // The major brand, then the compatible ones after the minor version
  for (let offset = 8; offset + 4 <= end; offset += 4) {
    if (offset === 12) continue
    if (AVIF_BRANDS.some((brand) => hasAscii(bytes, offset, brand))) return true
  }
  return false
}

/** What a file really is, from its bytes. Its name and declared type prove nothing */
export function sniffImage(
  bytes: Uint8Array
): { contentType: string; extension: string } | null {
  if (PNG.every((byte, index) => bytes[index] === byte)) {
    return { contentType: 'image/png', extension: 'png' }
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: 'image/jpeg', extension: 'jpg' }
  }
  if (hasAscii(bytes, 0, 'GIF87a') || hasAscii(bytes, 0, 'GIF89a')) {
    return { contentType: 'image/gif', extension: 'gif' }
  }
  if (hasAscii(bytes, 0, 'RIFF') && hasAscii(bytes, 8, 'WEBP')) {
    return { contentType: 'image/webp', extension: 'webp' }
  }
  if (isAvif(bytes)) return { contentType: 'image/avif', extension: 'avif' }
  const head = new TextDecoder().decode(bytes.subarray(0, TEXT_SNIFF_BYTES))
  return SVG_START.test(head.replace(/^\ufeff/, ''))
    ? { contentType: 'image/svg+xml', extension: 'svg' }
    : null
}

/** A file in the project's folder, or null for one this panel did not name */
function toItem(
  project: Pick<Project, 'slug'>,
  { name, size, createdAt }: { name: string; size: number; createdAt: string }
): MediaItem | null {
  const match = name.match(FILE_NAME)
  return (
    match && {
      file: name,
      url: publicUrl(MEDIA_BUCKET, `${project.slug}/${name}`),
      name: `${match[4]}.${match[5]}`,
      width: Number(match[2]),
      height: Number(match[3]),
      size,
      createdAt,
    }
  )
}

export async function listMedia(
  project: Pick<Project, 'slug'>
): Promise<MediaItem[]> {
  const files = await listObjects(MEDIA_BUCKET, project.slug)
  return files.flatMap((file) => toItem(project, file) ?? [])
}

/** A side the browser measured; 0 for anything that is not one */
function readPixels(value: string | null): number {
  const pixels = Number(value)
  return Number.isInteger(pixels) && pixels > 0 && pixels <= IMAGE_MAX_PIXELS
    ? pixels
    : 0
}

/** The name without its extension, in letters an address can hold */
function cleanName(encoded: string | null): string {
  let name: string
  try {
    name = decodeURIComponent(encoded ?? '')
  } catch {
    name = ''
  }
  return (
    slugify(name.replace(/\.[^.]*$/, ''))
      .slice(0, NAME_MAX)
      .replace(/-+$/, '') || 'anh'
  )
}

/** Adds an image. The same bytes again give the image that is already there */
export async function addMedia(
  project: Pick<Project, 'slug'>,
  bytes: Uint8Array,
  headers: Headers
): Promise<{ item: MediaItem; created: boolean }> {
  const type = sniffImage(bytes)
  if (!type) {
    throw new RepositoryError(
      'not_an_image',
      'Tệp này không phải ảnh PNG, JPG, GIF, WebP, AVIF hay SVG'
    )
  }
  const hash = createHash('sha256')
    .update(bytes)
    .digest('hex')
    .slice(0, HASH_LENGTH)
  const same = (await listMedia(project)).find(({ file }) =>
    file.startsWith(`${hash}-`)
  )
  if (same) return { item: same, created: false }
  const width = readPixels(headers.get('x-image-width'))
  const height = readPixels(headers.get('x-image-height'))
  const size = width && height ? `${width}x${height}` : '0x0'
  const name = `${hash}-${size}-${cleanName(headers.get('x-file-name'))}.${
    type.extension
  }`
  await uploadObject(MEDIA_BUCKET, `${project.slug}/${name}`, bytes, {
    contentType: type.contentType,
    maxAge: IMAGE_MAX_AGE,
  })
  const item = toItem(project, {
    name,
    size: bytes.length,
    createdAt: new Date().toISOString(),
  })
  if (!item) throw notFound()
  return { item, created: true }
}

/** Deletes an image nothing in the project shows any more, as a draft or published */
export async function deleteMedia(
  db: Database,
  project: Pick<Project, 'id' | 'slug' | 'iconUrl'>,
  file: string
): Promise<MediaItem> {
  const item = (await listMedia(project)).find((entry) => entry.file === file)
  if (!item) throw notFound()
  const documents = await db.select('documents', {
    columns: ['draft', 'published_value'],
    where: { project_id: project.id },
  })
  const isUsed =
    project.iconUrl === item.url ||
    documents.some((row) =>
      JSON.stringify([row.draft, row.published_value]).includes(file)
    )
  if (isUsed) {
    throw new RepositoryError(
      'in_use',
      'Ảnh này đang được dùng trong bản nháp hoặc bản đã xuất bản. Hãy thay ảnh ở đó trước.'
    )
  }
  await deleteObjects(MEDIA_BUCKET, [`${project.slug}/${file}`])
  return item
}
