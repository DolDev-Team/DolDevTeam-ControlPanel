import type { ContentObject, TextContent } from '~/lib/content-fields'

/** Small makers and readers, so a document reads as a list of what it holds */

export type Options<T> = Partial<Omit<T, 'type' | 'key' | 'label'>>

export function text(
  key: string,
  label: string,
  options: Options<TextContent> = {}
): TextContent {
  return { type: 'text', key, label, ...options }
}

export function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

export function rowsOf(value: ContentObject, key: string): ContentObject[] {
  const rows = value[key]
  return Array.isArray(rows) ? (rows as ContentObject[]) : []
}

/** The positions of names already used by an earlier row. Empty ones do not count */
export function repeated(names: string[]): number[] {
  return names.flatMap((name, index) =>
    name !== '' && names.indexOf(name) !== index ? [index] : []
  )
}
