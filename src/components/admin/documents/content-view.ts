import { itemTitle } from '~/lib/content-fields'
import type {
  ContentField,
  ContentObject,
  ContentTab,
  ListContent,
} from '~/lib/content-fields'

/**
 * Where the editor of a structured document is: on one of its tabs, or inside one row
 * of a list with pages. It is written as one text, which is what the form hook calls a
 * tab, so a jump to an error opens the right row and the right tab of it.
 */
export interface ContentView {
  tab: string
  item: { list: string; index: number; tab: string } | null
}

export type PageList = ListContent & {
  pages: NonNullable<ListContent['pages']>
}

export function isPageList(field: ContentField): field is PageList {
  return field.type === 'list' && field.pages !== undefined
}

export function writeView({ tab, item }: ContentView): string {
  return item ? [tab, item.list, item.index, item.tab].join(':') : tab
}

export function readView(text: string): ContentView {
  const [tab, list, index, itemTab] = text.split(':')
  return {
    tab,
    item:
      itemTab === undefined
        ? null
        : { list, index: Number(index), tab: itemTab },
  }
}

/** The tab that has this field, or the first one */
function tabWith(tabs: ContentTab[], key: string | undefined): ContentTab {
  return (
    tabs.find(({ sections }) =>
      sections.some(({ fields }) =>
        fields.some((field) => field.type !== 'links' && field.key === key)
      )
    ) ?? tabs[0]
  )
}

export function findPageList(tab: ContentTab, key: string): PageList | null {
  return (
    tab.sections
      .flatMap(({ fields }) => fields)
      .filter(isPageList)
      .find((field) => field.key === key) ?? null
  )
}

/** The view where the field at a path can be seen and typed in */
export function viewOfField(tabs: ContentTab[], path: string): string {
  const [key, index, inner] = path.split('.')
  const tab = tabWith(tabs, key)
  const list = findPageList(tab, key)
  return writeView({
    tab: tab.id,
    item:
      list && index !== undefined
        ? {
            list: key,
            index: Number(index),
            tab: tabWith(list.pages.tabs, inner).id,
          }
        : null,
  })
}

/** Names for every view that has an error, for the sentence in the save bar */
export function viewLabel(
  tabs: ContentTab[],
  text: string,
  value: ContentObject
): string {
  const view = readView(text)
  const tab = tabs.find(({ id }) => id === view.tab) ?? tabs[0]
  const list = view.item && findPageList(tab, view.item.list)
  if (!view.item || !list) return tab.label
  const rows = value[list.key] as ContentObject[]
  const name = itemTitle(list, rows[view.item.index], view.item.index)
  const { tabs: itemTabs } = list.pages
  const itemTab = itemTabs.find(({ id }) => id === view.item?.tab)
  return itemTabs.length > 1 && itemTab ? `${name} › ${itemTab.label}` : name
}

/** Errors anywhere under one view: a tab counts those of its rows as well */
export function countUnder(
  errors: Record<string, number>,
  prefix: string
): number {
  return Object.entries(errors).reduce(
    (sum, [view, count]) =>
      view === prefix || view.startsWith(`${prefix}:`) ? sum + count : sum,
    0
  )
}

/** Forgets a deleted row wherever a row of another list points at it */
export function dropReferences(
  fields: ContentField[],
  value: ContentObject,
  list: string,
  id: unknown
): { path: string; next: string[] }[] {
  return fields.filter(isPageList).flatMap((field) =>
    (value[field.key] as ContentObject[]).flatMap((row, index) =>
      field.pages.tabs
        .flatMap(({ sections }) =>
          sections.flatMap((section) => section.fields)
        )
        .flatMap((inner) => {
          if (inner.type !== 'references' || inner.to !== list) return []
          const ids = row[inner.key] as string[]
          return ids.includes(String(id))
            ? [
                {
                  path: `${field.key}.${index}.${inner.key}`,
                  next: ids.filter((other) => other !== id),
                },
              ]
            : []
        })
    )
  )
}
