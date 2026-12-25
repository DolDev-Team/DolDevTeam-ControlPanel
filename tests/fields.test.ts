import { afterEach, describe, expect, test } from 'bun:test'
import { readNumber } from '~/components/admin/documents/config-field'
import {
  EMPTY_LAYERED,
  changedLayers,
  formatFieldValue,
  fromLocalInput,
  layeredIssues,
  layeredSchema,
  readLayered,
  resolveLayered,
  toFormValues,
  toLocalInput,
} from '~/lib/fields'
import type { FieldDef, FieldRules } from '~/lib/fields'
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

describe('dates, versions and percentages', () => {
  const kinds: FieldDef[] = [
    { type: 'datetime', key: 'at', label: 'Lúc' },
    { type: 'version', key: 'version', label: 'Phiên bản' },
    { type: 'percentage', key: 'share', label: 'Tỉ lệ' },
    {
      type: 'text',
      key: 'code',
      label: 'Mã',
      pattern: { test: /^[a-z]+$/, message: 'Chỉ gồm chữ thường' },
    },
  ]
  const parse = (base: Record<string, string | number>) =>
    layeredSchema(kinds).safeParse({ base, overrides: {} })
  const messageFor = (base: Record<string, string | number>) =>
    parse(base).error?.issues[0]?.message

  test('a date names its zone, and is stored as one spelling of the instant', () => {
    for (const at of ['2027-01-01T07:00:00+07:00', '2027-01-01T00:00:00Z']) {
      expect(parse({ at }).data?.base.at).toBe('2027-01-01T00:00:00.000Z')
    }
    for (const at of ['2027-01-01T07:00', '2027-02-30T07:00:00Z', 'mai', '']) {
      expect(messageFor({ at })).toBe('Hãy chọn đủ ngày và giờ')
    }
  })

  test('each kind refuses what it cannot mean, in words', () => {
    expect(parse({ version: '1.2', share: 0, code: 'ok' }).success).toBe(true)
    expect(messageFor({ version: '1' })).toBe(
      'Phiên bản phải có dạng 1.2 hoặc 1.2.3'
    )
    expect(messageFor({ share: 1.5 })).toBe('Hãy nhập một số nguyên')
    expect(parse({ share: 101 }).success).toBe(false)
    expect(parse({ share: -1 }).success).toBe(false)
    expect(messageFor({ code: 'No' })).toBe('Chỉ gồm chữ thường')
  })

  test('are written for people, the same on any machine', () => {
    const [at, version, share] = kinds
    expect(formatFieldValue(at, '2026-12-31T17:05:00.000Z')).toBe(
      '00:05, 01/01/2027 (giờ Việt Nam)'
    )
    expect(formatFieldValue(version, '1.2.0')).toBe('1.2.0')
    expect(formatFieldValue(share, 5)).toBe('5%')
    expect(formatFieldValue(at, null)).toBe('Để trống')
  })
})

describe('the date and time box', () => {
  const zone = process.env.TZ
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  })

  test('shows and reads the time of the machine it is on', () => {
    process.env.TZ = 'Asia/Ho_Chi_Minh'
    expect(fromLocalInput('2027-01-01T07:00')).toBe('2027-01-01T00:00:00.000Z')
    expect(toLocalInput('2027-01-01T00:00:00.000Z')).toBe('2027-01-01T07:00')
    process.env.TZ = 'America/New_York'
    expect(fromLocalInput('2027-07-01T08:30')).toBe('2027-07-01T12:30:00.000Z')
    expect(toLocalInput('2027-01-01T12:30:00Z')).toBe('2027-01-01T07:30')
  })

  test('keeps a year that is still being typed', () => {
    process.env.TZ = 'Asia/Ho_Chi_Minh'
    for (const text of ['0002-12-25T10:00', '0202-12-25T10:00']) {
      expect(toLocalInput(fromLocalInput(text))).toBe(text)
    }
  })

  test('is empty for anything that is not a moment', () => {
    for (const text of ['', '2027-01-01', '2027-13-01T00:00', 'x']) {
      expect(fromLocalInput(text)).toBeNull()
    }
    for (const value of ['', null, undefined, 5, 'x', '2027-01-01T07:00']) {
      expect(toLocalInput(value)).toBe('')
    }
  })
})

describe('rules over several fields', () => {
  const limits: FieldDef[] = [
    { type: 'integer', key: 'low', label: 'Từ' },
    { type: 'integer', key: 'high', label: 'Đến' },
  ]
  const rules: FieldRules = ({ low, high }, issue) => {
    if (typeof low === 'number' && typeof high === 'number' && low > high) {
      issue({ key: 'high', message: 'Đến phải lớn hơn Từ' })
    }
  }
  const paths = (value: unknown) =>
    layeredSchema(limits, rules)
      .safeParse(value)
      .error?.issues.map(({ path }) => path.join('.')) ?? []

  test('a fault everyone has is shown once, on the common value', () => {
    expect(paths({ base: { low: 5, high: 1 }, overrides: {} })).toEqual([
      'base.high',
    ])
  })

  test('a fault a platform makes for itself is shown on that platform', () => {
    expect(
      paths({
        base: { low: 1, high: 5 },
        overrides: { ios: { low: 9 }, web: { high: 0 }, macos: { high: 6 } },
      })
    ).toEqual(['overrides.ios.high', 'overrides.web.high'])
  })

  test('a platform that puts the common fault right has none', () => {
    const value = {
      base: { low: 5, high: 1 },
      overrides: { ios: { high: 9 }, android: { high: 2 } },
    }
    expect(
      layeredIssues(rules, value).map(({ layer, key }) => `${layer}.${key}`)
    ).toEqual(['android.high', 'base.high'])
  })

  test('empty boxes and refused ones do not trip a rule', () => {
    expect(
      paths({ base: { low: 5, high: null }, overrides: { ios: { low: null } } })
    ).toEqual([])
    expect(
      paths({ base: { low: 'x', high: 1 }, overrides: { ios: { high: null } } })
    ).toEqual(['base.low'])
  })
})
