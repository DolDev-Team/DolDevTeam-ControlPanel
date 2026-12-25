import { z } from 'zod'
import { formatBytes } from './media'
import { PLATFORMS, PLATFORM_LABELS } from './platforms'
import type { Layer, Platform } from './platforms'
// Zod answers in Vietnamese once this has loaded
import './schema'

/**
 * Files a project hands out: installers, documents, data an app downloads. Pure, so the
 * browser refuses a file with the same rules the server does, before sending anything.
 */

/** The size is kept in a Postgres integer, which ends one byte below 2 GB */
export const FILE_MAX_BYTES = 2 ** 31 - 1
export const FILE_NAME_MAX = 200
export const FILE_VERSION_MAX = 40
export const FILE_NOTE_MAX = 500

const GIGABYTE = 1_000_000_000
const SAFE_BASE_MAX = 80
const TYPE_MAX = 200
const TICKET_MAX = 8000

/** One file of a project, as the list shows it */
export interface ProjectFile {
  id: string
  name: string
  /** Where anyone can download it */
  url: string
  size: number
  contentType: string
  /** null is for every platform */
  platform: Platform | null
  version: string | null
  note: string | null
  createdAt: string
  createdBy: string | null
}

/** What the browser needs to send the bytes, and to say that it has */
export interface UploadStart {
  uploadUrl: string
  /** The one type Storage takes at that address */
  contentType: string
  /** Seconds a browser and the CDN may keep a copy */
  maxAge: number
  /** Handed back once the bytes have arrived */
  ticket: string
}

/** What a browser downloads and never runs, whatever is inside */
const PLAIN_BYTES = 'application/octet-stream'

/** Types worth naming: a phone installs an APK, a browser opens a PDF */
const CONTENT_TYPES: Record<string, string> = {
  apk: 'application/vnd.android.package-archive',
  dmg: 'application/x-apple-diskimage',
  zip: 'application/zip',
  gz: 'application/gzip',
  tgz: 'application/gzip',
  pdf: 'application/pdf',
  json: 'application/json',
  txt: 'text/plain',
  md: 'text/plain',
  csv: 'text/csv',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
}

/** Everything the bucket takes, so Storage refuses the rest by itself */
export const FILE_CONTENT_TYPES = [
  ...new Set([PLAIN_BYTES, ...Object.values(CONTENT_TYPES)]),
]

/** Pages and scripts: on a public address, a browser would run them */
const RUNNABLE_EXTENSIONS = [
  'html',
  'htm',
  'shtml',
  'xhtml',
  'xht',
  'mhtml',
  'mht',
  'svg',
  'svgz',
  'xml',
  'xsl',
  'xslt',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'wasm',
  'swf',
]

const RUNNABLE_TYPES = [
  'text/html',
  'application/xhtml+xml',
  'multipart/related',
  'message/rfc822',
  'image/svg+xml',
  'text/xml',
  'application/xml',
  'text/xsl',
  'application/xslt+xml',
  'text/javascript',
  'application/javascript',
  'application/x-javascript',
  'text/ecmascript',
  'application/ecmascript',
  'application/wasm',
  'application/x-shockwave-flash',
]

export const RUNNABLE_MESSAGE =
  'Không nhận tệp HTML, SVG, XML hay JavaScript, vì trình duyệt sẽ chạy nó. Hãy nén thành .zip rồi tải lên.'

/** A type without its parameters, the way two of them can be compared */
export function essenceOf(type: string): string {
  return type.split(';')[0].trim().toLowerCase()
}

/**
 * The name a file has in its address: plain letters, which is all Storage takes, with
 * its capitals and its version kept. 'Dol Share 1.2 (đẹp).dmg' becomes
 * 'Dol-Share-1.2-dep.dmg'.
 */
export function safeFileName(name: string): string {
  const plain = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/[-._]+$/, '')
  const extension = extensionOf(plain)
  const base =
    (extension ? plain.slice(0, -extension.length - 1) : plain)
      .replace(/\.{2,}/g, '.')
      .replace(/-+(?=\.)/g, '')
      .replace(/^[-._]+/, '')
      .slice(0, SAFE_BASE_MAX)
      .replace(/[-._]+$/, '') || 'tep'
  return extension ? `${base}.${extension}` : base
}

/** What follows the last dot, or nothing when that is no extension */
function extensionOf(name: string): string {
  return name.match(/\.([A-Za-z0-9]{1,16})$/)?.[1] ?? ''
}

/**
 * The type a file is stored under, or null for one a browser would run. It comes from the
 * name in the address, never from what the sender claims; a claim can only refuse.
 */
export function contentTypeOf(name: string, claimed: string): string | null {
  const extension = extensionOf(safeFileName(name)).toLowerCase()
  if (
    RUNNABLE_EXTENSIONS.includes(extension) ||
    RUNNABLE_TYPES.includes(essenceOf(claimed))
  ) {
    return null
  }
  return Object.hasOwn(CONTENT_TYPES, extension)
    ? CONTENT_TYPES[extension]
    : PLAIN_BYTES
}

/** An empty box is no value, which the database keeps as null */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null)

const detailsShape = {
  platform: z.enum(PLATFORMS).nullable(),
  version: optionalText(FILE_VERSION_MAX),
  note: optionalText(FILE_NOTE_MAX),
}

/** What people write about a file, and may change later */
export const fileDetailsSchema = z.object(detailsShape).strict()

export type FileDetails = z.output<typeof fileDetailsSchema>

/** Characters that hide, or turn the rest of a name around so .exe reads as .txt */
const INVISIBLE =
  /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g

/** A file somebody is about to send */
export const newFileSchema = z
  .object({
    name: z
      .string()
      .transform((value) => value.replace(INVISIBLE, '').trim())
      .pipe(z.string().min(1, 'Tệp này không có tên').max(FILE_NAME_MAX)),
    size: z
      .number()
      .int()
      .min(1, 'Tệp này trống')
      .max(FILE_MAX_BYTES, 'Tệp này lớn hơn 2 GB'),
    /** What the browser takes it for. Empty when it does not know */
    type: z.string().max(TYPE_MAX),
    ...detailsShape,
  })
  .strict()
  .superRefine(({ name, type }, context) => {
    if (contentTypeOf(name, type) === null) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['name'],
        message: RUNNABLE_MESSAGE,
      })
    }
  })

export type NewFile = z.output<typeof newFileSchema>

export const finishUploadSchema = z
  .object({ ticket: z.string().min(1).max(TICKET_MAX) })
  .strict()

/** Whose permission a file falls under: its platform's, or everyone's */
export function fileLayer({ platform }: Pick<FileDetails, 'platform'>): Layer {
  return platform ?? 'base'
}

/** Whom a file is for, in words */
export function platformName(platform: Platform | null): string {
  return platform ? PLATFORM_LABELS[platform] : 'Mọi nền tảng'
}

/** 1,4 GB, 6,2 MB or 480 KB */
export function formatFileSize(bytes: number): string {
  if (bytes < GIGABYTE) return formatBytes(bytes)
  const text = (bytes / GIGABYTE).toFixed(1).replace('.0', '')
  return `${text.replace('.', ',')} GB`
}

export const PLAN_LIMIT_MESSAGE =
  'Supabase không nhận tệp lớn thế này. Gói Free nhận tệp tới 50 MB; gói trả phí đổi được mức này trong Supabase, mục Storage > Settings.'

/** The status that counts: Storage often answers 400 and names the real one inside */
function innerStatus(status: number, text: string): number {
  try {
    const body: unknown = JSON.parse(text)
    const inner = Number((body as { statusCode?: unknown } | null)?.statusCode)
    return Number.isInteger(inner) && inner >= 400 ? inner : status
  } catch {
    return status
  }
}

/** Why Storage did not take a file, in words for whoever sent it. null when it did */
export function uploadProblem(status: number, text: string): string | null {
  if (status >= 200 && status < 300) return null
  switch (innerStatus(status, text)) {
    case 413:
      return PLAN_LIMIT_MESSAGE
    case 415:
      return 'Supabase Storage không nhận loại tệp này.'
    case 400:
    case 401:
    case 403:
      return 'Địa chỉ tải lên không còn dùng được. Hãy tải lại từ đầu.'
    default:
      return 'Supabase Storage đang gặp sự cố, hãy thử lại sau ít phút.'
  }
}
