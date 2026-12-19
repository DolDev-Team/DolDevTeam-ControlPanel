/**
 * Timestamps as a database writes them, read without Date's guessing: `new Date`
 * takes '1' for the year 2001 and 'Jan 2' for today's year, and cannot read a year
 * below 100 or an offset with seconds. Pure, so forms and the server share it.
 */

const STAMP =
  /^(\d{4,6})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}(?::?\d{2}(?::?\d{2})?)?)( BC)?$/

const YEAR_MIN = 1
const YEAR_MAX = 9999

/** The furthest years Postgres can hold outside the range above */
const BC_YEAR_MAX = 4713
const POSTGRES_YEAR_MAX = 294276

const SECOND_MS = 1000

interface StampParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
  milliseconds: number
  offsetMs: number
  bc: boolean
}

/** An offset such as Z, +07, -05:30 or +07:06:30 in milliseconds */
function offsetToMs(offset: string): number {
  if (offset === 'Z') return 0
  const digits = offset.slice(1).replace(/:/g, '')
  const hours = Number(digits.slice(0, 2))
  const minutes = Number(digits.slice(2, 4) || 0)
  const seconds = Number(digits.slice(4, 6) || 0)
  const total = (hours * 3600 + minutes * 60 + seconds) * SECOND_MS
  return offset.startsWith('-') ? -total : total
}

/** How long a month is in the calendar Postgres uses, far beyond what Date reaches */
function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const isLeap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
    return isLeap ? 29 : 28
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

/** Takes a stamp apart, refusing a date or time that does not exist */
function readParts(text: string): StampParts | null {
  const match = STAMP.exec(text)
  if (!match) return null
  const [, year, month, day, hour, minute, second, fraction, offset, bc] = match
  const parts: StampParts = {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour: Number(hour),
    minute: Number(minute),
    second: Number(second),
    milliseconds: Number((fraction ?? '').padEnd(3, '0').slice(0, 3)),
    offsetMs: offsetToMs(offset),
    bc: Boolean(bc),
  }
  const exists =
    parts.month >= 1 &&
    parts.month <= 12 &&
    parts.day >= 1 &&
    parts.day <= daysInMonth(parts.year, parts.month) &&
    parts.hour <= 23 &&
    parts.minute <= 59 &&
    parts.second <= 59
  return exists ? parts : null
}

/**
 * The one form timestamps have in this code, a millisecond UTC ISO string, or null
 * when the text is not an instant between the years 0001 and 9999. Extra digits are
 * cut, not rounded, and no time zone is assumed for a stamp that names none.
 */
export function parseTimestamp(text: string): string | null {
  const parts = readParts(text)
  if (!parts || parts.bc || parts.year < YEAR_MIN || parts.year > YEAR_MAX) {
    return null
  }
  // setUTCFullYear, because Date.UTC reads the years 0 to 99 as 1900 to 1999
  const date = new Date(0)
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day)
  date.setUTCHours(parts.hour, parts.minute, parts.second, parts.milliseconds)
  const utc = new Date(date.getTime() - parts.offsetMs)
  const year = utc.getUTCFullYear()
  return year >= YEAR_MIN && year <= YEAR_MAX ? utc.toISOString() : null
}

/**
 * What a hand edit can leave in a timestamptz column that parseTimestamp cannot
 * turn into an instant: infinity, a date BC, a year past 9999. Such a row is shown
 * as invalid, and these are the values a save may still compare against, so that
 * the same save can replace them.
 */
export function isRawTimestamp(text: string): boolean {
  if (text === 'infinity' || text === '-infinity') return true
  const parts = readParts(text)
  if (!parts || parts.year < YEAR_MIN) return false
  return parts.bc
    ? parts.year <= BC_YEAR_MAX
    : parts.year > YEAR_MAX && parts.year <= POSTGRES_YEAR_MAX
}

/** Whether a save may compare this value against the stored updated_at */
export function isComparableTimestamp(text: string): boolean {
  return parseTimestamp(text) !== null || isRawTimestamp(text)
}
