import { describe, expect, test } from 'bun:test'
import { readNumber } from '~/components/admin/documents/config-field'
import {
  EMPTY_LAYERED,
  changedLayers,
  layeredSchema,
  readLayered,
  resolveLayered,
  toFormValues,
} from '~/lib/fields'
import { slugSchema } from '~/lib/project-schema'
import { viErrorMap } from '~/lib/schema'
import { systemConfig } from '~/modules/remote-config/manifest'

const { fields, schema } = systemConfig

describe('layered values', () => {
  test('empty fields and empty platforms are not stored', () => {
    const parsed = schema.parse({
      base: { apiBaseUrl: 'https://api.example.com', requestTimeoutMs: null },
      overrides: { ios: { requestTimeoutMs: null }, android: {} },
    })
    expect(parsed).toEqual({
      base: { apiBaseUrl: 'https://api.example.com' },
      overrides: {},
    })
  })

  test('0 is a value, not an empty field', () => {
    expect(
      schema.parse({ base: { cacheTtlSeconds: 0 }, overrides: {} }).base
    ).toEqual({ cacheTtlSeconds: 0 })
  })

  test('errors name the field in the form', () => {
    const result = layeredSchema(fields).safeParse({
      base: { requestTimeoutMs: 5 },
      overrides: { ios: { logLevel: 'loud' } },
    })
    expect(result.error?.issues.map(({ path }) => path.join('.'))).toEqual([
      'base.requestTimeoutMs',
      'overrides.ios.logLevel',
    ])
  })

  test('unknown fields and platforms are refused', () => {
    expect(schema.safeParse({ base: { x: 1 }, overrides: {} }).success).toBe(
      false
    )
    expect(
      schema.safeParse({ base: {}, overrides: { linux: {} } }).success
    ).toBe(false)
  })

  test('a platform wins over the common value, field by field', () => {
    const value = {
      base: { requestTimeoutMs: 5000, uploadMaxMb: 50 },
      overrides: { ios: { requestTimeoutMs: 9000 } },
    }
    expect(resolveLayered(value, 'ios')).toEqual({
      requestTimeoutMs: 9000,
      uploadMaxMb: 50,
    })
    expect(resolveLayered(value, 'windows')).toEqual(value.base)
  })

  test('says which layers changed, whatever the order of keys', () => {
    const before = {
      base: { requestTimeoutMs: 5000, uploadMaxMb: 50 },
      overrides: { ios: { uploadMaxMb: 10 } },
    }
    expect(
      changedLayers(before, {
        base: { uploadMaxMb: 50, requestTimeoutMs: 5000 },
        overrides: {},
      })
    ).toEqual(['ios'])
  })

  test('a form round trip changes nothing, also for a platform since removed', () => {
    const value = {
      base: { uploadMaxMb: 50 },
      overrides: { windows: { uploadMaxMb: 500 } },
    }
    expect(schema.parse(toFormValues(fields, ['ios'], value))).toEqual(value)
  })

  test('a broken stored value reads as empty instead of failing', () => {
    for (const value of [null, 'x', [], { base: 3, overrides: [] }]) {
      expect(readLayered(fields, value)).toEqual(EMPTY_LAYERED)
    }
  })

  test('a field the code has dropped is left out, and the rest stays', () => {
    const stored = JSON.parse(`{
      "base": { "uploadMaxMb": 50, "gone": 1, "__proto__": { "logLevel": "info" } },
      "overrides": { "ios": { "gone": 2 }, "windows": { "uploadMaxMb": 9 } }
    }`)
    expect(readLayered(fields, stored)).toEqual({
      base: { uploadMaxMb: 50 },
      overrides: { windows: { uploadMaxMb: 9 } },
    })
  })
})

describe('typed values', () => {
  test('a number box takes a comma, and tells empty from a typo', () => {
    expect(readNumber(' 1,5 ')).toBe(1.5)
    expect(readNumber('-3')).toBe(-3)
    expect(readNumber('')).toBeNull()
    expect(readNumber('1.000.000')).toBeNaN()
    expect(readNumber('12abc')).toBeNaN()
  })

  test('an empty box is asked for, not measured', () => {
    const messageFor = (value: string) =>
      slugSchema.safeParse(value, { errorMap: viErrorMap }).error?.issues[0]
        .message
    expect(messageFor('')).toBe('Hãy nhập nội dung này')
    expect(messageFor('a')).not.toBe('Hãy nhập nội dung này')
  })
})
