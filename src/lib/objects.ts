export type PlainObject = Record<string, unknown>

/** True for `{}` and null-prototype objects, also from another realm */
export function isPlainObject(value: unknown): value is PlainObject {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const prototype = Object.getPrototypeOf(value)
  return prototype === null || Object.getPrototypeOf(prototype) === null
}

/** Text that is the same for equal JSON values, whatever the order of their keys */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (!isPlainObject(value)) return JSON.stringify(value) ?? 'null'
  const entries = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
  return `{${entries.join(',')}}`
}

/** The named fields two versions of a record differ in, for the log */
export function changedFields<T extends object>(
  before: T,
  after: T,
  keys: (keyof T)[]
): { before: Partial<T>; after: Partial<T> } {
  const changed = keys.filter(
    (key) => stableJson(before[key]) !== stableJson(after[key])
  )
  const pick = (from: T) =>
    Object.fromEntries(changed.map((key) => [key, from[key]])) as Partial<T>
  return { before: pick(before), after: pick(after) }
}
