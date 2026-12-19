import type {
  ContentField,
  LocalizedContent,
  TextContent,
} from '~/lib/content-fields'
import { text } from '../makers'
import type { Options } from '../makers'

/** Makers for what a website is made of: texts in two languages, and rows of them */

export { rowsOf, text, textOf } from '../makers'

export function localized(
  key: string,
  label: string,
  options: Options<LocalizedContent> = {}
): LocalizedContent {
  return { type: 'localized', key, label, ...options }
}

/** A heading of the website, where part of it can stand out */
export function title(key: string, label = 'Tiêu đề'): LocalizedContent {
  return localized(key, label, {
    required: true,
    multiline: true,
    markup: true,
  })
}

export function eyebrow(): LocalizedContent {
  return localized('eyebrow', 'Nhãn nhỏ', {
    help: 'Dòng chữ nhỏ phía trên tiêu đề.',
  })
}

/** Rows that are one text in two languages each */
export function localizedRows(
  key: string,
  label: string,
  itemLabel: string,
  help?: string
): ContentField {
  return {
    type: 'list',
    key,
    label,
    help,
    itemLabel,
    of: localized('', 'Nội dung', { required: true, multiline: true }),
  }
}

/** Rows that are one line of text each */
export function textRows(
  key: string,
  label: string,
  itemLabel: string,
  options: Options<TextContent> = {}
): ContentField {
  return {
    type: 'list',
    key,
    label,
    itemLabel,
    help: options.help,
    of: text('', 'Nội dung', { required: true, ...options, help: undefined }),
  }
}
