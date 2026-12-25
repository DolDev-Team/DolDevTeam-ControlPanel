import { ZodIssueCode } from 'zod'
import type { z } from 'zod'
import type {
  ContentIssue,
  ContentObject,
  ContentTab,
} from '~/lib/content-fields'
import {
  diffContent,
  lockedIssues,
  objectSchema,
  readObject,
  tabFields,
} from '~/lib/content-fields'
import type { FieldDef, FieldRules, FieldValue, Layered } from '~/lib/fields'
import {
  EMPTY_LAYERED,
  diffLayered,
  formatFieldValue,
  layeredSchema,
  readLayered,
} from '~/lib/fields'
import type { ModuleAction } from '~/lib/permissions'
import type { Layer } from '~/lib/platforms'

/** One line of "what changes", as the publish dialog and the history show it */
export interface DocumentChange {
  /** Which platforms feel it. A role's platform scope is checked against this */
  layer: Layer
  label: string
  before: string
  after: string
}

/**
 * One piece of configuration a module keeps per environment. Drafts, publishing,
 * history, restoring, permissions and the log work for any of these; a module only
 * says what a value looks like.
 */
export interface DocumentDef<T = unknown> {
  key: string
  label: string
  /** What it is for, where the module's own sentence is not enough */
  description?: string
  /** Set when the value is made of declared fields, which then draw the form */
  fields?: FieldDef[]
  /** Set when the value is structured content: the tabs its form is drawn on */
  tabs?: ContentTab[]
  /** The page of the website that shows most of it */
  previewPath?: string
  /**
   * Read by this panel alone, such as which tables an app has. It is never written to
   * the public file, so publishing one tells no app and no website.
   */
  isInternal?: boolean
  /**
   * Whom structured content belongs to: the web, or every platform. A role that covers
   * only some platforms may change it only where this is one of them.
   */
  contentLayer?: 'web' | 'base'
  schema: z.ZodType<T, z.ZodTypeDef, unknown>
  empty: T
  /**
   * Reads a stored value, also one an older version of the code wrote. Never throws,
   * and leaves out what the code has dropped since, so old versions stay restorable.
   */
  read(value: unknown): T
  changes(before: T, after: T): DocumentChange[]
  /**
   * What may not be changed from what is live today, such as an address already handed
   * to a store. The form shows these, and the server refuses them.
   */
  guard?(live: T, next: T): ContentIssue[]
  /**
   * Why this person may not make this change, or null. For what a permission alone
   * cannot say, such as a table only owners may open.
   */
  refuse?(person: { isOwner: boolean }, before: T, after: T): string | null
}

/** A document made of fields, with a common value and overrides per platform */
export function fieldsDocument({
  key,
  label,
  description,
  fields,
  rules,
}: {
  key: string
  label: string
  description?: string
  fields: FieldDef[]
  /** Rules no single field can hold, checked on what each platform ends up with */
  rules?: FieldRules
}): DocumentDef<Layered> & { fields: FieldDef[] } {
  const byKey = new Map(fields.map((field) => [field.key, field]))
  return {
    key,
    label,
    description,
    fields,
    schema: layeredSchema(fields, rules) as DocumentDef<Layered>['schema'],
    empty: EMPTY_LAYERED,
    read: (value) => readLayered(fields, value),
    changes: (before, after) =>
      diffLayered(fields, before, after).map(({ layer, key, ...change }) => {
        const asText = (value: FieldValue | null) =>
          value === null && layer !== 'base'
            ? 'Theo giá trị chung'
            : formatFieldValue(byKey.get(key), value)
        return {
          layer,
          label: change.label,
          before: asText(change.before),
          after: asText(change.after),
        }
      }),
  }
}

/** A dotted path as zod writes one: rows are numbers there */
export function issuePath(path: string): (string | number)[] {
  return path
    .split('.')
    .map((part) => (/^\d+$/.test(part) ? Number(part) : part))
}

/**
 * A document of structured content: texts in two languages, images and lists. It has no
 * value per platform, so everything in it belongs to the web; what only this panel reads
 * belongs to every platform.
 */
export function contentDocument({
  key,
  label,
  description,
  tabs,
  empty,
  rules,
  previewPath = '/',
  isInternal = false,
  contentLayer = isInternal ? 'base' : 'web',
  refuse,
}: {
  key: string
  label: string
  description?: string
  tabs: ContentTab[]
  /** What is shown while nobody has published anything: usually what the code has */
  empty: ContentObject
  /** Rules no single field can hold, such as two rows with the same address */
  rules?: (value: ContentObject, issue: (found: ContentIssue) => void) => void
  previewPath?: string
  isInternal?: boolean
  /** `base` for content every platform reads, such as the flags of an app */
  contentLayer?: 'web' | 'base'
  refuse?: DocumentDef<ContentObject>['refuse']
}): DocumentDef<ContentObject> & { tabs: ContentTab[] } {
  const fields = tabFields(tabs)
  return {
    key,
    label,
    description,
    tabs,
    previewPath,
    isInternal,
    contentLayer,
    refuse,
    schema: objectSchema(fields).superRefine((value, context) =>
      rules?.(value, ({ path, message }) =>
        context.addIssue({
          code: ZodIssueCode.custom,
          path: issuePath(path),
          message,
        })
      )
    ),
    empty: readObject(fields, empty),
    read: (value) => readObject(fields, value),
    changes: (before, after) =>
      diffContent(fields, before, after).map((change) => ({
        layer: contentLayer,
        ...change,
      })),
    guard: (live, next) => lockedIssues(fields, live, next),
  }
}

/** Names of icons the sidebar can draw. Plain text, so a manifest stays data */
export type ModuleIcon =
  | 'sliders'
  | 'website'
  | 'people'
  | 'table'
  | 'gauge'
  | 'power'
  | 'flag'
  | 'megaphone'
  | 'key'
  | 'files'
  | 'code'

export interface ModuleManifest {
  /** Part of the address and of permission names, so it never changes */
  id: string
  name: string
  description: string
  icon: ModuleIcon
  /** What a role can be given here */
  actions: ModuleAction[]
  documents: (DocumentDef<never> | DocumentDef)[]
}
