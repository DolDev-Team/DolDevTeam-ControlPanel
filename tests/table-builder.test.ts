import { PGlite } from '@electric-sql/pglite'
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test'
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import { createElement } from 'react'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AUTH_SCHEMA_SQL } from '../scripts/app-fixture'
import { ROLES } from '../scripts/supabase-emulator'
import {
  PASSWORD,
  addPerson,
  addProject,
  call,
  startPanel,
} from './helpers/panel'
import type { Panel, Person } from './helpers/panel'
import * as tablesRoute from '~/app/api/admin/projects/[project]/env/[env]/app-data/tables/route'
import * as setupRoute from '~/app/api/admin/projects/[project]/env/[env]/app-users/setup/route'
import * as documentRoute from '~/app/api/admin/projects/[project]/env/[env]/documents/[module]/[key]/route'
import * as connectorsRoute from '~/app/api/admin/projects/[project]/connectors/route'
import { CreateTable } from '~/components/admin/app-data/create-table'
import { AppUsersSetup } from '~/components/admin/app-users/setup'
import { APP_USERS_SQL } from '~/lib/app-users'
import {
  buildCreateTableSql,
  emptyColumn,
  fillsOf,
  newTableSchema,
  quoteName,
  quoteText,
  toDeclaration,
} from '~/lib/table-builder'
import type { NewTable, NewTableForm } from '~/lib/table-builder'
import { readTables, tablesDocument } from '~/modules/app-data/manifest'
import { declaredTables } from '~/server/app-backend/declared'
import { getServerEnv } from '~/server/env'
import { listEnvironments } from '~/server/repositories/projects'
import type { Project } from '~/server/repositories/projects'

/** New tables, from the form to a real Postgres with the roles Supabase has */

const ANNA = '00000000-0000-4000-8000-000000000001'
const BINH = '00000000-0000-4000-8000-000000000002'

/** What a Supabase project has on top of the roles: open defaults, and auth.uid() */
const SUPABASE_SQL = `
grant usage on schema auth to anon, authenticated, service_role;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
alter default privileges in schema public
  grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public
  grant all on functions to anon, authenticated, service_role;
`

const column = (
  name: string,
  more: Partial<NewTableForm['columns'][number]> = {}
) => ({ ...emptyColumn(), name, ...more })

const form = (more: Partial<NewTableForm> = {}): NewTableForm => ({
  name: 'notes',
  label: 'Ghi chú',
  description: '',
  access: 'admin',
  columns: [column('body'), column('owner', { kind: 'user', label: 'Của ai' })],
  ...more,
})

const parse = (more: Partial<NewTableForm> = {}): NewTable =>
  newTableSchema.parse(form(more))
const isValid = (more: Partial<NewTableForm>) =>
  newTableSchema.safeParse(form(more)).success
const withColumn = (more: Partial<NewTableForm['columns'][number]>) =>
  isValid({ columns: [column('value', more)] })

let app: PGlite

beforeAll(async () => {
  app = new PGlite()
  await app.exec(ROLES)
})
afterAll(() => app.close())
beforeEach(async () => {
  await app.exec(`reset role; drop schema if exists auth cascade;
    drop schema public cascade; create schema public;
    grant usage on schema public to anon, authenticated, service_role;`)
  await app.exec(AUTH_SCHEMA_SQL)
  await app.exec(SUPABASE_SQL)
  await app.exec(`insert into auth.users (id, email) values
    ('${ANNA}', 'anna@example.com'), ('${BINH}', 'binh@example.com')`)
})

/** Runs SQL as one of Supabase's roles, signed in as someone or not */
async function as<Row>(
  role: 'anon' | 'authenticated' | 'service_role',
  sql: string,
  user = ''
): Promise<Row[]> {
  await app.query("select set_config('request.jwt.claim.sub', $1, false)", [
    user,
  ])
  await app.exec(`set role ${role}`)
  try {
    return (await app.query<Row>(sql)).rows
  } finally {
    await app.exec('reset role')
  }
}

const create = (more: Partial<NewTableForm> = {}) =>
  app.exec(buildCreateTableSql(parse(more)))

const addNotes = () =>
  as(
    'service_role',
    `insert into public.notes (body, owner) values
      ('of Anna', '${ANNA}'), ('of Binh', '${BINH}')`
  )

const WRITES = [
  `insert into public.notes (body, owner) values ('x', '${ANNA}')`,
  "update public.notes set body = 'x'",
  'delete from public.notes',
  'truncate public.notes',
]

describe('names', () => {
  test('every word this Postgres reserves is refused', async () => {
    const { rows } = await app.query<{ word: string }>(
      "select word from pg_get_keywords() where catcode in ('R', 'T')"
    )
    expect(rows.length).toBeGreaterThan(90)
    const accepted = rows.filter(({ word }) => isValid({ name: word }))
    expect(accepted).toEqual([])
  })

  test('only plain ones pass, and none of the panel or of Postgres', () => {
    const wrong = [
      '',
      'Notes',
      '1st',
      'ghi chú',
      'a-b',
      'a"b',
      'a;drop',
      'public.notes',
      'cp_operators',
      'pg_class',
      'a'.repeat(64),
    ]
    for (const name of wrong) {
      expect(isValid({ name }), name).toBe(false)
      expect(isValid({ columns: [column(name)] }), name).toBe(false)
    }
    expect(isValid({ name: 'a'.repeat(63) })).toBe(true)
    for (const name of ['id', 'created_at', 'updated_at', 'xmin', 'ctid']) {
      expect(isValid({ columns: [column(name)] }), name).toBe(false)
    }
  })

  test('a table has 1 to 60 columns, each once, and one owner at most', () => {
    const many = (count: number) =>
      Array.from({ length: count }, (_, index) => column(`c${index}`))
    expect(isValid({ columns: [] })).toBe(false)
    expect(isValid({ columns: many(60) })).toBe(true)
    expect(isValid({ columns: many(61) })).toBe(false)
    expect(isValid({ columns: [column('a'), column('a')] })).toBe(false)
    const users = ['a', 'b'].map((name) => column(name, { kind: 'user' }))
    expect(isValid({ columns: users })).toBe(false)
    expect(isValid({ access: 'own', columns: [column('a')] })).toBe(false)
  })
})

describe('defaults', () => {
  test('must be of the kind of their column', () => {
    const fill = 'value'
    const cases: [NewTableForm['columns'][number]['kind'], string, boolean][] =
      [
        ['integer', '2147483647', true],
        ['integer', '2147483648', false],
        ['integer', '1.5', false],
        ['integer', "1'; drop table x; --", false],
        ['bigint', '-9223372036854775808', true],
        ['bigint', '9223372036854775808', false],
        ['number', '1.50', true],
        ['number', 'NaN', false],
        ['boolean', 'true', true],
        ['boolean', 'yes', false],
        ['date', '2026-02-28', true],
        ['date', '2026-02-30', false],
        ['timestamp', '2026-12-31T08:00:00Z', true],
        ['timestamp', '2026-02-30T08:00:00Z', false],
        ['timestamp', 'now()', false],
        ['json', '{"a":[1]}', true],
        ['json', '{a:1}', false],
        ['json', '"\\u0000"', false],
        ['uuid', ANNA, true],
        ['uuid', 'gen_random_uuid()', false],
        ['user', ANNA, false],
      ]
    for (const [kind, value, expected] of cases) {
      expect(withColumn({ kind, fill, value }), `${kind} ${value}`).toBe(
        expected
      )
    }
    expect(withColumn({ kind: 'text', fill: 'now' })).toBe(false)
    expect(withColumn({ kind: 'uuid', fill: 'random' })).toBe(true)
    expect(withColumn({ kind: 'integer', fill: 'random' })).toBe(false)
  })

  test('every kind with every fill makes a table that takes an empty row', async () => {
    const VALUES: Record<string, string> = {
      text: 'chữ',
      integer: '7',
      bigint: '9007199254740993',
      number: '0.10',
      boolean: 'true',
      date: '2026-12-31',
      timestamp: '2026-12-31T08:00:00+07:00',
      json: '{"a": "b\'c"}',
      uuid: ANNA,
    }
    const kinds = [
      ...Object.keys(VALUES),
      'user',
    ] as NewTable['columns'][0]['kind'][]
    const columns = kinds.flatMap((kind) =>
      fillsOf(kind).map((fill) =>
        column(`${kind}_${fill}`, {
          kind,
          fill,
          nullable: fill === 'none',
          value: fill === 'value' ? VALUES[kind] : '',
        })
      )
    )
    await create({ name: 'kinds', columns })
    const [row] = await as<Record<string, unknown>>(
      'service_role',
      'insert into public.kinds default values returning *, bigint_value::text as big, number_value::text as num'
    )
    expect(row).toMatchObject({
      text_value: 'chữ',
      integer_value: 7,
      big: '9007199254740993',
      num: '0.10',
      boolean_value: true,
      json_value: { a: "b'c" },
      uuid_value: ANNA,
      user_none: null,
    })
    expect(row.uuid_random).toMatch(/^[0-9a-f-]{36}$/)
    expect(row.timestamp_now).toBeInstanceOf(Date)
    expect(row.id).toMatch(/^[0-9a-f-]{36}$/)
  })
})

describe('who can read and write', () => {
  test('without the revoke Supabase would open a new table to everyone', async () => {
    await app.exec(
      'create table public.open (id int); insert into public.open values (1)'
    )
    expect(await as('anon', 'select * from public.open')).toHaveLength(1)
  })

  test('Chỉ trang quản trị: nobody but the Secret key', async () => {
    await create({ access: 'admin' })
    await addNotes()
    for (const role of ['anon', 'authenticated'] as const) {
      for (const sql of ['select * from public.notes', ...WRITES]) {
        await expect(as(role, sql, ANNA)).rejects.toThrow('permission denied')
      }
    }
    expect(await as('service_role', 'select * from public.notes')).toHaveLength(
      2
    )
  })

  test('Ai cũng đọc được: everyone reads every row, and writes none', async () => {
    await create({ access: 'read' })
    await addNotes()
    expect(await as('anon', 'select * from public.notes')).toHaveLength(2)
    expect(
      await as('authenticated', 'select * from public.notes', ANNA)
    ).toHaveLength(2)
    for (const role of ['anon', 'authenticated'] as const) {
      for (const sql of WRITES) {
        await expect(as(role, sql, ANNA)).rejects.toThrow('permission denied')
      }
    }
  })

  test('Người dùng chỉ thấy dòng của mình: only theirs, and writes none', async () => {
    await create({ access: 'own' })
    await addNotes()
    const seen = (user: string) =>
      as<{ body: string }>(
        'authenticated',
        'select body from public.notes',
        user
      )
    expect(await seen(ANNA)).toEqual([{ body: 'of Anna' }])
    expect(await seen(BINH)).toEqual([{ body: 'of Binh' }])
    expect(await seen('')).toEqual([])
    await expect(as('anon', 'select * from public.notes')).rejects.toThrow(
      'permission denied'
    )
    for (const sql of WRITES) {
      await expect(as('authenticated', sql, ANNA)).rejects.toThrow(
        'permission denied'
      )
    }
  })

  test('Người dùng xem và sửa dòng của mình: theirs, and nobody else’s', async () => {
    await create({ access: 'own_write' })
    await addNotes()
    const asAnna = (sql: string) =>
      as<{ body: string }>('authenticated', sql, ANNA)
    const add = (owner: string) =>
      asAnna(
        `insert into public.notes (owner, body) values ('${owner}', 'new') returning body`
      )
    expect(await add(ANNA)).toEqual([{ body: 'new' }])
    await expect(add(BINH)).rejects.toThrow('row-level security')
    expect(
      await asAnna(
        "update public.notes set body = 'changed' where body = 'new' returning body"
      )
    ).toEqual([{ body: 'changed' }])
    // Another person's rows are not there for them, and cannot be handed over either
    expect(
      await asAnna(
        `update public.notes set body = 'taken' where owner = '${BINH}' returning body`
      )
    ).toEqual([])
    await expect(
      asAnna(`update public.notes set owner = '${BINH}'`)
    ).rejects.toThrow('row-level security')
    await expect(
      asAnna('update public.notes set created_at = now()')
    ).rejects.toThrow('permission denied')
    expect(
      await asAnna('delete from public.notes returning body')
    ).toHaveLength(2)
    expect(await as('service_role', 'select body from public.notes')).toEqual([
      { body: 'of Binh' },
    ])
    for (const sql of ['select * from public.notes', ...WRITES]) {
      await expect(as('anon', sql)).rejects.toThrow('permission denied')
    }
  })

  test('the owner column is indexed once, and its rows go with the account', async () => {
    const indexes = async () =>
      (
        await app.query<{ def: string }>(
          "select indexdef as def from pg_indexes where tablename = 'notes'"
        )
      ).rows.filter(({ def }) => def.includes('(owner)')).length
    await create()
    expect(await indexes()).toBe(1)
    await addNotes()
    await app.exec(`delete from auth.users where id = '${ANNA}'`)
    expect(await as('service_role', 'select * from public.notes')).toHaveLength(
      1
    )
    await app.exec(
      'drop table public.notes; drop function public.notes_set_updated_at'
    )
    await create({ columns: [column('owner', { kind: 'user', unique: true })] })
    expect(await indexes()).toBe(1)
  })

  test('updated_at moves by itself, with a search_path nobody can change', async () => {
    await create({ name: 'n'.repeat(63) })
    const name = `public.${'n'.repeat(63)}`
    await as(
      'service_role',
      `insert into ${name} (body, owner, updated_at) values ('a', '${ANNA}', '2020-01-01')`
    )
    const [row] = await as<{ updated_at: Date }>(
      'service_role',
      `update ${name} set body = 'b' returning updated_at`
    )
    expect(row.updated_at.getFullYear()).toBeGreaterThan(2020)
    const { rows } = await app.query<{ config: string[]; open: boolean }>(
      `select proconfig as config, has_function_privilege('anon', oid, 'execute') as open
       from pg_proc where proname like 'nnn%'`
    )
    expect(rows).toEqual([{ config: ['search_path=""'], open: false }])
  })
})

describe('injection', () => {
  const ATTACKS = [
    "'); drop table auth.users; --",
    "\\'; drop table auth.users; --",
    "'::text); create role evil superuser; --",
    '$$; drop table auth.users; $$',
    '"; drop table auth.users; --',
    "E'\\x27; drop table auth.users; --",
    'a\nb -- c /* d',
  ]

  test.each(['on', 'off'])(
    'a default stays text with standard_conforming_strings %s',
    async (setting) => {
      await create({
        columns: ATTACKS.map((value, index) =>
          column(`c${index}`, { fill: 'value', value })
        ),
      })
      await app.exec(
        'drop table public.notes; drop function public.notes_set_updated_at'
      )
      await app.exec(`set standard_conforming_strings = ${setting}`)
      try {
        await create({
          columns: ATTACKS.map((value, index) =>
            column(`c${index}`, { fill: 'value', value })
          ),
        })
      } finally {
        await app.exec('set standard_conforming_strings = on')
      }
      const [row] = await as<Record<string, string>>(
        'service_role',
        'insert into public.notes default values returning *'
      )
      expect(ATTACKS.map((_, index) => row[`c${index}`])).toEqual(ATTACKS)
      const { rows } = await app.query('select * from auth.users')
      expect(rows).toHaveLength(2)
    }
  )

  test('labels never reach the SQL, and quoting holds by itself', async () => {
    const sql = buildCreateTableSql(
      parse({ label: "x'; drop", description: 'y"; drop' })
    )
    expect(sql).not.toContain('drop')
    for (const text of ATTACKS) {
      const { rows } = await app.query<Record<string, string>>(
        `select ${quoteText(text)} as ${quoteName(text.slice(0, 20))}`
      )
      expect(rows).toEqual([{ [text.slice(0, 20)]: text }])
    }
  })

  test('it only creates: a name that is taken changes nothing', async () => {
    await app.exec(
      'create table public.notes (id int); insert into public.notes values (1)'
    )
    await expect(create({ access: 'read' })).rejects.toThrow('already exists')
    // Still open as it was, and still with its row
    expect(await as('anon', 'select * from public.notes')).toEqual([{ id: 1 }])
    expect(buildCreateTableSql(parse())).not.toMatch(
      /\b(?:drop|or replace|if not exists|cascade;)\b/i
    )
  })
})

test('the declaration is one the module accepts, open for every change', () => {
  const value = tablesDocument.read({
    tables: [toDeclaration('t', parse({ access: 'own' }))],
  })
  expect(tablesDocument.schema.safeParse(value).success).toBe(true)
  const [table] = readTables(value)
  expect(table).toMatchObject({
    name: 'notes',
    label: 'Ghi chú',
    canInsert: true,
    canUpdate: true,
    canDelete: true,
  })
  expect(table.columns.find(({ isUser }) => isUser)?.name).toBe('owner')
})

describe('the screens', () => {
  const draw = (screen: ReactElement) =>
    renderToStaticMarkup(
      createElement(
        AppRouterContext.Provider,
        { value: {} as AppRouterInstance },
        screen
      )
    )
  const PROBLEM = 'Chưa có access token Supabase.'

  test('the form offers to create, or says why it can only be copied', () => {
    const page = (problem: string | null) =>
      draw(
        createElement(CreateTable, {
          path: '/x',
          actorEmail: 'owner@example.com',
          problem,
          rowsHref: '/rows/:name',
          declareHref: '/tables',
        })
      )
    expect(page(null)).toMatch(/type="submit"[^>]*>(?:<[^>]*>)*Tạo bảng/)
    // What a dropdown offers is only drawn once it is open, so not here
    expect(page(null)).toContain('Thêm cột')
    expect(page(null)).toContain('Chỉ Secret key mở được')
    expect(page(PROBLEM)).toContain(PROBLEM)
    expect(page(PROBLEM)).not.toMatch(/type="submit"[^>]*>(?:<[^>]*>)*Tạo bảng/)
  })

  test('the setup keeps its SQL to copy, with the button only where it works', () => {
    const page = (problem: string | null) =>
      draw(
        createElement(AppUsersSetup, {
          sql: APP_USERS_SQL,
          path: '/x',
          actorEmail: 'owner@example.com',
          problem,
        })
      )
    for (const problem of [null, PROBLEM]) {
      expect(page(problem)).toContain('admin_revoke_sessions')
      expect(page(problem)).toContain('Sao chép')
    }
    expect(page(null)).toContain('Cài đặt tự động')
    expect(page(PROBLEM)).not.toContain('Cài đặt tự động')
  })
})

describe('the routes', () => {
  const REF = 'abcdefghijklmnopqrst'
  const TOKEN = 'sbp_token_of_a_test'
  const APP_KEY = 'sb_secret_of_the_app_in_a_test'
  const realFetch = globalThis.fetch
  let panel: Panel
  let owner: Person
  let project: Project
  let asked: { url: string; authorization: string | null; query: string }[]

  beforeAll(async () => {
    panel = await startPanel()
  })
  afterAll(async () => {
    await panel.stop()
  })
  beforeEach(async () => {
    asked = []
    await panel.reset()
    owner = await addPerson(panel.db, 'owner', { isOwner: true })
    project = await addProject(panel.db, owner, 'dol-share', [
      'app-users',
      'app-data',
    ])
    getServerEnv().SUPABASE_ACCESS_TOKEN = TOKEN
    // Supabase's Management API, over the Postgres of this test
    globalThis.fetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => {
      const url = String(input instanceof Request ? input.url : input)
      // The app itself, which knows its own Secret key
      if (new URL(url).hostname.endsWith('.supabase.co')) {
        const isKnown =
          url.startsWith(`https://${REF}.`) &&
          new Headers(init?.headers).get('apikey') === APP_KEY
        return isKnown
          ? Response.json({ users: [] })
          : Response.json({}, { status: 401 })
      }
      if (!url.startsWith('https://api.supabase.com/')) {
        return realFetch(input, init)
      }
      const { query } = JSON.parse(String(init?.body)) as { query: string }
      const authorization = new Headers(init?.headers).get('authorization')
      asked.push({ url, authorization, query })
      try {
        await app.exec(query)
        return Response.json([], { status: 201 })
      } catch (error) {
        return Response.json(
          { message: (error as Error).message },
          { status: 400 }
        )
      }
    }) as typeof fetch
  })
  const restore = () => {
    globalThis.fetch = realFetch
    delete getServerEnv().SUPABASE_ACCESS_TOKEN
  }
  afterAll(restore)

  const connect = (url = `https://${REF}.supabase.co`, secret = APP_KEY) =>
    call(connectorsRoute.POST, {
      method: 'POST',
      person: owner,
      params: { project: project.slug },
      body: {
        type: 'supabase',
        name: 'App',
        environmentId: null,
        config: { url },
        secret,
        expiresAt: null,
      },
    })
  const post = (
    route: Parameters<typeof call>[0],
    body: object = {},
    person: Person = owner
  ) =>
    call(route, {
      method: 'POST',
      person,
      params: { project: project.slug, env: 'staging' },
      body: { currentPassword: PASSWORD, ...body },
    })
  const make = (more: Partial<NewTableForm> = {}, person?: Person) =>
    post(tablesRoute.POST, { table: form(more) }, person)
  const place = async () => ({
    projectId: project.id,
    environmentId: (await listEnvironments(panel.db, project.id)).find(
      ({ key }) => key === 'staging'
    )?.id as string,
  })
  const declared = async () =>
    (await declaredTables(panel.db, await place(), owner)).map(
      ({ name }) => name
    )
  const audited = (action: string) =>
    panel.db.select('audit_logs', { where: { action } })
  const document = { module: 'app-data', key: 'tables' }
  const readDocument = () =>
    call(documentRoute.GET, {
      person: owner,
      params: { project: project.slug, env: 'staging', ...document },
    })

  test('creates the table, declares it and says so in the log', async () => {
    await connect()
    const answer = await make({ access: 'own' })
    expect(answer).toMatchObject({
      status: 201,
      data: { name: 'notes', declared: true, keptDraft: true },
    })
    expect(asked).toEqual([
      {
        url: `https://api.supabase.com/v1/projects/${REF}/database/query`,
        authorization: `Bearer ${TOKEN}`,
        query: buildCreateTableSql(parse({ access: 'own' })),
      },
    ])
    expect(await declared()).toEqual(['notes'])
    const [entry] = await audited('app_table.create')
    expect(entry).toMatchObject({ entity_id: 'notes', module: 'app-data' })
    expect(JSON.stringify(entry)).not.toContain(TOKEN)
    // The next one joins it
    expect((await make({ name: 'tags' })).status).toBe(201)
    expect(await declared()).toEqual(['notes', 'tags'])
  })

  test("someone's unpublished changes stay a draft, with the table in them", async () => {
    await connect()
    await make()
    const { data: before } = await readDocument()
    const other = toDeclaration('other', parse({ name: 'other' }))
    const saved = await call(documentRoute.PUT, {
      method: 'PUT',
      person: owner,
      params: { project: project.slug, env: 'staging', ...document },
      body: {
        value: tablesDocument.read({
          tables: [...before.draft.tables, other],
        }),
        expectedUpdatedAt: before.updatedAt,
      },
    })
    expect(saved.status).toBe(200)
    expect((await make({ name: 'tags' })).data.keptDraft).toBe(true)
    expect(await declared()).toEqual(['notes', 'tags'])
    const { data: after } = await readDocument()
    expect(after.draft.tables.map((row: { name: string }) => row.name)).toEqual(
      ['notes', 'other', 'tags']
    )
    expect(after.hasChanges).toBe(true)
  })

  test('runs nothing without the password, the right role or a valid form', async () => {
    await connect()
    const developer = await addPerson(panel.db, 'developer', {
      assignments: [{ role: 'developer', projectId: null, platforms: 'all' }],
    })
    expect((await make({}, developer)).status).toBe(403)
    const wrong = await post(tablesRoute.POST, {
      currentPassword: 'sai mat khau roi',
      table: form(),
    })
    expect(wrong.error?.code).toBe('wrong_password')
    expect((await make({ name: 'cp_operators' })).status).toBe(422)
    expect(
      (await post(tablesRoute.POST, { table: form(), sql: 'select 1' })).status
    ).toBe(422)
    expect(asked).toEqual([])
    expect(await declared()).toEqual([])
  })

  test('says to copy the SQL without a token, or for another address', async () => {
    await connect()
    delete getServerEnv().SUPABASE_ACCESS_TOKEN
    for (const route of [() => make(), () => post(setupRoute.POST)]) {
      expect(await route()).toMatchObject({
        status: 409,
        error: { code: 'not_configured' },
      })
    }
    getServerEnv().SUPABASE_ACCESS_TOKEN = TOKEN
    await panel.db.delete('connectors', { project_id: project.id })
    await connect('http://127.0.0.1:9')
    for (const route of [() => make(), () => post(setupRoute.POST)]) {
      expect(await route()).toMatchObject({
        status: 409,
        error: { code: 'not_hosted' },
      })
    }
    expect(asked).toEqual([])
  })

  test('the account token never reaches a project the connection has no key of', async () => {
    // Another project of the team, which this connection was merely pointed at
    await connect('https://zyxwvutsrqponmlkjihg.supabase.co')
    for (const answer of [await make(), await post(setupRoute.POST)]) {
      expect(answer).toMatchObject({ status: 502, error: { code: 'auth' } })
    }
    expect(asked).toEqual([])
    expect(await audited('app_table.create')).toEqual([])
  })

  test("the panel's own database is not one of an app", async () => {
    const own = getServerEnv().SUPABASE_URL as string
    await connect(own)
    for (const answer of [await make(), await post(setupRoute.POST)]) {
      expect(answer).toMatchObject({
        status: 409,
        error: { code: 'panel_database' },
      })
    }
    expect(asked).toEqual([])
  })

  test('a table that exists or is declared already is refused', async () => {
    await connect()
    await app.exec('create table public.notes (id int)')
    const taken = await make()
    expect(taken).toMatchObject({ status: 422, error: { code: 'sql' } })
    expect(taken.error?.message).toContain('already exists')
    expect(await declared()).toEqual([])
    expect(await audited('app_table.create')).toEqual([])
    await make({ name: 'tags' })
    expect((await make({ name: 'tags' })).error?.code).toBe('already_declared')
    expect(asked).toHaveLength(2)
  })

  test('the helper functions: exactly the SQL on the page, and it can run twice', async () => {
    await connect()
    const viewer = await addPerson(panel.db, 'viewer', {
      assignments: [{ role: 'viewer', projectId: null, platforms: 'all' }],
    })
    expect((await post(setupRoute.POST, {}, viewer)).status).toBe(403)
    expect((await post(setupRoute.POST)).status).toBe(200)
    expect((await post(setupRoute.POST)).status).toBe(200)
    expect(asked.map(({ query }) => query)).toEqual([
      APP_USERS_SQL,
      APP_USERS_SQL,
    ])
    expect(await audited('app_sql.run')).toHaveLength(2)
    const found = await as<{ email: string }>(
      'service_role',
      "select email from public.admin_list_users('anna')"
    )
    expect(found).toEqual([{ email: 'anna@example.com' }])
    await expect(
      as('authenticated', "select * from public.admin_list_users('')", ANNA)
    ).rejects.toThrow('permission denied')
  })
})
