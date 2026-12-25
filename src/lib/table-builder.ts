import { z } from 'zod'
import { stepUpShape } from './auth-schema'
import type { ContentObject } from './content-fields'
import { isCalendarDate } from './links'
import './schema'

/**
 * A new table for an app's own database, from a form to the SQL that makes it. Pure, so
 * the page previews with the same code the server runs. The SQL only creates: a name
 * that is taken makes the whole of it fail, and nothing that exists is touched.
 */

export const NEW_COLUMN_KINDS = [
  'text',
  'integer',
  'bigint',
  'number',
  'boolean',
  'date',
  'timestamp',
  'json',
  'uuid',
  'user',
] as const

export type NewColumnKind = (typeof NEW_COLUMN_KINDS)[number]

export const NEW_COLUMN_KIND_LABELS: Record<NewColumnKind, string> = {
  text: 'Chữ',
  integer: 'Số nguyên',
  bigint: 'Số nguyên lớn',
  number: 'Số thập phân',
  boolean: 'Đúng hoặc sai',
  date: 'Ngày',
  timestamp: 'Ngày giờ',
  json: 'JSON',
  uuid: 'ID dạng UUID',
  user: 'Người dùng app',
}

const SQL_TYPES: Record<NewColumnKind, string> = {
  text: 'text',
  integer: 'integer',
  bigint: 'bigint',
  number: 'numeric',
  boolean: 'boolean',
  date: 'date',
  timestamp: 'timestamptz',
  json: 'jsonb',
  uuid: 'uuid',
  user: 'uuid',
}

/** What fills a column a new row says nothing about */
export const COLUMN_FILLS = ['none', 'value', 'now', 'random'] as const
export type ColumnFill = (typeof COLUMN_FILLS)[number]

/** Which fills each kind can have, `none` always among them */
export function fillsOf(kind: NewColumnKind): ColumnFill[] {
  if (kind === 'user') return ['none']
  if (kind === 'uuid') return ['none', 'random', 'value']
  if (kind === 'date' || kind === 'timestamp') return ['none', 'now', 'value']
  return ['none', 'value']
}

export const TABLE_ACCESS = ['admin', 'read', 'own', 'own_write'] as const
export type TableAccess = (typeof TABLE_ACCESS)[number]

export const TABLE_ACCESS_LABELS: Record<TableAccess, string> = {
  admin: 'Chỉ trang quản trị',
  read: 'Ai cũng đọc được',
  own: 'Người dùng chỉ thấy dòng của mình',
  own_write: 'Người dùng xem và sửa dòng của mình',
}

/** Every table gets these, so each row has a key and says when it changed */
export const AUTOMATIC_COLUMNS = ['id', 'created_at', 'updated_at'] as const

export const MAX_COLUMNS = 60
const MAX_DEFAULT = 2000
/** Postgres cuts a longer name short without saying so */
const MAX_NAME = 63

const NAME = /^[a-z_][a-z0-9_]{0,62}$/
/** The panel's own tables, and names Postgres keeps for itself */
const TAKEN_PREFIX = /^(?:cp|pg)_/

/** Words Postgres does not take as a name without quotes */
const RESERVED_WORDS = new Set(
  `all analyse analyze and any array as asc asymmetric authorization binary both case
  cast check collate collation column concurrently constraint create cross
  current_catalog current_date current_role current_schema current_time
  current_timestamp current_user default deferrable desc distinct do else end except
  false fetch for foreign freeze from full grant group having ilike in initially inner
  intersect into is isnull join lateral leading left like limit localtime
  localtimestamp natural not notnull null offset on only or order outer overlaps
  placing primary references returning right select session_user similar some symmetric
  system_user table tablesample then to trailing true union unique user using variadic
  verbose when where window with`.split(/\s+/)
)

/** Hidden columns every table already has */
const SYSTEM_COLUMNS = ['tableoid', 'xmin', 'cmin', 'xmax', 'cmax', 'ctid']

const nameSchema = z
  .string()
  .trim()
  .min(1, 'Hãy nhập tên')
  .regex(
    NAME,
    'Tên chỉ gồm chữ thường không dấu, số và dấu gạch dưới, không bắt đầu bằng số, tối đa 63 ký tự'
  )
  .refine(
    (name) => !TAKEN_PREFIX.test(name),
    'Tên không được bắt đầu bằng cp_ hoặc pg_'
  )
  .refine(
    (name) => !RESERVED_WORDS.has(name),
    'Đây là từ khoá của Postgres, hãy chọn tên khác'
  )

const INTEGER = /^-?\d{1,19}$/
const DECIMAL = /^-?\d{1,60}(?:\.\d{1,60})?$/
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const INTEGER_LIMIT = BigInt('2147483648')
const BIGINT_LIMIT = BigInt('9223372036854775808')

/** Whether a whole number fits a column that holds from -limit to limit - 1 */
function fitsInteger(value: string, limit: bigint): boolean {
  if (!INTEGER.test(value)) return false
  const number = BigInt(value)
  return number >= -limit && number < limit
}

/** Text Postgres can hold: no NUL, and no half of a surrogate pair */
function isStorable(value: unknown): boolean {
  if (typeof value === 'string') {
    return !value.includes('\u0000') && value.isWellFormed()
  }
  if (Array.isArray(value)) return value.every(isStorable)
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).every(
      ([key, item]) => isStorable(key) && isStorable(item)
    )
  }
  return true
}

/** JSON as text, valid for a jsonb column */
function isJson(value: string): boolean {
  try {
    return isStorable(JSON.parse(value))
  } catch {
    return false
  }
}

/** What is wrong with a default typed for a kind of column, or null */
function defaultProblem(kind: NewColumnKind, value: string): string | null {
  switch (kind) {
    case 'text':
      return isStorable(value) ? null : 'Nội dung có ký tự không hợp lệ'
    case 'integer':
      return fitsInteger(value, INTEGER_LIMIT)
        ? null
        : 'Hãy nhập một số nguyên trong khoảng ±2.147.483.647'
    case 'bigint':
      return fitsInteger(value, BIGINT_LIMIT) ? null : 'Hãy nhập một số nguyên'
    case 'number':
      return DECIMAL.test(value) ? null : 'Hãy nhập một số, ví dụ 1.5'
    case 'boolean':
      return value === 'true' || value === 'false'
        ? null
        : 'Hãy nhập true hoặc false'
    case 'date':
      return isCalendarDate(value)
        ? null
        : 'Hãy nhập ngày dạng 2026-12-31, có trên lịch'
    case 'timestamp':
      return z.string().datetime({ offset: true }).safeParse(value).success &&
        isCalendarDate(value.slice(0, 10))
        ? null
        : 'Hãy nhập ngày giờ dạng 2026-12-31T08:00:00Z'
    case 'json':
      return isJson(value) ? null : 'JSON chưa đúng cú pháp'
    case 'uuid':
      return UUID.test(value) ? null : 'Hãy nhập đúng ID dạng UUID'
    case 'user':
      return 'Cột này không có giá trị mặc định'
  }
}

const columnSchema = z
  .object({
    name: nameSchema
      .refine(
        (name) => !(AUTOMATIC_COLUMNS as readonly string[]).includes(name),
        'Cột này được thêm tự động'
      )
      .refine(
        (name) => !SYSTEM_COLUMNS.includes(name),
        'Postgres đã dùng tên này, hãy chọn tên khác'
      ),
    label: z.string().trim().max(80),
    kind: z.enum(NEW_COLUMN_KINDS),
    nullable: z.boolean(),
    unique: z.boolean(),
    fill: z.enum(COLUMN_FILLS),
    /** Read only when `fill` is 'value' */
    value: z.string().max(MAX_DEFAULT),
  })
  .strict()
  .superRefine(({ kind, unique, fill, value }, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: z.ZodIssueCode.custom, path: [path], message })
    if (!fillsOf(kind).includes(fill)) {
      issue('fill', 'Kiểu cột này không dùng được cách điền này')
      return
    }
    if (kind === 'json' && unique) {
      issue('unique', 'Cột JSON không đặt được là không trùng')
    }
    const problem = fill === 'value' ? defaultProblem(kind, value) : null
    if (problem) issue('value', problem)
  })

export type NewColumn = z.output<typeof columnSchema>

export const newTableSchema = z
  .object({
    name: nameSchema,
    label: z.string().trim().max(80),
    description: z.string().trim().max(300),
    access: z.enum(TABLE_ACCESS),
    columns: z
      .array(columnSchema)
      .min(1, 'Hãy thêm ít nhất một cột')
      .max(MAX_COLUMNS),
  })
  .strict()
  .superRefine(({ access, columns }, context) => {
    const issue = (path: (string | number)[], message: string) =>
      context.addIssue({ code: z.ZodIssueCode.custom, path, message })
    const names = columns.map(({ name }) => name)
    names.forEach((name, index) => {
      if (names.indexOf(name) !== index) {
        issue(['columns', index, 'name'], 'Cột này đã có ở trên')
      }
    })
    const users = columns.flatMap(({ kind }, index) =>
      kind === 'user' ? [index] : []
    )
    // Two owners would leave it open whose rows these are
    for (const index of users.slice(1)) {
      issue(['columns', index, 'kind'], 'Chỉ một cột được là Người dùng app')
    }
    if (access.startsWith('own') && users.length === 0) {
      issue(['access'], 'Muốn chọn cách này thì cần một cột Người dùng app')
    }
  })

export type NewTableForm = z.input<typeof newTableSchema>
export type NewTable = z.output<typeof newTableSchema>

/** What the route takes: the table, never SQL, and the password */
export const createTableSchema = z
  .object({ ...stepUpShape, table: newTableSchema })
  .strict()

/** An empty row of the form */
export const emptyColumn = (): NewTableForm['columns'][number] => ({
  name: '',
  label: '',
  kind: 'text',
  nullable: false,
  unique: false,
  fill: 'none',
  value: '',
})

export const emptyTable = (): NewTableForm => ({
  name: '',
  label: '',
  description: '',
  access: 'admin',
  columns: [emptyColumn()],
})

/** A name between quotes. Names are checked already; this holds without that */
export function quoteName(name: string): string {
  if (name === '' || name.includes('\u0000')) throw new Error('Invalid name')
  return `"${name.replaceAll('"', '""')}"`
}

/**
 * A text between quotes, read the same whatever `standard_conforming_strings` says: a
 * backslash is written in the E'' form, as Postgres's own quote_literal does.
 */
export function quoteText(value: string): string {
  if (value.includes('\u0000')) throw new Error('Invalid text')
  const quoted = value.replaceAll("'", "''")
  return quoted.includes('\\')
    ? `E'${quoted.replaceAll('\\', '\\\\')}'`
    : `'${quoted}'`
}

/** The default of a column as SQL, or null when it has none */
function defaultSql({ kind, fill, value }: NewColumn): string | null {
  if (fill === 'now') return kind === 'date' ? 'current_date' : 'now()'
  if (fill === 'random') return 'gen_random_uuid()'
  if (fill === 'value') return `${quoteText(value)}::${SQL_TYPES[kind]}`
  return null
}

/** One line of `create table` */
function columnSql(column: NewColumn): string {
  const value = defaultSql(column)
  return [
    quoteName(column.name),
    SQL_TYPES[column.kind],
    !column.nullable && 'not null',
    column.unique && 'unique',
    value !== null && `default ${value}`,
    column.kind === 'user' && 'references auth.users (id) on delete cascade',
  ]
    .filter(Boolean)
    .join(' ')
}

/** What the app's own users may do, on top of nothing at all */
function accessSql(name: string, { access, columns }: NewTable): string[] {
  if (access === 'read') {
    return [
      `grant select on table ${name} to anon, authenticated;`,
      `create policy "read_all_rows" on ${name}
  for select to anon, authenticated using (true);`,
    ]
  }
  if (access === 'admin') return []
  const owner = columns.find(({ kind }) => kind === 'user')
  // The schema refuses this. Without an owner there is nobody to show rows to
  if (!owner) throw new Error('A user column is required')
  const isTheirs = `((select auth.uid()) = ${quoteName(owner.name)})`
  const reading = [
    `grant select on table ${name} to authenticated;`,
    `create policy "read_own_rows" on ${name}
  for select to authenticated using ${isTheirs};`,
  ]
  if (access === 'own') return reading
  // Column by column: the key and the times of a row are not theirs to set
  const writable = columns.map((column) => quoteName(column.name)).join(', ')
  return [
    ...reading,
    `grant insert (${writable}), update (${writable}), delete on table ${name} to authenticated;`,
    `create policy "add_own_rows" on ${name}
  for insert to authenticated with check ${isTheirs};`,
    `create policy "change_own_rows" on ${name}
  for update to authenticated using ${isTheirs} with check ${isTheirs};`,
    `create policy "delete_own_rows" on ${name}
  for delete to authenticated using ${isTheirs};`,
  ]
}

const TOUCH_SUFFIX = '_set_updated_at'

/**
 * The SQL that makes a table, to be run as one call. Supabase may open a new table to
 * everyone who holds the app's public key, so all of that is taken back first.
 */
export function buildCreateTableSql(table: NewTable): string {
  const name = `public.${quoteName(table.name)}`
  // Its own function, not a shared one: an app may have that name for something else
  const touch = `public.${quoteName(
    table.name.slice(0, MAX_NAME - TOUCH_SUFFIX.length) + TOUCH_SUFFIX
  )}`
  const lines = [
    '"id" uuid primary key default gen_random_uuid()',
    ...table.columns.map(columnSql),
    '"created_at" timestamptz not null default now()',
    '"updated_at" timestamptz not null default now()',
  ]
  const owner = table.columns.find(({ kind }) => kind === 'user')
  return [
    `create table ${name} (\n  ${lines.join(',\n  ')}\n);`,
    `alter table ${name} enable row level security;`,
    `revoke all on table ${name} from public, anon, authenticated;`,
    `grant select, insert, update, delete on table ${name} to service_role;`,
    ...accessSql(name, table),
    // `unique` already comes with an index
    ...(owner && !owner.unique
      ? [`create index on ${name} (${quoteName(owner.name)});`]
      : []),
    `create function ${touch}() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;`,
    `revoke all on function ${touch}() from public, anon, authenticated;`,
    `create trigger "set_updated_at" before update on ${name}
  for each row execute function ${touch}();`,
    "notify pgrst, 'reload schema';",
  ].join('\n\n')
}

/** Kinds the declaration of Dữ liệu app knows by another name */
const DECLARED_KINDS: Partial<Record<NewColumnKind, string>> = {
  bigint: 'integer',
  user: 'uuid',
}

/** How many columns a list starts with. More can be ticked in the declaration */
const LISTED = 5

/**
 * The same table as a row of the module's declaration, open for adding, editing and
 * deleting rows. Columns the database fills in by itself cannot be typed over.
 */
export function toDeclaration(id: string, table: NewTable): ContentObject {
  const automatic = (name: string, label: string, kind: string) => ({
    name,
    label,
    kind,
    fill: 'database',
  })
  return {
    id,
    name: table.name,
    label: table.label || table.name,
    description: table.description,
    operations: ['insert', 'update', 'delete'],
    orderBy: 'created_at',
    direction: 'desc',
    columns: [
      { ...automatic('id', 'ID', 'uuid'), flags: ['key'] },
      ...table.columns.map(({ name, label, kind, nullable, fill }, index) => ({
        name,
        label: label || name,
        kind: DECLARED_KINDS[kind] ?? kind,
        flags: [
          ...(index < LISTED && kind !== 'json' ? ['list'] : []),
          ...(nullable ? ['nullable'] : []),
          ...(kind === 'user' ? ['user'] : []),
        ],
        fill: fill === 'none' ? '' : 'database',
      })),
      {
        ...automatic('created_at', 'Tạo lúc', 'timestamp'),
        flags: ['list', 'fixed'],
      },
      {
        ...automatic('updated_at', 'Sửa lúc', 'timestamp'),
        flags: ['fixed'],
      },
    ],
  }
}
