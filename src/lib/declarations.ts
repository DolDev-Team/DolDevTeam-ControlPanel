import type { ContentObject } from './content-fields'
import { isPlainObject } from './objects'

/** Moving declared tables and configurations between projects, as JSON */

/**
 * The rows inside a pasted text: what "Sao chép khai báo" gives, or the list alone. Null
 * when there is none. What is in a row is read by the document, which keeps only what it
 * knows.
 */
export function parseRows(
  text: string,
  listKey: string
): ContentObject[] | null {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  const rows = isPlainObject(value) ? value[listKey] : value
  if (!Array.isArray(rows)) return null
  const objects = rows.filter(isPlainObject)
  return objects.length > 0 ? (objects as ContentObject[]) : null
}

/** Rows without the ids this panel gave them, which mean nothing elsewhere */
export function cleanRows(rows: ContentObject[]): ContentObject[] {
  return rows.map(({ id: _id, ...row }) => row)
}

/** The rows with new ones after them. A name that is already there stays as it is */
export function mergeRows(
  current: ContentObject[],
  added: ContentObject[],
  nameKey: string,
  newId: () => string
): ContentObject[] {
  const names = new Set(current.map((row) => row[nameKey]))
  const merged = [...current]
  for (const row of added) {
    if (names.has(row[nameKey])) continue
    names.add(row[nameKey])
    merged.push({ ...row, id: newId() })
  }
  return merged
}
