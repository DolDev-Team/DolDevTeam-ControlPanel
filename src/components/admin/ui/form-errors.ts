import { format } from 'date-fns'

/** One error of a form, with its dotted path */
export interface FlatError {
  path: string
  message: string
}

/** Narrows to an object whose keys can be walked */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/**
 * The leaves of RHF's nested errors object. A leaf has a string message or type; a
 * field that happens to be named `message` holds an object there, so it recurses.
 * `arr.root`, where RHF keeps an error of a whole array, reads as `arr`.
 */
export function flattenErrors(errors: unknown): FlatError[] {
  const result: FlatError[] = []
  /** Collects leaves below one node */
  const walk = (node: unknown, path: string) => {
    if (!isRecord(node)) return
    if (typeof node.message === 'string' || typeof node.type === 'string') {
      result.push({
        path: path.replace(/\.root$/, ''),
        message: typeof node.message === 'string' ? node.message : '',
      })
      return
    }
    for (const [key, child] of Object.entries(node)) {
      if (key !== 'ref') walk(child, path ? `${path}.${key}` : key)
    }
  }
  walk(errors, '')
  return result
}

/** Errors of the form as a whole, from fieldErrors.root, rather than of a field */
export function isRootError(path: string): boolean {
  return path === 'root' || path.startsWith('root.')
}

/** Errors per tab. A form without tabs has no counts */
export function countTabErrors(
  errors: FlatError[],
  tabOfField?: (path: string) => string
): Record<string, number> {
  const counts: Record<string, number> = {}
  if (!tabOfField) return counts
  for (const { path } of errors) {
    if (isRootError(path)) continue
    const tab = tabOfField(path)
    counts[tab] = (counts[tab] ?? 0) + 1
  }
  return counts
}

/** 'A', 'A và B', 'A, B và C' */
function joinNames(names: string[]): string {
  if (names.length < 2) return names.join('')
  return `${names.slice(0, -1).join(', ')} và ${names[names.length - 1]}`
}

/**
 * The sentence in the save bar: 'Còn 2 lỗi ở tab Nội dung'. Without tabs it just
 * counts. A message about the whole form, or a failed request, stands alone.
 */
export function summarizeErrors(
  errors: FlatError[],
  tabCounts: Record<string, number>,
  tabLabels: Record<string, string> = {},
  requestError: string | null = null
): string | null {
  const fieldErrors = errors.filter(({ path }) => !isRootError(path))
  const rootError = errors.find(({ path }) => isRootError(path))
  if (fieldErrors.length === 0) return rootError?.message || requestError
  const tabs = Object.keys(tabCounts)
  const count = `Còn ${fieldErrors.length} lỗi`
  if (tabs.length === 0) return `${count} cần sửa`
  if (tabs.length > 3) return `${count} ở ${tabs.length} tab`
  return `${count} ở tab ${joinNames(tabs.map((tab) => tabLabels[tab] ?? tab))}`
}

/** Server fieldErrors as one entry per field. 'root' stays recognisable */
export function serverErrorsToFlat(
  fieldErrors: Record<string, string[]>
): FlatError[] {
  return Object.entries(fieldErrors).map(([path, messages]) => ({
    path: path === 'root' ? 'root.server' : path,
    message: messages[0] ?? 'Giá trị không hợp lệ',
  }))
}

/**
 * What people go by: Vietnamese names end with the given name, and an account named
 * after its email ('owner') gets a capital, so that it does not read as machine-made.
 */
export function shortName(name: string): string {
  const trimmed = name.trim()
  const [person] = trimmed.includes('@') ? trimmed.split('@') : [trimmed]
  const last = person.split(/\s+/).pop() ?? ''
  return last.charAt(0).toLocaleUpperCase('vi') + last.slice(1)
}

/**
 * 'Hậu vừa cập nhật lúc 22:31'. The date joins in when it was not today, and a
 * person who could not be told stays unnamed.
 */
export function conflictMessage(
  details: { updatedAt?: unknown; updatedBy?: unknown } | undefined,
  now: Date = new Date()
): string {
  const who =
    typeof details?.updatedBy === 'string' && details.updatedBy.trim() !== ''
      ? shortName(details.updatedBy)
      : 'Có người'
  const stamp =
    typeof details?.updatedAt === 'string' ? new Date(details.updatedAt) : null
  if (!stamp || Number.isNaN(stamp.getTime())) {
    return `${who} vừa cập nhật nội dung này`
  }
  const sameDay = format(stamp, 'yyyy-MM-dd') === format(now, 'yyyy-MM-dd')
  return `${who} vừa cập nhật lúc ${format(
    stamp,
    sameDay ? 'HH:mm' : 'HH:mm, dd/MM/yyyy'
  )}`
}

const FOCUSABLE =
  'input:not([type="hidden"]):not(:disabled), textarea:not(:disabled), select:not(:disabled), button:not(:disabled), [tabindex]:not([tabindex="-1"])'

/**
 * The element of a field: its control by name, or a wrapper marked data-field for
 * widgets without one. A path with no element of its own uses its nearest parent,
 * since `title` is the error of a pair of inputs and `items.2.x` may be inside a row.
 */
export function findFieldElement(
  root: ParentNode,
  path: string
): HTMLElement | null {
  const parts = path.split('.')
  while (parts.length > 0) {
    const name = parts.join('.')
    const quoted = name.replace(/["\\]/g, '\\$&')
    const found = root.querySelector<HTMLElement>(
      `[name="${quoted}"], [data-field="${quoted}"]`
    )
    if (found) return found
    parts.pop()
  }
  return null
}

/** The control to focus for an element: itself, or the first control inside it */
export function focusTargetOf(element: HTMLElement): HTMLElement {
  return element.matches(FOCUSABLE)
    ? element
    : element.querySelector<HTMLElement>(FOCUSABLE) ?? element
}

/** The errors in the order the fields appear on the page, whatever tab they are on */
export function orderByDocument(
  root: ParentNode,
  errors: FlatError[]
): FlatError[] {
  const located = errors.map((error) => ({
    error,
    element: findFieldElement(root, error.path),
  }))
  return located
    .slice()
    .sort((a, b) => {
      if (!a.element) return b.element ? 1 : 0
      if (!b.element) return -1
      if (a.element === b.element) return 0
      return a.element.compareDocumentPosition(b.element) &
        Node.DOCUMENT_POSITION_FOLLOWING
        ? -1
        : 1
    })
    .map(({ error }) => error)
}
