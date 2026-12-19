import { z } from 'zod'
import { isHttpUrl } from './schema'

/** What an address in a website's content may be. The website checks the same again */

const UNSAFE_URL_CHARS = /[\u0000-\u001f\u007f\\]/
const ENCODED_SEPARATOR = /%(2f|5c)/i
const PRIVATE_PATHS = ['/_next', '/api', '/admin']
/** Only used to resolve a root-relative value; never requested */
const RESOLVE_BASE = 'https://root-relative.invalid'

export const URL_MAX_LENGTH = 2048

/** A path on the website itself, off its private routes however it is spelled */
export function isSitePath(value: string): boolean {
  if (
    !value.startsWith('/') ||
    value.startsWith('//') ||
    UNSAFE_URL_CHARS.test(value)
  ) {
    return false
  }
  try {
    const url = new URL(value, RESOLVE_BASE)
    if (url.origin !== RESOLVE_BASE || ENCODED_SEPARATOR.test(url.pathname)) {
      return false
    }
    const path = decodeURIComponent(url.pathname).toLowerCase()
    return (
      !path.includes('//') &&
      !PRIVATE_PATHS.some(
        (prefix) => path === prefix || path.startsWith(`${prefix}/`)
      )
    )
  } catch {
    return false
  }
}

/** Something `<img src>` may hold: http(s), or a file that ships with the website */
export function isImageRef(value: string): boolean {
  return isHttpUrl(value) || isSitePath(value)
}

/** A contact link may also be an email address or a phone number */
export function isContactUrl(value: string): boolean {
  if (isHttpUrl(value)) return true
  if (value.startsWith('mailto:')) {
    return z.string().email().safeParse(value.slice('mailto:'.length)).success
  }
  return /^tel:[+0-9 ()-]{3,32}$/.test(value)
}

/** YYYY-MM-DD, and a day that exists: 2026-02-30 is not one */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}
