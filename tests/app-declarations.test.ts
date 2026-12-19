import { describe, expect, test } from 'bun:test'
import { z } from 'zod'
import {
  absentBoxes,
  boxTextsSchema,
  buildConfig,
  configSchema,
  diffConfig,
  matchConfig,
  openBoxes,
  readBoxes,
  toBoxTexts,
} from '~/lib/app-config'
import {
  NO_VALUE,
  changesSchema,
  keySchema,
  keyText,
  loggedValues,
  newRowSchema,
  readFilter,
  rowFormShape,
  toRowForm,
} from '~/lib/app-tables'
import type { AppTable } from '~/lib/app-tables'
import { appUserChangesSchema, appUserFormSchema } from '~/lib/app-users'
import { addDays, appleSetup, formatDay } from '~/lib/apple'
import { connectorUpdateSchema, newConnectorSchema } from '~/lib/connectors'
import type { ContentObject } from '~/lib/content-fields'
import { cleanRows, mergeRows, parseRows } from '~/lib/declarations'
import { countPages, readPage } from '~/lib/paging'
import { readTables, tablesDocument } from '~/modules/app-data/manifest'
import { TABLE_TEMPLATES } from '~/modules/app-data/templates'
import { readConfigs, schemasDocument } from '~/modules/custom-config/manifest'
import { CONFIG_TEMPLATES } from '~/modules/custom-config/templates'

const USER = '00000001-0000-4000-8000-000000000001'
const withIds = (rows: ContentObject[]) =>
  rows.map((row, index) => ({ id: `row-${index}`, ...row }))
const dolShareTables = readTables({
  tables: withIds(TABLE_TEMPLATES[0].tables),
})
const tableNamed = (name: string) =>
  dolShareTables.find((table) => table.name === name) as AppTable

/** Where a declaration is refused */
function refusals(rows: ContentObject[]): string[] {
  const value = tablesDocument.read({ tables: withIds(rows) })
  const parsed = tablesDocument.schema.safeParse(value)
  return parsed.success
    ? []
    : parsed.error.issues.map(({ path }) => path.join('.'))
}

const COLUMN = { name: 'id', label: 'ID', kind: 'uuid', flags: ['key'] }
const TABLE = { name: 'things', label: 'Things', columns: [COLUMN] }

describe('templates', () => {
  test('can be published as they are', () => {
    for (const { tables } of TABLE_TEMPLATES)
      expect(refusals(tables)).toEqual([])
    for (const { configs } of CONFIG_TEMPLATES) {
      const value = schemasDocument.read({ configs: withIds(configs) })
      expect(schemasDocument.schema.safeParse(value).error).toBeUndefined()
    }
  })

  test('lose nothing on the way through the document', () => {
    for (const { tables } of TABLE_TEMPLATES) {
      const read = readTables({ tables: withIds(tables) })
      expect(read.map(({ name }) => name)).toEqual(
        tables.map(({ name }) => String(name))
      )
      for (const [index, { columns }] of read.entries()) {
        const declared = tables[index].columns as ContentObject[]
        expect(columns.map(({ name }) => name)).toEqual(
          declared.map(({ name }) => String(name))
        )
      }
    }
  })
})

describe('declaring tables', () => {
  test('a plain one is fine', () => {
    expect(refusals([TABLE])).toEqual([])
  })

  const wrong: [string, ContentObject[], string][] = [
    [
      "the panel's own tables",
      [{ ...TABLE, name: 'cp_operators' }],
      'tables.0.name',
    ],
    ['a name that is not one', [{ ...TABLE, name: 'a b' }], 'tables.0.name'],
    ['the same table twice', [TABLE, TABLE], 'tables.1.name'],
    [
      'the same column twice',
      [{ ...TABLE, columns: [COLUMN, COLUMN] }],
      'tables.0.columns.1.name',
    ],
    [
      'edits with no key',
      [
        {
          ...TABLE,
          operations: ['update'],
          columns: [{ ...COLUMN, flags: [] }],
        },
      ],
      'tables.0.columns',
    ],
    [
      'an order by nothing',
      [{ ...TABLE, orderBy: 'created_at' }],
      'tables.0.orderBy',
    ],
    [
      'a choice with no choices',
      [{ ...TABLE, columns: [{ ...COLUMN, kind: 'select' }] }],
      'tables.0.columns.0.options',
    ],
    [
      'a column beside users with many rows each',
      [
        {
          ...TABLE,
          columns: [
            COLUMN,
            { name: 'plan', label: 'P', kind: 'text', flags: ['users-list'] },
          ],
        },
      ],
      'tables.0.columns.1.flags',
    ],
    [
      'a text the panel would have to make up',
      [{ ...TABLE, columns: [{ ...COLUMN, kind: 'text', fill: 'panel' }] }],
      'tables.0.columns.0.fill',
    ],
  ]
  for (const [name, rows, path] of wrong) {
    test(`refuses ${name}`, () => {
      expect(refusals(rows)).toContain(path)
    })
  }

  test('what slipped through an older rule is still not opened', () => {
    const value = { tables: withIds([{ ...TABLE, name: 'cp_operators' }]) }
    expect(readTables(value)).toEqual([])
  })

  test('only an owner changes what is for owners', () => {
    const read = (rows: ContentObject[]) =>
      tablesDocument.read({ tables: withIds(rows) })
    const open = read([TABLE])
    const closed = read([{ ...TABLE, ownerOnly: true }])
    const closedAndNew = read([
      { ...TABLE, ownerOnly: true },
      { ...TABLE, name: 'other' },
    ])
    const ask = (
      isOwner: boolean,
      before: ContentObject,
      after: ContentObject
    ) => tablesDocument.refuse?.({ isOwner }, before, after) ?? null
    expect(ask(false, closed, open)).not.toBeNull()
    expect(ask(false, open, closed)).not.toBeNull()
    expect(ask(false, closed, read([]))).not.toBeNull()
    expect(ask(false, closed, closedAndNew)).toBeNull()
    expect(ask(true, closed, open)).toBeNull()
  })
})

describe('rows of a declared table', () => {
  const accounts = tableNamed('billing_accounts')
  const peers = tableNamed('billing_peers')

  test('a key needs every column of it', () => {
    expect(keySchema(peers).safeParse({ user_id: USER }).success).toBe(false)
    const key = { user_id: USER, device_id: USER, peer_id: USER }
    expect(keySchema(peers).safeParse(key).success).toBe(true)
    expect(keyText(peers, key)).toBe(`${USER} · ${USER} · ${USER}`)
  })

  test('changes hold declared columns only, and never the key', () => {
    const check = (value: object) => changesSchema(accounts).safeParse(value)
    expect(check({ last_tier: 'pro' }).success).toBe(true)
    expect(check({ last_tier: null }).success).toBe(true)
    expect(check({ last_tier: 'gold' }).success).toBe(false)
    expect(check({ user_id: USER }).success).toBe(false)
    expect(check({ is_admin: true }).success).toBe(false)
    expect(check({}).success).toBe(false)
  })

  test('a new row may leave out what is filled in for it', () => {
    const check = (value: object) => newRowSchema(accounts).safeParse(value)
    expect(check({ user_id: USER }).success).toBe(true)
    expect(check({}).success).toBe(false)
  })

  test('a filter a column could not hold is not sent', () => {
    const column = (name: string) =>
      accounts.columns.find(
        (item) => item.name === name
      ) as (typeof accounts.columns)[number]
    expect(readFilter(column('user_id'), 'abc')).toBeNull()
    expect(readFilter(column('user_id'), USER.toUpperCase())).toBe(USER)
    expect(readFilter(column('last_tier'), 'gold')).toBeNull()
  })

  test('the log keeps no texts and no JSON', () => {
    const logged = loggedValues(peers, {
      user_id: USER,
      peer_name: 'Máy của An',
      previous_name: null,
      last_seen_at: '2026-12-19T00:00:00+00:00',
    })
    expect(logged).toEqual({
      user_id: USER,
      peer_name: 'Không ghi nội dung',
      previous_name: null,
      last_seen_at: '2026-12-19T00:00:00+00:00',
    })
  })
})

describe('the boxes of a row', () => {
  const table = readTables({
    tables: withIds([
      {
        ...TABLE,
        operations: ['insert', 'update'],
        columns: [
          COLUMN,
          { name: 'title', label: 'T', kind: 'text', maxLength: '5' },
          { name: 'nick', label: 'N', kind: 'text', flags: ['nullable'] },
          { name: 'size', label: 'S', kind: 'integer', fill: 'database' },
          { name: 'rate', label: 'R', kind: 'number', flags: ['nullable'] },
          { name: 'on', label: 'O', kind: 'boolean', flags: ['nullable'] },
          { name: 'at', label: 'A', kind: 'timestamp', flags: ['nullable'] },
          { name: 'data', label: 'D', kind: 'json', flags: ['nullable'] },
        ],
      },
    ]),
  })[0]
  const columns = table.columns.slice(1)
  const row = {
    title: 'cũ',
    nick: null,
    // More digits than a number in JavaScript holds
    size: '9007199254740993',
    rate: '9.50',
    on: true,
    at: '2026-12-19T03:04:05.678901+00:00',
    data: { a: 1 },
  }
  const read = (texts: object, opened: Record<string, string> | null) =>
    z.object(rowFormShape(columns, opened)).safeParse({
      ...toRowForm(columns, opened ? row : null),
      ...texts,
    })

  test('untouched ones say nothing, so nothing is rounded on the way', () => {
    const opened = toRowForm(columns, row)
    expect(Object.values(read({}, opened).data ?? {}).filter(Boolean)).toEqual(
      []
    )
    expect(read({ rate: '9,75' }, opened).data).toMatchObject({ rate: '9.75' })
    expect(read({ on: NO_VALUE, nick: 'x' }, opened).data).toMatchObject({
      on: null,
      nick: 'x',
    })
  })

  test('a time is read where the person is, and sent as an instant', () => {
    const opened = toRowForm(columns, row)
    const text = '2026-12-20T10:00'
    expect(read({ at: text }, opened).data).toMatchObject({
      at: new Date(text).toISOString(),
    })
  })

  test('each wrong one says so under its own name', () => {
    const opened = toRowForm(columns, row)
    const { error } = read(
      { title: 'dài quá', size: '1.5', rate: 'abc', at: 'x', data: '{' },
      opened
    )
    expect(error?.issues.map(({ path }) => path.join('.')).sort()).toEqual([
      'at',
      'data',
      'rate',
      'size',
      'title',
    ])
  })

  test('a new row leaves what the database fills in to it', () => {
    const { data } = read({ title: 'mới' }, null)
    expect(data).toMatchObject({ title: 'mới', nick: null, data: null })
    expect(data?.size).toBeUndefined()
  })
})

describe('a configuration of an app', () => {
  const [config] = readConfigs({
    configs: withIds(CONFIG_TEMPLATES[0].configs),
  })
  const live = config.initial
  const opened = readBoxes(config, live)
  const texts = opened.map((set) => toBoxTexts(config, set))
  const typed = (changes: object, plan = 0) =>
    boxTextsSchema(config, opened).safeParse(
      texts.map((set, index) => (index === plan ? { ...set, ...changes } : set))
    )

  test('is shown in the unit people type', () => {
    expect(texts[0]).toEqual({
      speedPercent: '35',
      maxBytesPerSecond: '5',
      maxActiveDevices: '3',
      activeWindowMs: '24',
      allowRelay: 'false',
    })
    expect(texts[2].maxBytesPerSecond).toBe('')
  })

  test('comes back exactly as it was when nothing changed', () => {
    expect(typed({}).data).toEqual(live)
    expect(buildConfig(config, opened)).toEqual(live)
    expect(matchConfig(config, live)).toBe('same')
  })

  test('is what the website endpoint of Dol Share accepts: five keys a plan', () => {
    const { data } = typed({ maxBytesPerSecond: '1,5', maxActiveDevices: '' })
    expect(data).toMatchObject({
      tiers: {
        free: {
          speedPercent: 35,
          maxBytesPerSecond: 1.5 * 1024 * 1024,
          maxActiveDevices: null,
          activeWindowMs: 86_400_000,
          allowRelay: false,
        },
      },
    })
    expect(configSchema(config).safeParse(data).success).toBe(true)
    expect(diffConfig(config, live, data)).toEqual([
      {
        layer: 'base',
        label: 'Free › Tốc độ tối đa ở app cũ',
        before: '5 MB/s',
        after: '1,5 MB/s',
      },
      {
        layer: 'base',
        label: 'Free › Ghép cặp tối đa',
        before: '3 thiết bị',
        after: 'Không giới hạn',
      },
    ])
  })

  test('keeps a stored number that does not divide evenly', () => {
    const value = structuredClone(live) as {
      tiers: { free: { maxBytesPerSecond: number } }
    }
    value.tiers.free.maxBytesPerSecond = 1_234_567
    const stored = readBoxes(config, value)
    const shown = stored.map((set) => toBoxTexts(config, set))
    expect(boxTextsSchema(config, stored).parse(shown)).toEqual(value)
  })

  test('refuses what is out of range or left empty', () => {
    expect(typed({ maxActiveDevices: '0' }).success).toBe(false)
    expect(typed({ maxActiveDevices: '2.5' }).success).toBe(false)
    expect(typed({ activeWindowMs: '' }).success).toBe(false)
    // The range readPercent of the app takes
    for (const wrong of ['0', '101', '35,5', '']) {
      expect(typed({ speedPercent: wrong }).success).toBe(false)
    }
    expect(typed({ speedPercent: '1' }).success).toBe(true)
    expect(typed({ speedPercent: '100' }).success).toBe(true)
    const issues = typed({ activeWindowMs: '721' }).error?.issues
    expect(issues?.[0]).toMatchObject({
      path: [0, 'activeWindowMs'],
      message: 'Hãy nhập từ 1 đến 720 giờ',
    })
  })

  test('tells what a declaration is missing from what it cannot read', () => {
    const more = structuredClone(live) as { tiers: { free: object } }
    Object.assign(more.tiers.free, { maxFileSize: 35 })
    expect(matchConfig(config, more)).toBe('extra')
    expect(configSchema(config).safeParse(more).success).toBe(false)
    for (const wrong of [null, 'x', [], { tiers: null }, { tiers: [] }]) {
      expect(matchConfig(config, wrong)).toBe('broken')
      expect(absentBoxes(config, wrong)).toEqual([])
    }
  })

  describe('with a box declared after the version went out', () => {
    type Plans = { tiers: Record<string, Record<string, unknown>> }
    /** The same, the way it was stored before speedPercent */
    const older = structuredClone(live) as Plans
    for (const plan of Object.values(older.tiers)) delete plan.speedPercent
    older.tiers.free.maxActiveDevices = 7
    const filled = openBoxes(config, older)
    const shown = filled.map((set) => toBoxTexts(config, set))

    test('opens with what the app uses without it, and the rest as stored', () => {
      expect(matchConfig(config, older)).toBe('partial')
      expect(absentBoxes(config, older).map(({ key }) => key)).toEqual([
        'speedPercent',
      ])
      expect(shown.map(({ speedPercent }) => speedPercent)).toEqual([
        '35',
        '65',
        '100',
      ])
      expect(shown[0].maxActiveDevices).toBe('7')
    })

    test('can be published as it opened', () => {
      const value = boxTextsSchema(config, filled).parse(shown)
      const expected = structuredClone(live) as Plans
      expected.tiers.free.maxActiveDevices = 7
      expect(value).toEqual(expected)
      expect(configSchema(config).safeParse(value).success).toBe(true)
      expect(diffConfig(config, older, value)).toEqual(
        [
          ['Free', '35 %'],
          ['Pro', '65 %'],
          ['Premium', '100 %'],
        ].map(([plan, after]) => ({
          layer: 'base',
          label: `${plan} › Tốc độ`,
          before: 'Chưa có',
          after,
        }))
      )
    })

    test('as the first version, is not told as taking the box away', () => {
      expect(
        diffConfig(config, undefined, older).map(({ label }) => label)
      ).toEqual(['Free › Ghép cặp tối đa'])
      expect(diffConfig(config, live, older)[0]).toMatchObject({
        label: 'Free › Tốc độ',
        before: '35 %',
        after: 'Chưa có',
      })
    })

    test('a whole plan that is not there is filled the same way', () => {
      const { free } = older.tiers
      expect(matchConfig(config, { tiers: { free } })).toBe('partial')
      expect(openBoxes(config, { tiers: { free } })[2]).toEqual(opened[2])
    })

    test('what is wrong rather than missing is left for a person to fill in', () => {
      const wrong = structuredClone(older)
      wrong.tiers.free.speedPercent = null
      expect(matchConfig(config, wrong)).toBe('broken')
      expect(openBoxes(config, wrong)[0]).not.toHaveProperty('speedPercent')
      expect(diffConfig(config, wrong, live)[0].before).toBe('Không đọc được')
    })

    test('nothing is made up when the values of the app are not declared', () => {
      const blank = { ...config, initial: undefined }
      expect(matchConfig(blank, older)).toBe('broken')
      expect(openBoxes(blank, older)).toEqual(readBoxes(config, older))
    })
  })

  test('a declaration with no path and no variants is one flat object', () => {
    const [flat] = readConfigs({
      configs: withIds([
        {
          ...CONFIG_TEMPLATES[0].configs[0],
          path: '',
          variants: [],
          initial: '',
          boxes: [{ key: 'motd', label: 'Lời chào', kind: 'text' }],
        },
      ]),
    })
    expect(buildConfig(flat, [{ motd: 'Chào' }])).toEqual({ motd: 'Chào' })
    expect(configSchema(flat).safeParse({ motd: 'Chào' }).success).toBe(true)
  })

  test('starting values that do not fit the boxes are refused', () => {
    const value = schemasDocument.read({
      configs: withIds([
        { ...CONFIG_TEMPLATES[0].configs[0], initial: '{"tiers":{}}' },
      ]),
    })
    const parsed = schemasDocument.schema.safeParse(value)
    expect(parsed.error?.issues[0].path.join('.')).toBe('configs.0.initial')
  })
})

describe('moving declarations around', () => {
  test('reads a copy, the bare list, and nothing else', () => {
    const rows = [{ name: 'a' }]
    expect(parseRows(JSON.stringify({ tables: rows }), 'tables')).toEqual(rows)
    expect(parseRows(JSON.stringify(rows), 'tables')).toEqual(rows)
    for (const text of ['', '{', '[]', '{"tables":1}', '[1,2]', 'null']) {
      expect(parseRows(text, 'tables')).toBeNull()
    }
  })

  test('adds what is new and never touches what is there', () => {
    let next = 0
    const merged = mergeRows(
      [{ id: 'x', name: 'a', label: 'của tôi' }],
      [{ id: 'other', name: 'a' }, { id: 'x', name: 'b' }, { name: 'b' }],
      'name',
      () => `new-${(next += 1)}`
    )
    expect(merged).toEqual([
      { id: 'x', name: 'a', label: 'của tôi' },
      { id: 'new-1', name: 'b' },
    ])
    expect(cleanRows(merged)[0]).toEqual({ name: 'a', label: 'của tôi' })
  })
})

describe('accounts', () => {
  test('a change has to change something', () => {
    const currentPassword = 'x'
    const check = (value: object) =>
      appUserChangesSchema.safeParse({ currentPassword, ...value }).success
    expect(check({})).toBe(false)
    expect(check({ name: '' })).toBe(true)
    expect(check({ confirmEmail: false })).toBe(false)
    expect(check({ password: '1234567' })).toBe(false)
    // 72 bytes is where bcrypt stops reading, and these letters take more than one
    expect(check({ password: 'ệ'.repeat(30) })).toBe(false)
  })

  test('an empty password in the form keeps the old one', () => {
    const form = appUserFormSchema({ email: null })
    const base = { currentPassword: 'x', name: '', confirmEmail: false }
    expect(form.safeParse({ ...base, email: '', password: '' }).success).toBe(
      true
    )
    expect(form.safeParse({ ...base, email: 'a', password: '' }).success).toBe(
      false
    )
    expect(
      appUserFormSchema({ email: 'a@b.co' }).safeParse({
        ...base,
        email: '',
        password: '',
      }).success
    ).toBe(false)
  })
})

describe('Sign in with Apple', () => {
  const connection = {
    type: 'apple-sign-in',
    name: 'Apple',
    environmentId: null,
    config: { servicesId: 'com.example.app.signin', issuedOn: '2026-12-19' },
    expiresAt: '2027-06-17T16:59:59.000Z',
  }

  test('is worked out from the project', () => {
    const platforms = [
      { platform: 'macos' as const, identifier: 'com.example.mac' },
      { platform: 'ios' as const, identifier: 'com.example.app' },
    ]
    expect(
      appleSetup({
        platforms,
        servicesId: null,
        supabaseUrl: 'https://abcd.supabase.co',
      })
    ).toEqual({
      bundleId: 'com.example.app',
      servicesId: 'com.example.app.signin',
      domain: 'abcd.supabase.co',
      returnUrl: 'https://abcd.supabase.co/auth/v1/callback',
      providersUrl:
        'https://supabase.com/dashboard/project/abcd/auth/providers',
    })
    expect(
      appleSetup({ platforms: [], servicesId: null, supabaseUrl: null })
    ).toMatchObject({ bundleId: null, servicesId: null, returnUrl: null })
  })

  test('takes dates and ids, and never the secret', () => {
    const check = (value: object) =>
      newConnectorSchema.safeParse({ ...connection, ...value })
    expect(check({}).success).toBe(true)
    const paths = (value: object) =>
      check(value).error?.issues.map(({ path }) => path.join('.'))
    expect(paths({ secret: 'eyJhbGciOi' })).toEqual(['secret'])
    expect(paths({ expiresAt: '2027-07-19T16:59:59.000Z' })).toEqual([
      'expiresAt',
    ])
    expect(paths({ expiresAt: '2026-12-18T00:00:00.000Z' })).toEqual([
      'expiresAt',
    ])
    expect(
      paths({ config: { ...connection.config, issuedOn: '2026-02-30' } })
    ).toEqual(['config.issuedOn'])
    expect(paths({ config: { ...connection.config, keyId: 'abc' } })).toEqual([
      'config.keyId',
    ])
    expect(
      connectorUpdateSchema.safeParse({
        ...connection,
        secret: 'x',
        expectedUpdatedAt: '2026-12-19T00:00:00.000Z',
      }).success
    ).toBe(false)
  })

  test('the longest life Apple allows fits, to the end of its last day', () => {
    const last = addDays('2026-12-19', 182)
    expect(formatDay(last)).toBe('19/06/2027')
    for (const zone of ['+14:00', '+07:00', 'Z', '-12:00']) {
      const expiresAt = new Date(`${last}T23:59:59${zone}`).toISOString()
      expect(
        newConnectorSchema.safeParse({ ...connection, expiresAt }).success
      ).toBe(true)
    }
  })
})

test('page numbers', () => {
  expect([
    readPage('3'),
    readPage('0'),
    readPage('x'),
    readPage(undefined),
  ]).toEqual([3, 1, 1, 1])
  expect([countPages(0, 25), countPages(25, 25), countPages(26, 25)]).toEqual([
    1, 1, 2,
  ])
})
