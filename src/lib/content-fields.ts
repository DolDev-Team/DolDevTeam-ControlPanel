import { z } from 'zod'
import { DATETIME_MESSAGE, formatInstant } from './fields'
import {
  URL_MAX_LENGTH,
  isCalendarDate,
  isContactUrl,
  isImageRef,
} from './links'
import { isPlainObject, stableJson } from './objects'
import { isHttpUrl } from './schema'
import { parseTimestamp } from './timestamps'
import { VERSION_MESSAGE, isVersion } from './versions'

/**
 * Content described as data: texts in two languages, images, and lists of things that
 * have fields of their own. One description gives the form, the check on the server,
 * the reading of what is stored and the list of changes. It is what `fields.ts` is for
 * settings, for values that have structure instead of a layer per platform.
 *
 * Values never hold null: an empty text is '', an empty list []. Every declared field
 * is present, so a form can tell what changed by comparing.
 */

export interface LocalizedText {
  vi: string
  en: string
}

/** An image whose size the page needs before it has loaded */
export interface SizedImage {
  url: string
  width: number
  height: number
}

interface Named {
  /** The name in the stored value. Whatever reads the content knows it: it never changes */
  key: string
  label: string
  help?: string
}

export type TextFormat =
  | 'email'
  | 'url'
  | 'contact'
  | 'date'
  /** An instant, kept as UTC ISO text and typed in the zone of whoever is looking */
  | 'datetime'
  /** `1.2` or `1.2.3` */
  | 'version'
  /** A whole number from 0 to 100, as text: '' is not the same as '0' */
  | 'percentage'

export interface TextContent extends Named {
  type: 'text'
  required?: boolean
  multiline?: boolean
  format?: TextFormat
  /** A shape of its own, with the sentence shown when it does not fit */
  pattern?: { test: RegExp; message: string }
  maxLength?: number
  placeholder?: string
  /**
   * Why this may not change any more, going by its row as it is published now, or null
   * while it still may. Only for a field of a list with pages.
   */
  lock?(live: ContentObject): string | null
}

export interface LocalizedContent extends Named {
  type: 'localized'
  /** At least one language; the website shows that one for both */
  required?: boolean
  multiline?: boolean
  /** Title markup: *emphasis*, ~ for a space that does not break, Enter for a new line */
  markup?: boolean
  maxLength?: number
}

export interface ImageContent extends Named {
  type: 'image'
  required?: boolean
  /** Keeps width and height with the address: the value is then a SizedImage */
  sized?: boolean
}

export interface BooleanContent extends Named {
  type: 'boolean'
}

export interface ContentOption {
  value: string
  label: string
  help?: string
}

export interface SelectContent extends Named {
  type: 'select'
  options: ContentOption[]
  /** The choice of nothing, stored as ''. Without it something must be chosen */
  none?: string
}

export interface ChoicesContent extends Named {
  type: 'choices'
  options: ContentOption[]
}

/** Items of another list of the same document, by id, in the order they were picked */
export interface ReferencesContent extends Named {
  type: 'references'
  /** The key of that list at the top of the document */
  to: string
}

/** Addresses made from the values around it, to copy somewhere. Nothing is stored */
export interface LinksContent {
  type: 'links'
  label: string
  help?: string
  /** Paths on the website */
  links(siblings: ContentObject): { label: string; path: string }[]
}

export interface GroupContent extends Named {
  type: 'group'
  fields: ContentField[]
}

export interface ContentBadge {
  label: string
  tone?: 'neutral' | 'success' | 'warning'
}

export interface ListContent extends Named {
  type: 'list'
  /** What one row holds: a value, or a group */
  of: ContentField
  /** What one row is called: 'Tính năng' */
  itemLabel: string
  /**
   * The text of a row that names it, where rows are groups with many fields. They are
   * then drawn folded, under that name.
   */
  titleKey?: string
  min?: number
  max?: number
  /**
   * Set when rows are things with a name, edited one at a time. Each then keeps an
   * `id` through renaming and reordering. `of` has to be made with `pageFields`.
   */
  pages?: {
    /** The field that names a row */
    titleKey: string
    tabs: ContentTab[]
    /** What a new row starts with, where that is not simply empty */
    initial?: ContentObject
    /** Why a row may not be deleted, going by it as it is published now */
    lock?(live: ContentObject): string | null
    /** The page of the website that shows a row */
    path?(item: ContentObject): string
    summary?(item: ContentObject): { image?: string; badges?: ContentBadge[] }
  }
}

export type ContentField =
  | TextContent
  | LocalizedContent
  | ImageContent
  | BooleanContent
  | SelectContent
  | ChoicesContent
  | ReferencesContent
  | LinksContent
  | GroupContent
  | ListContent

type StoredField = Exclude<ContentField, LinksContent>

export interface ContentSection {
  title: string
  description?: string
  fields: ContentField[]
}

export interface ContentTab {
  id: string
  label: string
  sections: ContentSection[]
}

export type ContentObject = Record<string, unknown>

/** Every field on these tabs, in the order people meet them */
export function tabFields(tabs: ContentTab[]): ContentField[] {
  return tabs.flatMap(({ sections }) =>
    sections.flatMap(({ fields }) => fields)
  )
}

function isStored(field: ContentField): field is StoredField {
  return field.type !== 'links'
}

/** A row of a list people open one at a time, from the tabs it is edited on */
export function pageList(
  list: Omit<ListContent, 'type' | 'of' | 'pages'> & {
    pages: NonNullable<ListContent['pages']>
  }
): ListContent {
  return {
    ...list,
    type: 'list',
    of: {
      type: 'group',
      key: '',
      label: list.itemLabel,
      fields: tabFields(list.pages.tabs),
    },
  }
}

const EMPTY_IMAGE: SizedImage = { url: '', width: 0, height: 0 }

/** The value of a field nobody has filled in */
export function emptyContent(field: ContentField): unknown {
  switch (field.type) {
    case 'text':
      return ''
    case 'localized':
      return { vi: '', en: '' }
    case 'image':
      return field.sized ? EMPTY_IMAGE : ''
    case 'boolean':
      return false
    case 'select':
      return field.none === undefined ? field.options[0]?.value ?? '' : ''
    case 'choices':
    case 'references':
    case 'list':
      return []
    case 'group':
      return emptyObject(field.fields)
    case 'links':
      return undefined
  }
}

export function emptyObject(fields: ContentField[]): ContentObject {
  return Object.fromEntries(
    fields.filter(isStored).map((field) => [field.key, emptyContent(field)])
  )
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function readTexts(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function readSize(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/**
 * A stored value in the shape the code has today. It never throws: what is missing or
 * of another type becomes empty, and what nobody declares any more is left out, so an
 * old version can still be opened and restored.
 */
export function readContent(field: ContentField, value: unknown): unknown {
  switch (field.type) {
    case 'text':
      return readText(value)
    case 'localized': {
      const stored = isPlainObject(value) ? value : {}
      return { vi: readText(stored.vi), en: readText(stored.en) }
    }
    case 'image': {
      if (!field.sized) return readText(value)
      const stored = isPlainObject(value) ? value : {}
      return {
        url: readText(stored.url),
        width: readSize(stored.width),
        height: readSize(stored.height),
      }
    }
    case 'boolean':
      return value === true
    case 'select':
      return field.options.some((option) => option.value === value)
        ? value
        : emptyContent(field)
    case 'choices': {
      const chosen = readTexts(value)
      // In the order of the options, so ticking twice comes back to the same value
      return field.options
        .map((option) => option.value)
        .filter((option) => chosen.includes(option))
    }
    case 'references':
      return readTexts(value)
    case 'group':
      return readObject(field.fields, value)
    case 'list': {
      const rows: unknown[] = Array.isArray(value) ? value : []
      return rows.map((row, index) => {
        const item = readContent(field.of, row)
        if (!field.pages) return item
        const id = isPlainObject(row) ? readText(row.id) : ''
        return { id: id || `item-${index + 1}`, ...(item as ContentObject) }
      })
    }
    case 'links':
      return undefined
  }
}

export function readObject(
  fields: ContentField[],
  value: unknown
): ContentObject {
  const stored = isPlainObject(value) ? value : {}
  return Object.fromEntries(
    fields
      .filter(isStored)
      .map((field) => [
        field.key,
        readContent(
          field,
          Object.hasOwn(stored, field.key) ? stored[field.key] : undefined
        ),
      ])
  )
}

const TEXT_MAX = 300
const MULTILINE_MAX = 20_000
const LIST_MAX = 200
const ID_MAX = 64
const PIXELS_MAX = 20_000

const REQUIRED = 'Hãy nhập nội dung này'
const IMAGE_REQUIRED = 'Hãy chọn một ảnh'
const BAD_IMAGE =
  'Ảnh phải là địa chỉ https:// hoặc đường dẫn trong website, bắt đầu bằng /'

const FORMATS: Record<
  TextFormat,
  { test: (value: string) => boolean; message: string }
> = {
  email: {
    test: (value) => z.string().email().safeParse(value).success,
    message: 'Email không hợp lệ',
  },
  url: {
    test: isHttpUrl,
    message: 'Địa chỉ phải bắt đầu bằng http:// hoặc https://',
  },
  contact: {
    test: isContactUrl,
    message: 'Liên kết phải là http(s)://, mailto: hoặc tel:',
  },
  date: { test: isCalendarDate, message: 'Ngày này không có trên lịch' },
  datetime: {
    test: (value) => parseTimestamp(value) !== null,
    message: DATETIME_MESSAGE,
  },
  version: { test: isVersion, message: VERSION_MESSAGE },
  percentage: {
    test: (value) => /^(?:100|[1-9]?\d)$/.test(value),
    message: 'Hãy nhập một số nguyên từ 0 đến 100',
  },
}

function lengthOf(field: TextContent | LocalizedContent): number {
  if (field.maxLength !== undefined) return field.maxLength
  if (field.type === 'text' && field.format) return URL_MAX_LENGTH
  return field.multiline || field.type === 'localized'
    ? MULTILINE_MAX
    : TEXT_MAX
}

/** Trimmed, and composed, so the same Vietnamese word always compares equal */
function cleanText(max: number) {
  return z
    .string()
    .trim()
    .max(max)
    .transform((value) => value.normalize('NFC'))
}

const unknownOption = { message: 'Giá trị không nằm trong danh sách cho phép' }

type ContentSchema = z.ZodType<unknown, z.ZodTypeDef, unknown>

/** The check for one field, as the server runs it and the form repeats it */
export function contentSchema(field: ContentField): ContentSchema {
  switch (field.type) {
    case 'text': {
      const text = cleanText(lengthOf(field)).superRefine((value, context) => {
        const fail = (message: string) =>
          context.addIssue({ code: z.ZodIssueCode.custom, message })
        if (value === '') {
          if (field.required) fail(REQUIRED)
          return
        }
        const format = field.format && FORMATS[field.format]
        if (format && !format.test(value)) fail(format.message)
        else if (field.pattern && !field.pattern.test.test(value)) {
          fail(field.pattern.message)
        }
      })
      // One spelling for one instant, so the same moment always compares equal
      return field.format === 'datetime'
        ? text.transform((value) => parseTimestamp(value) ?? value)
        : text
    }
    case 'localized': {
      const text = cleanText(lengthOf(field))
      return z
        .object({ vi: text, en: text })
        .strict()
        .refine(({ vi, en }) => !field.required || vi !== '' || en !== '', {
          message: 'Hãy nhập ít nhất một ngôn ngữ',
        })
    }
    case 'image': {
      const url = z
        .string()
        .trim()
        .max(URL_MAX_LENGTH)
        .refine((value) => value !== '' || !field.required, {
          message: IMAGE_REQUIRED,
        })
        .refine((value) => value === '' || isImageRef(value), {
          message: BAD_IMAGE,
        })
      if (!field.sized) return url
      const pixels = z.number().int().min(0).max(PIXELS_MAX)
      return z
        .object({ url, width: pixels, height: pixels })
        .strict()
        .refine(
          ({ url: address, width, height }) =>
            address === '' || (width > 0 && height > 0),
          { message: 'Không đọc được kích thước của ảnh này, hãy chọn lại ảnh' }
        )
    }
    case 'boolean':
      return z.boolean()
    case 'select':
      return z
        .string()
        .refine(
          (value) =>
            (value === '' && field.none !== undefined) ||
            field.options.some((option) => option.value === value),
          unknownOption
        )
    case 'choices':
      return z
        .array(z.string())
        .max(field.options.length)
        .refine(
          (values) =>
            values.every((value) =>
              field.options.some((option) => option.value === value)
            ),
          unknownOption
        )
        .transform((values) => readContent(field, values))
    case 'references':
      return z.array(z.string().min(1).max(ID_MAX)).max(LIST_MAX)
    case 'group':
      return objectSchema(field.fields)
    case 'list': {
      const row = field.pages
        ? objectSchema((field.of as GroupContent).fields, {
            id: z.string().min(1).max(ID_MAX),
          })
        : contentSchema(field.of)
      return z
        .array(row)
        .min(field.min ?? 0, `Cần ít nhất ${field.min} mục`)
        .max(field.max ?? LIST_MAX)
        .superRefine((rows, context) => {
          if (!field.pages) return
          const ids = rows.map((item) => (item as { id: string }).id)
          if (new Set(ids).size === ids.length) return
          context.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Có hai mục trùng mã, hãy xoá một mục rồi thêm lại',
          })
        })
    }
    case 'links':
      return z.undefined()
  }
}

export function objectSchema(
  fields: ContentField[],
  extra: z.ZodRawShape = {}
): z.ZodType<ContentObject, z.ZodTypeDef, unknown> {
  return z
    .object({
      ...extra,
      ...Object.fromEntries(
        fields
          .filter(isStored)
          .map((field) => [field.key, contentSchema(field)])
      ),
    })
    .strict()
}

/** What a row of a list is called, also before it has a name */
export function itemTitle(
  field: ListContent,
  item: unknown,
  index: number
): string {
  const titleKey = field.pages?.titleKey ?? field.titleKey
  const value = titleKey
    ? (item as ContentObject | undefined)?.[titleKey]
    : undefined
  const text = isPlainObject(value)
    ? readText(value.vi) || readText(value.en)
    : readText(value)
  return text.trim() || `${field.itemLabel} ${index + 1}`
}

/** One line of "what changes": where, from and to */
export interface ContentChange {
  label: string
  before: string
  after: string
}

const EMPTY = 'Để trống'
const ABSENT = 'Chưa có'
const ADDED = 'Thêm mới'
const REMOVED = 'Đã xoá'
const LANGUAGES = [
  { lang: 'vi', label: 'Tiếng Việt' },
  { lang: 'en', label: 'Tiếng Anh' },
] as const

/** The lists references point into, to name what they refer to */
interface Roots {
  fields: ContentField[]
  before: ContentObject
  after: ContentObject
}

function optionLabel(options: ContentOption[], value: unknown): string {
  return (
    options.find((option) => option.value === value)?.label ?? String(value)
  )
}

/** A value as people read it, on one line or a few */
function describe(field: ContentField, value: unknown, roots: Roots): string {
  switch (field.type) {
    case 'text': {
      const text = readText(value)
      if (text === '') return EMPTY
      if (field.format === 'datetime') return formatInstant(text)
      return field.format === 'percentage' ? `${text}%` : text
    }
    case 'localized': {
      const { vi, en } = value as LocalizedText
      return vi || en || EMPTY
    }
    case 'image':
      return (
        (field.sized ? (value as SizedImage).url : readText(value)) || EMPTY
      )
    case 'boolean':
      return value === true ? 'Bật' : 'Tắt'
    case 'select':
      return value === ''
        ? field.none ?? EMPTY
        : optionLabel(field.options, value)
    case 'choices':
      return (
        (value as string[])
          .map((item) => optionLabel(field.options, item))
          .join(', ') || EMPTY
      )
    case 'references': {
      const list = roots.fields.find(
        (candidate): candidate is ListContent =>
          candidate.type === 'list' && candidate.key === field.to
      )
      const items = [
        ...(roots.after[field.to] as ContentObject[]),
        ...(roots.before[field.to] as ContentObject[]),
      ]
      const names = (value as string[]).map((id) => {
        const index = items.findIndex((item) => item.id === id)
        return list && index !== -1
          ? itemTitle(list, items[index], index)
          : 'Mục không còn'
      })
      return names.join(', ') || EMPTY
    }
    case 'group':
      return (
        field.fields
          .filter(isStored)
          .map((inner) =>
            describe(inner, (value as ContentObject)[inner.key], roots)
          )
          .filter((text) => text !== EMPTY)
          .join(' · ') || EMPTY
      )
    case 'list': {
      const rows = value as unknown[]
      return rows.length === 0
        ? EMPTY
        : rows.map((row) => describe(field.of, row, roots)).join(', ')
    }
    case 'links':
      return ''
  }
}

function same(a: unknown, b: unknown): boolean {
  return stableJson(a) === stableJson(b)
}

/**
 * Pairs the rows of two versions of a list with no ids: the longest run of unchanged
 * rows stays put, and between two of those the first row that went is read as having
 * become the first one that came.
 */
function alignRows(
  before: unknown[],
  after: unknown[]
): { old: number | null; next: number | null }[] {
  const a = before.map(stableJson)
  const b = after.map(stableJson)
  const lengths = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0)
  )
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lengths[i][j] =
        a[i] === b[j]
          ? lengths[i + 1][j + 1] + 1
          : Math.max(lengths[i + 1][j], lengths[i][j + 1])
    }
  }
  const pairs: { old: number | null; next: number | null }[] = []
  let gone: number[] = []
  let come: number[] = []
  const flush = () => {
    const count = Math.max(gone.length, come.length)
    for (let index = 0; index < count; index += 1) {
      pairs.push({ old: gone[index] ?? null, next: come[index] ?? null })
    }
    gone = []
    come = []
  }
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      flush()
      i += 1
      j += 1
    } else if (
      j >= b.length ||
      (i < a.length && lengths[i + 1][j] >= lengths[i][j + 1])
    ) {
      gone.push(i)
      i += 1
    } else {
      come.push(j)
      j += 1
    }
  }
  flush()
  return pairs
}

function diffPages(
  field: ListContent,
  before: ContentObject[],
  after: ContentObject[],
  trail: string[],
  roots: Roots
): ContentChange[] {
  const label = (...names: string[]) => [...trail, ...names].join(' › ')
  const inAfter = new Set(after.map(({ id }) => id))
  const inBefore = new Map(before.map((item) => [item.id, item]))
  const removed = before.flatMap((item, index) =>
    inAfter.has(item.id)
      ? []
      : [
          {
            label: label(itemTitle(field, item, index)),
            before: 'Đang có',
            after: REMOVED,
          },
        ]
  )
  const changed = after.flatMap((item, index) => {
    const name = itemTitle(field, item, index)
    const old = inBefore.get(item.id)
    return old
      ? diff(field.of, old, item, [...trail, name], roots)
      : [{ label: label(name), before: ABSENT, after: ADDED }]
  })
  const kept = (items: ContentObject[]) =>
    items.filter(({ id }) => inAfter.has(id) && inBefore.has(id))
  const order = (items: ContentObject[]) =>
    items.map((item) => itemTitle(field, item, after.indexOf(item))).join(', ')
  const oldOrder = kept(before)
  const newOrder = kept(after)
  const moved = !same(
    oldOrder.map(({ id }) => id),
    newOrder.map(({ id }) => id)
  )
  return [
    ...removed,
    ...changed,
    ...(moved
      ? [
          {
            label: label('Thứ tự'),
            before: order(oldOrder),
            after: order(newOrder),
          },
        ]
      : []),
  ]
}

function diff(
  field: ContentField,
  before: unknown,
  after: unknown,
  trail: string[],
  roots: Roots
): ContentChange[] {
  if (same(before, after)) return []
  const label = trail.join(' › ')
  switch (field.type) {
    case 'localized':
      return LANGUAGES.flatMap(({ lang, label: language }) => {
        const old = (before as LocalizedText)[lang]
        const next = (after as LocalizedText)[lang]
        return old === next
          ? []
          : [
              {
                label: `${label} (${language})`,
                before: old || EMPTY,
                after: next || EMPTY,
              },
            ]
      })
    case 'group':
      return diffObject(
        field.fields,
        before as ContentObject,
        after as ContentObject,
        trail,
        roots
      )
    case 'list': {
      if (field.pages) {
        return diffPages(
          field,
          before as ContentObject[],
          after as ContentObject[],
          trail,
          roots
        )
      }
      const old = before as unknown[]
      const next = after as unknown[]
      return alignRows(old, next).flatMap(({ old: from, next: to }) => {
        const index = to ?? from ?? 0
        const name = itemTitle(
          field,
          to === null ? old[index] : next[index],
          index
        )
        if (from !== null && to !== null) {
          return diff(field.of, old[from], next[to], [...trail, name], roots)
        }
        return [
          {
            label: `${label} › ${name}`,
            before:
              from === null ? ABSENT : describe(field.of, old[from], roots),
            after: to === null ? REMOVED : describe(field.of, next[to], roots),
          },
        ]
      })
    }
    default:
      return [
        {
          label,
          before: describe(field, before, roots),
          after: describe(field, after, roots),
        },
      ]
  }
}

function diffObject(
  fields: ContentField[],
  before: ContentObject,
  after: ContentObject,
  trail: string[],
  roots: Roots
): ContentChange[] {
  return fields
    .filter(isStored)
    .flatMap((field) =>
      diff(
        field,
        before[field.key],
        after[field.key],
        [...trail, field.label],
        roots
      )
    )
}

/**
 * Every difference between two versions of a document, in the order of its form. Two
 * versions that differ always give at least one line: permissions are checked on it.
 */
export function diffContent(
  fields: ContentField[],
  before: ContentObject,
  after: ContentObject
): ContentChange[] {
  if (same(before, after)) return []
  const changes = diffObject(fields, before, after, [], {
    fields,
    before,
    after,
  })
  return changes.length > 0
    ? changes
    : [{ label: 'Nội dung', before: 'Bản cũ', after: 'Bản mới' }]
}

/** A refusal tied to one field, by its path in the value */
export interface ContentIssue {
  path: string
  message: string
}

/** What a new version does to rows and fields that what is published has locked */
export function lockedIssues(
  fields: ContentField[],
  live: ContentObject,
  next: ContentObject
): ContentIssue[] {
  return fields.flatMap((field) => {
    if (field.type !== 'list' || !field.pages) return []
    const { tabs, lock } = field.pages
    const guarded = tabFields(tabs).filter(
      (inner): inner is TextContent =>
        inner.type === 'text' && inner.lock !== undefined
    )
    const items = next[field.key] as ContentObject[]
    return (live[field.key] as ContentObject[]).flatMap((before, position) => {
      const index = items.findIndex(({ id }) => id === before.id)
      if (index === -1) {
        const reason = lock?.(before)
        const name = itemTitle(field, before, position)
        return reason
          ? [{ path: field.key, message: `Không xoá được ${name}: ${reason}` }]
          : []
      }
      return guarded.flatMap((inner) => {
        const reason = inner.lock?.(before)
        return reason && items[index][inner.key] !== before[inner.key]
          ? [{ path: `${field.key}.${index}.${inner.key}`, message: reason }]
          : []
      })
    })
  })
}

/** What `keepUnknown` puts back */
export interface KeepUnknown {
  /** Fields no form here declares */
  fields: boolean
  /** Choices no form here offers, where the field was left as it was */
  options: boolean
}

const KEEP_ALL: KeepUnknown = { fields: true, options: true }

/** The stored row that one row of a new version was, in a list without ids */
interface RowOrigin {
  row: unknown
  /** False when its text changed: then only its place says it is the same row */
  isUntouched: boolean
}

/**
 * Finds what the rows of a list without ids were. A row nobody touched is found wherever
 * it was moved to. One that did change is taken for the row that stood in its place, the
 * way `diffContent` shows it. null for a new one.
 */
function rowOrigins(
  field: ListContent,
  stored: unknown[],
  next: unknown[]
): (RowOrigin | null)[] {
  const schema = contentSchema(field.of)
  /** A row as its form shows it, and as saving it untouched writes it */
  const visible = (row: unknown): unknown => {
    const known = readContent(field.of, row)
    const cleaned = schema.safeParse(known)
    return cleaned.success ? cleaned.data : known
  }
  const before = stored.map(visible)
  const after = next.map(visible)
  const old = before.map(stableJson)
  const origins: (RowOrigin | null)[] = next.map(() => null)
  const taken = new Set<number>()
  const take = (to: number, from: number, isUntouched: boolean) => {
    taken.add(from)
    origins[to] = { row: stored[from], isUntouched }
  }
  const texts = after.map(stableJson)
  texts.forEach((text, index) => {
    if (old[index] === text) take(index, index, true)
  })
  texts.forEach((text, index) => {
    if (origins[index]) return
    const from = old.findIndex((row, at) => row === text && !taken.has(at))
    if (from !== -1) take(index, from, true)
  })
  if (taken.size === stored.length || !origins.includes(null)) return origins
  for (const { old: from, next: to } of alignRows(before, after)) {
    if (from === null || to === null) continue
    if (!taken.has(from) && !origins[to]) take(to, from, false)
  }
  return origins
}

function keepInValue(
  field: ContentField,
  stored: unknown,
  next: unknown,
  keep: KeepUnknown
): unknown {
  switch (field.type) {
    case 'group':
      return keepUnknown(field.fields, stored, next as ContentObject, keep)
    case 'localized':
      return keep.fields && isPlainObject(stored)
        ? { ...stored, ...(next as LocalizedText) }
        : next
    case 'image': {
      // What was noted about one picture says nothing about another
      const isSamePicture =
        field.sized === true &&
        isPlainObject(stored) &&
        stored.url === (next as SizedImage).url
      return keep.fields && isSamePicture
        ? { ...stored, ...(next as SizedImage) }
        : next
    }
    case 'select': {
      const isUnknown =
        typeof stored === 'string' &&
        stored !== '' &&
        !field.options.some(({ value }) => value === stored)
      return keep.options && isUnknown && next === readContent(field, stored)
        ? stored
        : next
    }
    case 'choices': {
      // Nobody could untick what the form does not show
      const hidden = readTexts(stored).filter(
        (item) => !field.options.some(({ value }) => value === item)
      )
      return keep.options && hidden.length > 0
        ? [...new Set([...(next as string[]), ...hidden])]
        : next
    }
    case 'list': {
      if (!Array.isArray(stored)) return next
      const rows = next as unknown[]
      if (field.pages) {
        const ids = (readContent(field, stored) as ContentObject[]).map(
          ({ id }) => id
        )
        return rows.map((row) => {
          const from = ids.indexOf((row as ContentObject).id)
          return from === -1
            ? row
            : keepInValue(field.of, stored[from], row, keep)
        })
      }
      const origins = rowOrigins(field, stored, rows)
      return rows.map((row, index) => {
        const origin = origins[index]
        if (!origin) return row
        return keepInValue(field.of, origin.row, row, {
          fields: keep.fields && origin.isUntouched,
          options: keep.options,
        })
      })
    }
    default:
      return next
  }
}

/**
 * Puts back what a stored value holds and these fields do not describe, such as what a
 * newer version of the code wrote, or the other admin that edits the same document. The
 * forms never see any of it, so saving one must not be what deletes it.
 *
 * Every declared field comes from `next`. Rows with an id keep what is theirs wherever
 * they move; a row without one does while its own text is unchanged, because an edited
 * one may just as well be a new row in the same place. Rows `next` lacks stay deleted.
 */
export function keepUnknown(
  fields: ContentField[],
  stored: unknown,
  next: ContentObject,
  keep: KeepUnknown = KEEP_ALL
): ContentObject {
  if (!isPlainObject(stored)) return next
  const declared = new Map(
    fields.filter(isStored).map((field) => [field.key, field])
  )
  const known = Object.entries(next).map(([key, value]) => {
    const field = declared.get(key)
    return [
      key,
      field && Object.hasOwn(stored, key)
        ? keepInValue(field, stored[key], value, keep)
        : value,
    ]
  })
  const unknown = keep.fields
    ? Object.entries(stored).filter(
        ([key]) => !declared.has(key) && !Object.hasOwn(next, key)
      )
    : []
  return Object.fromEntries([...known, ...unknown])
}
