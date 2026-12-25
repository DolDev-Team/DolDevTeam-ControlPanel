import { z } from 'zod'
import { stepUpShape } from './auth-schema'
import { expectedUpdatedAt } from './schema'

/**
 * Variables of a project: the shape of one, reading pasted `.env` text and writing it
 * back. Pure, so the browser previews with the same parser the server saves with.
 */

export const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/
export const VARIABLE_VALUE_MAX = 20_000
export const VARIABLE_NOTE_MAX = 300
export const ENV_TEXT_MAX = 200_000
export const ENV_ENTRIES_MAX = 200
/** As base64 it grows by a third, and still has to fit in one value */
export const VARIABLE_FILE_MAX_BYTES = 14 * 1024

const nameSchema = z
  .string()
  .trim()
  .min(1, 'Hãy nhập tên biến')
  .max(128)
  .regex(
    VARIABLE_NAME,
    'Chỉ dùng chữ không dấu, số và dấu gạch dưới, không bắt đầu bằng số'
  )

/** null is shared by every environment */
const environmentId = z.string().min(1).max(128).nullable()

const shape = {
  name: nameSchema,
  isSecret: z.boolean(),
  note: z.string().trim().max(VARIABLE_NOTE_MAX).nullish(),
}

export const newVariableSchema = z
  .object({
    ...stepUpShape,
    ...shape,
    environmentId,
    value: z.string().min(1, 'Hãy nhập giá trị').max(VARIABLE_VALUE_MAX),
  })
  .strict()

/** The edit form. An empty value keeps the stored one, which it may never have seen */
export const variableFormSchema = z
  .object({
    ...stepUpShape,
    ...shape,
    value: z.string().max(VARIABLE_VALUE_MAX),
  })
  .strict()

export const variableUpdateSchema = variableFormSchema
  .extend({ expectedUpdatedAt })
  .strict()

export const importVariablesSchema = z
  .object({
    ...stepUpShape,
    environmentId,
    text: z.string().min(1, 'Hãy dán nội dung .env').max(ENV_TEXT_MAX),
    /** For names not stored yet; the others keep what they are */
    isSecret: z.boolean(),
  })
  .strict()

export interface EnvEntry {
  name: string
  value: string
}

/** Says where, never what: the line may hold a secret */
export interface EnvProblem {
  line: number
  message: string
}

export interface ParsedEnv {
  /** One per name, the last one written, as every reader of these files does */
  entries: EnvEntry[]
  problems: EnvProblem[]
}

const ASSIGNMENT = /^\s*(?:export\s+)?([^=]*?)\s*=([^\S\n]*)/
const ESCAPES: Record<string, string> = { n: '\n', r: '\r' }

/** Where a quoted value ends, or -1. Only double quotes know escapes */
function closingQuote(source: string, from: number, quote: string): number {
  for (let index = from; index < source.length; index += 1) {
    if (source[index] === '\\' && quote === '"') index += 1
    else if (source[index] === quote) return index
  }
  return -1
}

/** Undoes the escapes of a double-quoted value; any other backslash stays */
function unescapeDouble(text: string): string {
  return text.replace(
    /\\([nr"\\$`])/g,
    (_match, character: string) => ESCAPES[character] ?? character
  )
}

/**
 * Reads `.env` text: comments, `export`, the three kinds of quotes, values over several
 * lines, and `=` or `#` inside a value. A line it cannot read is reported and skipped,
 * so nobody stores half of a key without knowing.
 */
export function parseEnvText(text: string): ParsedEnv {
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const entries = new Map<string, string>()
  const problems: EnvProblem[] = []
  let line = 0
  let start = 0
  while (start < source.length) {
    line += 1
    const at = line
    const newline = source.indexOf('\n', start)
    const end = newline === -1 ? source.length : newline
    const content = source.slice(start, end)
    const lineStart = start
    start = end + 1
    if (content.trim() === '' || content.trimStart().startsWith('#')) continue

    const refuse = (message: string) => problems.push({ line: at, message })
    const assignment = ASSIGNMENT.exec(content)
    if (!assignment) {
      refuse('thiếu dấu =')
      continue
    }
    const [matched, name] = assignment
    if (!VARIABLE_NAME.test(name)) {
      refuse('tên biến không hợp lệ')
      continue
    }

    const valueStart = lineStart + matched.length
    const quote = source[valueStart]
    let value: string
    if (valueStart < end && ['"', "'", '`'].includes(quote)) {
      const close = closingQuote(source, valueStart + 1, quote)
      if (close === -1) {
        refuse('dấu nháy mở ra mà không đóng lại')
        continue
      }
      const after = source.indexOf('\n', close)
      const tailEnd = after === -1 ? source.length : after
      if (!/^\s*(?:#.*)?$/.test(source.slice(close + 1, tailEnd))) {
        refuse('còn chữ sau dấu nháy đóng')
        continue
      }
      const raw = source.slice(valueStart + 1, close)
      value = quote === '"' ? unescapeDouble(raw) : raw
      line += raw.split('\n').length - 1
      start = tailEnd + 1
    } else {
      // With the spaces after `=`, so that `KEY= # note` is empty and `KEY=#fff` is not
      const spaces = assignment[2]
      value = `${spaces}${source.slice(valueStart, end)}`
        .replace(/\s#.*$/, '')
        .trim()
    }
    if (value.length > VARIABLE_VALUE_MAX) {
      refuse(`giá trị dài quá ${VARIABLE_VALUE_MAX} ký tự`)
      continue
    }
    entries.delete(name)
    entries.set(name, value)
  }
  if (entries.size > ENV_ENTRIES_MAX) {
    problems.push({
      line,
      message: `nhiều hơn ${ENV_ENTRIES_MAX} biến, hãy chia ra nhiều lần`,
    })
  }
  return {
    entries: [...entries].map(([name, value]) => ({ name, value })),
    problems,
  }
}

/**
 * A value for a `.env` file. Whatever it holds, a shell that loads the file only ever
 * reads it: nothing in it runs. The usual `.env` readers see the same text, except for
 * the escapes of a value that has a single quote next to one of `" $ \` or a backtick;
 * the JSON answer is exact for those too.
 */
function quoteEnvValue(value: string): string {
  if (/^[A-Za-z0-9_./:@%+,=-]*$/.test(value)) return value
  if (!value.includes("'")) return `'${value}'`
  return `"${value.replace(/["$`\\]/g, '\\$&')}"`
}

/** Variables as the text of a `.env` file */
export function writeEnvText(variables: Record<string, string>): string {
  return Object.entries(variables)
    .map(([name, value]) => `${name}=${quoteEnvValue(value)}\n`)
    .join('')
}

/** A file name typed by anyone, as one harmless word of a shell command */
function shellWord(text: string): string {
  return /^[\w.][\w.-]*$/.test(text) ? text : `'${text.replace(/'/g, `'\\''`)}'`
}

/** The command that turns a file stored as base64 back into a file */
export function restoreFileCommand(name: string, fileName: string): string {
  const variable = VARIABLE_NAME.test(name) ? name : 'TEN_BIEN'
  return `printf '%s' "$${variable}" | base64 --decode > ${shellWord(fileName)}`
}

/** What the last word of a variable's name usually is, and an environment's never */
const VARIABLE_WORDS = new Set([
  'apikey',
  'cert',
  'certificate',
  'credential',
  'credentials',
  'dsn',
  'key',
  'keystore',
  'pass',
  'passphrase',
  'password',
  'passwd',
  'path',
  'pat',
  'pwd',
  'secret',
  'token',
  'url',
  'username',
])

/**
 * Whether the key of an environment is really the name of a variable, such as
 * `expo-token`. Someone took environments for the place to keep values.
 */
export function looksLikeVariable(key: string): boolean {
  const words = key.toLowerCase().match(/[a-z]+/g) ?? []
  const last = words[words.length - 1]
  return last !== undefined && VARIABLE_WORDS.has(last)
}
