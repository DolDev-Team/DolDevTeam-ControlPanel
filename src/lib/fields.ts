import { z } from 'zod'
import { isPlainObject, stableJson } from './objects'
import type { Layer, Platform } from './platforms'
import { PLATFORMS } from './platforms'
import { httpUrl } from './schema'

/**
 * Settings described as data. One description gives the form, the check on the
 * server and the list of changes, so a new setting needs no new screen. Module
 * code declares fields here; the Custom Config Schema of phase 1 stores the same
 * shape in the database.
 */

interface FieldBase {
  /** The name the app reads. It never changes once an app has shipped with it */
  key: string
  label: string
  help?: string
}

export interface TextFieldDef extends FieldBase {
  type: 'text'
  maxLength?: number
  placeholder?: string
}

export interface UrlFieldDef extends FieldBase {
  type: 'url'
  placeholder?: string
}

export interface NumberFieldDef extends FieldBase {
  type: 'integer' | 'number'
  min?: number
  max?: number
  /** Shown after the box, such as `giây` */
  unit?: string
}

export interface BooleanFieldDef extends FieldBase {
  type: 'boolean'
}

export interface SelectFieldDef extends FieldBase {
  type: 'select'
  options: { value: string; label: string }[]
}

export type FieldDef =
  | TextFieldDef
  | UrlFieldDef
  | NumberFieldDef
  | BooleanFieldDef
  | SelectFieldDef

export type FieldValue = string | number | boolean
export type FieldValues = Record<string, FieldValue | null | undefined>

const TEXT_MAX = 2000

/** The check for one filled-in field */
export function fieldSchema(field: FieldDef): z.ZodType<FieldValue> {
  switch (field.type) {
    case 'text':
      return z
        .string()
        .trim()
        .min(1)
        .max(field.maxLength ?? TEXT_MAX)
    case 'url':
      return httpUrl
    case 'integer':
    case 'number': {
      let schema = z.number().finite()
      if (field.type === 'integer') {
        schema = schema.int('Hãy nhập một số nguyên')
      }
      if (field.min !== undefined) schema = schema.min(field.min)
      if (field.max !== undefined) schema = schema.max(field.max)
      return schema
    }
    case 'boolean':
      return z.boolean()
    case 'select':
      return z
        .string()
        .refine((value) => field.options.some((o) => o.value === value), {
          message: 'Giá trị không nằm trong danh sách cho phép',
        })
  }
}

/**
 * A value for every platform plus what differs per platform. An empty field in
 * `overrides` falls back to `base`; empty in both, the app uses its own default.
 */
export interface Layered {
  base: Record<string, FieldValue>
  overrides: Partial<Record<Platform, Record<string, FieldValue>>>
}

export const EMPTY_LAYERED: Layered = { base: {}, overrides: {} }

/** Only the fields that hold something */
function filledIn(values: FieldValues): Record<string, FieldValue> {
  const clean: Record<string, FieldValue> = {}
  for (const [key, value] of Object.entries(values)) {
    if (value !== null && value !== undefined) clean[key] = value
  }
  return clean
}

/** What a form sends: every field present, empty ones as null */
export interface LayeredFormValues {
  base: FieldValues
  overrides: Partial<Record<Platform, FieldValues>>
}

export type LayeredSchema = z.ZodType<Layered, z.ZodTypeDef, LayeredFormValues>

/** The check for a whole layered value. Empty fields and empty platforms go */
export function layeredSchema(fields: FieldDef[]): LayeredSchema {
  const layer = z
    .object(
      Object.fromEntries(
        fields.map((field) => [field.key, fieldSchema(field).nullish()])
      )
    )
    .strict()
    .transform((values) => filledIn(values as FieldValues))
  const overrides = z
    .object(
      Object.fromEntries(
        PLATFORMS.map((platform) => [platform, layer.optional()])
      )
    )
    .strict()
    .transform((value) => {
      const kept: Layered['overrides'] = {}
      for (const platform of PLATFORMS) {
        const values = (value as Layered['overrides'])[platform]
        if (values && Object.keys(values).length > 0) kept[platform] = values
      }
      return kept
    })
  return z
    .object({ base: layer, overrides })
    .strict() as unknown as LayeredSchema
}

/** Every field of every shown platform present, so a form can tell what changed */
export function toFormValues(
  fields: FieldDef[],
  platforms: Platform[],
  value: Layered
): LayeredFormValues {
  const fill = (values: FieldValues = {}): FieldValues =>
    Object.fromEntries(
      fields.map((field) => [field.key, values[field.key] ?? null])
    )
  return {
    base: fill(value.base),
    // A platform switched off since keeps what it had, rather than losing it here
    overrides: Object.fromEntries(
      PLATFORMS.filter(
        (platform) => platforms.includes(platform) || value.overrides[platform]
      ).map((platform) => [platform, fill(value.overrides[platform])])
    ),
  }
}

/**
 * Reads a stored value that may be missing or from an older version of the code. A
 * field the code has dropped since is left out here, for drafts, live values and
 * history alike. Otherwise one dropped field would make every version that ever held
 * it impossible to publish or restore.
 */
export function readLayered(fields: FieldDef[], value: unknown): Layered {
  if (!isPlainObject(value)) return EMPTY_LAYERED
  const declared = (values: unknown): Record<string, FieldValue> =>
    isPlainObject(values)
      ? filledIn(
          Object.fromEntries(
            fields
              .filter(({ key }) => Object.hasOwn(values, key))
              .map(({ key }) => [key, values[key] as FieldValue])
          )
        )
      : {}
  const stored = isPlainObject(value.overrides) ? value.overrides : {}
  const overrides: Layered['overrides'] = {}
  for (const platform of PLATFORMS) {
    const values = declared(stored[platform])
    if (Object.keys(values).length > 0) overrides[platform] = values
  }
  return { base: declared(value.base), overrides }
}

/** What one platform ends up with */
export function resolveLayered(
  value: Layered,
  platform: Platform
): Record<string, FieldValue> {
  return { ...value.base, ...value.overrides[platform] }
}

function layerValues(value: Layered, layer: Layer): Record<string, FieldValue> {
  return (layer === 'base' ? value.base : value.overrides[layer]) ?? {}
}

/** The layers two values differ in: what a role's platform scope is checked on */
export function changedLayers(before: Layered, after: Layered): Layer[] {
  return (['base', ...PLATFORMS] as Layer[]).filter(
    (layer) =>
      stableJson(layerValues(before, layer)) !==
      stableJson(layerValues(after, layer))
  )
}

export interface FieldChange {
  layer: Layer
  key: string
  label: string
  before: FieldValue | null
  after: FieldValue | null
}

/** Every field two values differ in. One nobody declared is listed by its key */
export function diffLayered(
  fields: FieldDef[],
  before: Layered,
  after: Layered
): FieldChange[] {
  const labels = new Map(fields.map((field) => [field.key, field.label]))
  return changedLayers(before, after).flatMap((layer) => {
    const old = layerValues(before, layer)
    const next = layerValues(after, layer)
    const keys = new Set([
      ...fields.map((field) => field.key),
      ...Object.keys(old),
      ...Object.keys(next),
    ])
    return [...keys]
      .filter((key) => old[key] !== next[key])
      .map((key) => ({
        layer,
        key,
        label: labels.get(key) ?? key,
        before: old[key] ?? null,
        after: next[key] ?? null,
      }))
  })
}

/** A value as people read it, with the name of an option and the unit of a number */
export function formatFieldValue(
  field: FieldDef | undefined,
  value: FieldValue | null
): string {
  if (value === null) return 'Để trống'
  if (typeof value === 'boolean') return value ? 'Bật' : 'Tắt'
  if (field?.type === 'select') {
    return field.options.find((o) => o.value === value)?.label ?? String(value)
  }
  if (typeof value === 'number') {
    const text = value.toLocaleString('vi-VN')
    const unit =
      field?.type === 'integer' || field?.type === 'number' ? field.unit : null
    return unit ? `${text} ${unit}` : text
  }
  return value
}
