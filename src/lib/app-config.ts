import { z } from 'zod'
import { stepUpShape } from './auth-schema'
import { isPlainObject } from './objects'
import type { PlainObject } from './objects'
import './schema'

/**
 * Configuration an app keeps in a table of its own database, one row per version, and
 * reads by itself. The module Cấu hình riêng describes its boxes; the form, the check
 * and the list of changes are drawn from that. Pure, for the browser and the server.
 */

export type ConfigKind = 'integer' | 'number' | 'boolean' | 'text' | 'select'

export interface ConfigBox {
  key: string
  label: string
  help: string
  kind: ConfigKind
  /** Shown after the box: what is typed, not what is stored */
  unit: string
  /** Stored value = typed value × this. 1 stores what was typed */
  scale: number
  /** In the unit people type */
  min: number | null
  max: number | null
  /** What an empty box means, as 'Không giới hạn'. Empty text: it may not be empty */
  emptyMeans: string
  options: { value: string; label: string }[]
}

export interface AppConfig {
  id: string
  /** Its place in the address */
  key: string
  label: string
  description: string
  /** Where versions go: a table this panel may read and add to */
  table: string
  versionColumn: string
  valueColumn: string
  noteColumn: string
  timeColumn: string
  /** Where the boxes sit inside the stored object, such as ['tiers'] */
  path: string[]
  /** The same boxes once per variant, such as one set per plan. May be none */
  variants: { key: string; label: string }[]
  boxes: ConfigBox[]
  /** What the app uses while there is no version at all, or for a box a version lacks */
  initial: unknown
}

export type BoxValue = string | number | boolean | null
export type BoxValues = Record<string, BoxValue>

/** The sets of boxes a form has: one per variant, or one for the whole value */
export function variantsOf(
  config: AppConfig
): { key: string; label: string }[] {
  return config.variants.length > 0 ? config.variants : [{ key: '', label: '' }]
}

/** Rounding is the point of a scale: 1.5 MB is a whole number of bytes */
function storesWhole({ kind, scale }: ConfigBox): boolean {
  return kind === 'integer' || scale !== 1
}

function boxSchema(box: ConfigBox): z.ZodTypeAny {
  let schema: z.ZodTypeAny
  switch (box.kind) {
    case 'integer':
    case 'number': {
      let value = z.number().finite()
      if (storesWhole(box)) value = value.int('Hãy nhập một số nguyên').safe()
      const bound = (limit: number, round: (x: number) => number) =>
        storesWhole(box) ? round(limit * box.scale) : limit
      if (box.min !== null) value = value.min(bound(box.min, Math.floor))
      if (box.max !== null) value = value.max(bound(box.max, Math.ceil))
      schema = value
      break
    }
    case 'boolean':
      schema = z.boolean()
      break
    case 'select':
      schema = z
        .string()
        .refine((value) => box.options.some((o) => o.value === value), {
          message: 'Giá trị không nằm trong danh sách cho phép',
        })
      break
    case 'text':
      schema = z.string().min(1).max(10_000)
  }
  return box.emptyMeans === '' ? schema : schema.nullable()
}

/** Exactly the declared boxes, as they are stored: what a new version must be */
export function configSchema(config: AppConfig): z.ZodType<unknown> {
  const boxes = z
    .object(
      Object.fromEntries(config.boxes.map((box) => [box.key, boxSchema(box)]))
    )
    .strict()
  const body =
    config.variants.length > 0
      ? z
          .object(
            Object.fromEntries(config.variants.map(({ key }) => [key, boxes]))
          )
          .strict()
      : boxes
  return config.path.reduceRight<z.ZodTypeAny>(
    (inner, key) => z.object({ [key]: inner }).strict(),
    body
  )
}

/** Found where an object should be and is not. No box accepts it */
const UNREADABLE = Symbol('unreadable')

/** undefined only when nothing is there, which is not the same as something wrong */
function own(value: unknown, key: string): unknown {
  if (value === undefined) return undefined
  if (!isPlainObject(value)) return UNREADABLE
  return Object.hasOwn(value, key) ? value[key] : undefined
}

/** What is stored for each variant, before any box of it is checked */
function storedSets(config: AppConfig, value: unknown): unknown[] {
  const body = config.path.reduce<unknown>(own, value)
  return variantsOf(config).map(({ key }) =>
    key === '' ? body : own(body, key)
  )
}

/** The boxes of each variant as a stored value has them; what is not right is missing */
export function readBoxes(config: AppConfig, value: unknown): BoxValues[] {
  return storedSets(config, value).map((stored) =>
    Object.fromEntries(
      config.boxes.flatMap((box) => {
        const parsed = boxSchema(box).safeParse(own(stored, box.key))
        return parsed.success ? [[box.key, parsed.data as BoxValue]] : []
      })
    )
  )
}

/** The boxes a version says nothing about: they were declared after it went out */
export function absentBoxes(config: AppConfig, value: unknown): ConfigBox[] {
  const sets = storedSets(config, value)
  return config.boxes.filter(({ key }) =>
    sets.some((stored) => own(stored, key) === undefined)
  )
}

/**
 * The boxes a form opens with. One the version says nothing about holds what the app
 * uses without it, so a box declared later never stands in the way of the next version.
 * One that holds something wrong stays missing: nobody can tell what the app makes of it.
 */
export function openBoxes(config: AppConfig, value: unknown): BoxValues[] {
  const stored = storedSets(config, value)
  const builtIn = readBoxes(config, config.initial)
  return readBoxes(config, value).map((set, index) => ({
    ...Object.fromEntries(
      Object.entries(builtIn[index]).filter(
        ([key]) => own(stored[index], key) === undefined
      )
    ),
    ...set,
  }))
}

/** The boxes put back where the app looks for them, and nothing else */
export function buildConfig(config: AppConfig, sets: BoxValues[]): unknown {
  const body: PlainObject =
    config.variants.length > 0
      ? Object.fromEntries(
          config.variants.map(({ key }, index) => [key, sets[index]])
        )
      : sets[0]
  return config.path.reduceRight<PlainObject>(
    (inner, key) => ({ [key]: inner }),
    body
  )
}

export type ConfigMatch =
  /** Exactly what is declared */
  | 'same'
  /** Every box can be filled, with things nobody declared: a new version drops them */
  | 'extra'
  /** Some box is not in it, and what the app uses without it is known */
  | 'partial'
  /** Some box holds something else, or is missing with nothing to go by */
  | 'broken'

export function matchConfig(config: AppConfig, value: unknown): ConfigMatch {
  const isWhole = openBoxes(config, value).every((set) =>
    config.boxes.every(({ key }) => Object.hasOwn(set, key))
  )
  if (!isWhole) return 'broken'
  const parsed = configSchema(config).safeParse(value)
  if (parsed.success) return 'same'
  return parsed.error.issues.some(
    ({ code }) => code === z.ZodIssueCode.unrecognized_keys
  )
    ? 'extra'
    : 'partial'
}

const MAX_DECIMALS = 4

/** A stored number in the unit people type, with no zeros at its end */
function typedNumber(box: ConfigBox, value: number): string {
  return String(Number((value / box.scale).toFixed(MAX_DECIMALS)))
}

export function formatBox(box: ConfigBox, value: BoxValue | undefined): string {
  if (value === undefined) return 'Không đọc được'
  if (value === null) return box.emptyMeans
  if (typeof value === 'boolean') return value ? 'Bật' : 'Tắt'
  if (typeof value === 'number') {
    const text = (value / box.scale).toLocaleString('vi-VN', {
      maximumFractionDigits: MAX_DECIMALS,
    })
    return box.unit ? `${text} ${box.unit}` : text
  }
  return box.options.find((option) => option.value === value)?.label ?? value
}

export interface ConfigChange {
  layer: 'base'
  label: string
  before: string
  after: string
}

/** One version to compare: what each box holds, and how that reads */
function readSide(config: AppConfig, value: unknown) {
  const stored = storedSets(config, value)
  const sets = readBoxes(config, value)
  const isAbsent = (index: number, { key }: ConfigBox) =>
    own(stored[index], key) === undefined
  return {
    isAbsent,
    valueOf: (index: number, { key }: ConfigBox) => sets[index][key],
    textOf: (index: number, box: ConfigBox) =>
      isAbsent(index, box) ? 'Chưa có' : formatBox(box, sets[index][box.key]),
  }
}

/**
 * Every box two versions differ in. One that cannot be read counts as different.
 * @param before undefined when there was no version: the app ran on its own values, and
 * goes on with them for any box its first version says nothing about
 */
export function diffConfig(
  config: AppConfig,
  before: unknown,
  after: unknown
): ConfigChange[] {
  const isFirst = before === undefined
  const old = readSide(config, isFirst ? config.initial : before)
  const next = readSide(config, after)
  return variantsOf(config).flatMap((variant, index) =>
    config.boxes
      .filter(
        (box) =>
          old.valueOf(index, box) !== next.valueOf(index, box) &&
          !(isFirst && next.isAbsent(index, box))
      )
      .map((box) => ({
        layer: 'base' as const,
        label: [variant.label, box.label].filter(Boolean).join(' › '),
        before: old.textOf(index, box),
        after: next.textOf(index, box),
      }))
  )
}

// ---------- What the form holds ----------

/** Select refuses an empty value */
export const NO_CHOICE = '~'

/** One set of boxes as typed. An empty text is an empty box */
export type BoxTexts = Record<string, string>

export function toBoxTexts(config: AppConfig, set: BoxValues): BoxTexts {
  return Object.fromEntries(
    config.boxes.map((box) => {
      const value = set[box.key]
      const hasChoices = box.kind === 'boolean' || box.kind === 'select'
      if (value === undefined) return [box.key, '']
      if (value === null) return [box.key, hasChoices ? NO_CHOICE : '']
      return [
        box.key,
        typeof value === 'number' ? typedNumber(box, value) : String(value),
      ]
    })
  )
}

const NUMBER = /^-?\d+(?:[.,]\d+)?$/

function rangeText({ min, max, unit }: ConfigBox): string {
  const say = (value: number) => value.toLocaleString('vi-VN')
  const after = unit ? ` ${unit}` : ''
  if (min !== null && max !== null) {
    return `Hãy nhập từ ${say(min)} đến ${say(max)}${after}`
  }
  if (min !== null) return `Hãy nhập từ ${say(min)}${after} trở lên`
  return max === null
    ? 'Hãy nhập một số'
    : `Hãy nhập không quá ${say(max)}${after}`
}

function readBoxText(
  box: ConfigBox,
  text: string
): { value: BoxValue } | { error: string } {
  if (text === '' || text === NO_CHOICE) {
    return box.emptyMeans === ''
      ? { error: 'Hãy nhập nội dung này' }
      : { value: null }
  }
  if (box.kind === 'boolean') return { value: text === 'true' }
  if (box.kind === 'text' || box.kind === 'select') {
    const parsed = boxSchema(box).safeParse(text)
    return parsed.success
      ? { value: text }
      : { error: parsed.error.issues[0].message }
  }
  const typed = NUMBER.test(text) ? Number(text.replace(',', '.')) : Number.NaN
  if (Number.isNaN(typed)) return { error: 'Hãy nhập một số' }
  if (box.kind === 'integer' && !Number.isInteger(typed)) {
    return { error: 'Hãy nhập một số nguyên' }
  }
  if (
    (box.min !== null && typed < box.min) ||
    (box.max !== null && typed > box.max)
  ) {
    return { error: rangeText(box) }
  }
  return { value: storesWhole(box) ? Math.round(typed * box.scale) : typed }
}

/**
 * Reads the typed boxes into a value to publish. A box that still says what it was
 * opened with keeps the stored number exactly, whatever was lost in showing it.
 */
export function boxTextsSchema(config: AppConfig, opened: BoxValues[]) {
  return z
    .array(z.record(z.string()))
    .length(opened.length)
    .transform((sets, context) =>
      buildConfig(
        config,
        sets.map((texts, index) => {
          const before = toBoxTexts(config, opened[index])
          return Object.fromEntries(
            config.boxes.map((box) => {
              const stored = opened[index][box.key]
              const text = (texts[box.key] ?? '').trim()
              if (stored !== undefined && text === before[box.key]) {
                return [box.key, stored]
              }
              const result = readBoxText(box, text)
              if ('value' in result) return [box.key, result.value]
              context.addIssue({
                code: z.ZodIssueCode.custom,
                path: [index, box.key],
                message: result.error,
              })
              return [box.key, null]
            })
          )
        })
      )
    )
}

// ---------- What the API accepts and answers ----------

export const CONFIG_NOTE_MAX = 200

/** The value in it is checked against its declaration afterwards */
export const publishConfigSchema = z
  .object({
    ...stepUpShape,
    value: z.unknown(),
    note: z.string().trim().max(CONFIG_NOTE_MAX),
    /** The newest version there was when the form was opened, null for none */
    expectedVersion: z.string().nullable(),
  })
  .strict()

/** A version as the history shows it */
export interface ConfigVersion {
  version: string
  value: unknown
  note: string | null
  createdAt: string | null
}
