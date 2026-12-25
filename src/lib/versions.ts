/**
 * Versions as stores write them: two or three numbers with dots between. They are
 * compared number by number, so 1.10 is newer than 1.9, and a part left out is 0.
 */

const VERSION = /^\d{1,9}\.\d{1,9}(?:\.\d{1,9})?$/

export const VERSION_MESSAGE = 'Phiên bản phải có dạng 1.2 hoặc 1.2.3'

/** Whether a text is a version that can be compared */
export function isVersion(value: string): boolean {
  return VERSION.test(value)
}

/** Below 0 when `a` is older than `b`, above 0 when it is newer, 0 for the same one */
export function compareVersions(a: string, b: string): number {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0)
    if (difference !== 0) return Math.sign(difference)
  }
  return 0
}

/**
 * How two versions of a form compare, or null while either is empty or mistyped: a
 * rule about both has nothing to say until each is a version.
 */
export function versionOrder(a: unknown, b: unknown): number | null {
  return typeof a === 'string' &&
    typeof b === 'string' &&
    isVersion(a) &&
    isVersion(b)
    ? compareVersions(a, b)
    : null
}
