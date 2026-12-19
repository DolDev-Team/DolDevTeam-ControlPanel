import { z } from 'zod'
import { stepUpShape } from './auth-schema'
import { isCalendarDate } from './links'
import './schema'

/**
 * Tables of an app's own database, described as data: the module Dữ liệu app keeps the
 * descriptions, and the list, the forms and the API are all drawn from them. Nothing
 * here knows any app. Pure, so the browser and the server check with the same rules.
 */

export const COLUMN_KINDS = [
  'text',
  'integer',
  'number',
  'boolean',
  'select',
  'timestamp',
  'date',
  'uuid',
  'json',
] as const

export type AppColumnKind = (typeof COLUMN_KINDS)[number]

export const COLUMN_KIND_LABELS: Record<AppColumnKind, string> = {
  text: 'Chữ',
  integer: 'Số nguyên',
  number: 'Số thập phân',
  boolean: 'Đúng hoặc sai',
  select: 'Một trong vài giá trị',
  timestamp: 'Ngày giờ',
  date: 'Ngày',
  uuid: 'ID dạng UUID',
  json: 'JSON',
}

export interface AppColumn {
  name: string
  label: string
  help: string
  kind: AppColumnKind
  /** Part of what tells one row from another. Edits and deletes filter on all of it */
  isKey: boolean
  nullable: boolean
  /** Set once, when the row is added */
  isFixed: boolean
  inList: boolean
  /** Holds the id of one of the app's users */
  isUser: boolean
  /** Also shown next to the app's users, where its table has one row per user */
  inUsers: boolean
  /** Who fills an empty box of a new row: nobody, the app's database, or this panel */
  fill: '' | 'database' | 'panel'
  maxLength: number | null
  options: { value: string; label: string }[]
}

export interface AppTable {
  id: string
  name: string
  label: string
  description: string
  /** What the app itself does to these rows, which decides if an edit lasts */
  note: string
  /** Read before a delete is confirmed */
  deleteNote: string
  ownerOnly: boolean
  canInsert: boolean
  canUpdate: boolean
  canDelete: boolean
  orderBy: string
  isDescending: boolean
  columns: AppColumn[]
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/

export const IDENTIFIER_RULE = {
  test: IDENTIFIER,
  message:
    'Tên chỉ gồm chữ không dấu, số và dấu gạch dưới, không bắt đầu bằng số',
}

/**
 * The panel's own tables start with this. An app connection that points at the panel's
 * database by mistake must not become a way around its permissions.
 */
const PANEL_PREFIX = /^cp_/i

/** A table or function of an app that requests may name */
export function isAppIdentifier(name: string): boolean {
  return IDENTIFIER.test(name) && !PANEL_PREFIX.test(name)
}

/** One value as the Data API answers it. Numbers come as text, so none is rounded */
export type AppValue = unknown
export type AppRow = Record<string, AppValue>

export const keyColumns = (table: AppTable) =>
  table.columns.filter(({ isKey }) => isKey)

/** What can still change once the row exists */
export const editableColumns = (table: AppTable) =>
  table.columns.filter(({ isKey, isFixed }) => !isKey && !isFixed)

/** What a list draws. A table nobody chose columns for shows its key */
export function listColumns(table: AppTable): AppColumn[] {
  const listed = table.columns.filter(({ inList }) => inList)
  if (listed.length > 0) return listed
  const keys = keyColumns(table)
  return keys.length > 0 ? keys : table.columns.slice(0, 4)
}

export const userColumn = (table: AppTable) =>
  table.columns.find(({ isUser }) => isUser)

/** Whether each user has at most one row, so its values belong next to the user */
export function isPerUser(table: AppTable): boolean {
  const keys = keyColumns(table)
  return keys.length === 1 && keys[0].isUser
}

/** The key of a row, ready to send back */
export function rowKey(table: AppTable, row: AppRow): AppRow {
  return Object.fromEntries(
    keyColumns(table).map(({ name }) => [name, row[name] ?? null])
  )
}

/** The key on one line, for lists and the log */
export function keyText(table: AppTable, row: AppRow): string {
  return keyColumns(table)
    .map(({ name }) => String(row[name] ?? ''))
    .join(' · ')
}

const MAX_TEXT = 10_000
const INTEGER = /^-?\d{1,19}$/
const DECIMAL = /^-?\d{1,60}(?:\.\d{1,60})?$/

/** One value that is not null, as the API accepts it */
function valueSchema(column: AppColumn): z.ZodTypeAny {
  switch (column.kind) {
    case 'text':
      return z.string().max(column.maxLength ?? MAX_TEXT)
    case 'integer':
      return z.string().regex(INTEGER, 'Hãy nhập một số nguyên')
    case 'number':
      return z.string().regex(DECIMAL, 'Hãy nhập một số')
    case 'boolean':
      return z.boolean()
    case 'select':
      return z
        .string()
        .refine((value) => column.options.some((o) => o.value === value), {
          message: 'Giá trị không nằm trong danh sách cho phép',
        })
    case 'timestamp':
      return z
        .string()
        .datetime({ offset: true, message: 'Hãy nhập đúng ngày giờ' })
    case 'date':
      return z.string().refine(isCalendarDate, 'Ngày này không có trên lịch')
    case 'uuid':
      return z
        .string()
        .uuid('Hãy nhập đúng ID dạng UUID')
        .transform((value) => value.toLowerCase())
    case 'json':
      return z
        .unknown()
        .refine((value) => value !== undefined && value !== null, {
          message: 'Hãy nhập nội dung này',
        })
  }
}

/** Only declared columns: a name nobody declared never reaches the app's database */
function rowSchema(
  columns: AppColumn[],
  isOptional: (column: AppColumn) => boolean
): z.ZodType<AppRow, z.ZodTypeDef, unknown> {
  return z
    .object(
      Object.fromEntries(
        columns.map((column) => {
          const value = column.nullable
            ? valueSchema(column).nullable()
            : valueSchema(column)
          return [column.name, isOptional(column) ? value.optional() : value]
        })
      )
    )
    .strict()
}

/** Every column of the key. One missing would widen an edit to other rows */
export const keySchema = (table: AppTable) =>
  rowSchema(keyColumns(table), () => false)

export const newRowSchema = (table: AppTable) =>
  rowSchema(table.columns, ({ fill, nullable }) => fill !== '' || nullable)

/** The columns to change, at least one, never the key */
export const changesSchema = (table: AppTable) =>
  rowSchema(editableColumns(table), () => true).refine(
    (value) => Object.keys(value).length > 0,
    'Chưa có thay đổi nào'
  )

const anyRow = z.record(z.unknown())

/** What each request holds. The row in it is checked against its table afterwards */
export const insertRowSchema = z
  .object({ ...stepUpShape, row: anyRow })
  .strict()

export const updateRowSchema = z
  .object({
    ...stepUpShape,
    key: anyRow,
    /** What the changed columns said when the form was opened */
    before: anyRow,
    row: anyRow,
  })
  .strict()

export const deleteRowSchema = z
  .object({ ...stepUpShape, key: anyRow })
  .strict()

/** The value of a filter or a search, or null when the column cannot hold it */
export function readFilter(column: AppColumn, text: string): string | null {
  if (column.kind === 'json') return null
  if (column.kind === 'boolean') {
    return text === 'true' || text === 'false' ? text : null
  }
  const parsed = valueSchema(column).safeParse(text)
  return parsed.success ? String(parsed.data) : null
}

/** A value as people read it. Times stay as they are: only a browser knows its zone */
export function formatAppValue(
  column: Pick<AppColumn, 'kind' | 'options'>,
  value: AppValue
): string {
  if (value === null || value === undefined || value === '') return 'Để trống'
  if (typeof value === 'boolean') return value ? 'Có' : 'Không'
  if (column.kind === 'select') {
    return column.options.find((o) => o.value === value)?.label ?? String(value)
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

const PRIVATE = 'Không ghi nội dung'

/**
 * What the log may keep of a row: which columns, and values that cannot be someone's
 * words. Names, messages and JSON stay in the app's database alone.
 */
export function loggedValues(table: AppTable, row: AppRow): AppRow {
  return Object.fromEntries(
    table.columns
      .filter(({ name }) => row[name] !== undefined)
      .map(({ name, kind }) => [
        name,
        row[name] !== null && (kind === 'text' || kind === 'json')
          ? PRIVATE
          : row[name],
      ])
  )
}

// ---------- What the forms hold ----------

/** Select refuses an empty value, so "no value" has a name */
export const NO_VALUE = '~'

const pad = (value: number) => String(value).padStart(2, '0')

/** What a datetime-local box shows for an instant, where the person is */
export function toLocalInput(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const day = [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
  ]
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()].map(pad)
  return `${day.join('-')}T${time.join(':')}`
}

/** A box for each column. Text everywhere, so "unchanged" can be told by comparing */
export function toRowForm(
  columns: AppColumn[],
  row: AppRow | null
): Record<string, string> {
  return Object.fromEntries(
    columns.map(({ name, kind, nullable }) => {
      const value = row?.[name] ?? null
      if (kind === 'select' || kind === 'boolean') {
        return [
          name,
          value === null ? (nullable ? NO_VALUE : '') : String(value),
        ]
      }
      if (value === null) return [name, '']
      if (kind === 'timestamp') return [name, toLocalInput(String(value))]
      return [
        name,
        kind === 'json' ? JSON.stringify(value, null, 2) : String(value),
      ]
    })
  )
}

/** What one box says: a value, null, or undefined for "fill it in" */
function readBox(
  column: AppColumn,
  text: string,
  isNew: boolean
): { value: AppValue } | { error: string } {
  if (text === '' || text === NO_VALUE) {
    if (isNew && column.fill !== '') return { value: undefined }
    if (column.nullable) return { value: null }
    if (column.kind === 'text') return { value: '' }
    return { error: 'Hãy nhập nội dung này' }
  }
  let value: AppValue = text
  if (column.kind === 'boolean') value = text === 'true'
  if (column.kind === 'number') value = text.replace(',', '.')
  if (column.kind === 'timestamp') {
    const date = new Date(text)
    if (Number.isNaN(date.getTime())) return { error: 'Hãy nhập đúng ngày giờ' }
    value = date.toISOString()
  }
  if (column.kind === 'json') {
    try {
      value = JSON.parse(text)
    } catch {
      return { error: 'JSON chưa đúng cú pháp' }
    }
    if (value === null && column.nullable) return { value: null }
  }
  const parsed = valueSchema(column).safeParse(value)
  return parsed.success
    ? { value: parsed.data }
    : { error: parsed.error.issues[0].message }
}

/**
 * Reads boxes into values the API accepts, with an error under each wrong one. With
 * `opened`, what the boxes of an existing row said at first, a box nobody touched says
 * nothing: it is neither sent nor checked.
 */
export function rowFormShape(
  columns: AppColumn[],
  opened: Record<string, string> | null
): Record<string, z.ZodTypeAny> {
  return Object.fromEntries(
    columns.map((column) => [
      column.name,
      z.string().transform((raw, context) => {
        if (raw === opened?.[column.name]) return undefined
        const result = readBox(column, raw.trim(), opened === null)
        if ('value' in result) return result.value
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: result.error,
        })
        return z.NEVER
      }),
    ])
  )
}
