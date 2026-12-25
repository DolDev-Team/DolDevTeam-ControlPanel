import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'bun:test'
import { startEmulator } from '../scripts/supabase-emulator'
import type { SupabaseEmulator } from '../scripts/supabase-emulator'
import { createDatabase } from '~/server/db'
import type { Database } from '~/server/db'
import {
  LATEST_SCHEMA_VERSION,
  getSchemaVersion,
  migrationSql,
} from '~/server/db/migrations'
import { TABLES, physicalName } from '~/server/db/tables'
import type { TableName } from '~/server/db/types'

let emulator: SupabaseEmulator
let db: Database

beforeAll(async () => {
  emulator = await startEmulator()
  db = createDatabase({
    SUPABASE_URL: emulator.url,
    SUPABASE_SECRET_KEY: emulator.key,
  })
})
afterAll(() => emulator.stop())
beforeEach(() => emulator.reset())

const NOW = '2026-12-18T10:00:00.123Z'

function project(id: string, slug = id) {
  return {
    id,
    slug,
    name: `Tên ${id}`,
    description: null,
    icon_url: null,
    modules: ['remote-config'],
    is_archived: false,
    created_at: NOW,
    updated_at: NOW,
    updated_by: null,
  }
}

const TYPES: Record<string, string> = {
  text: 'text',
  int: 'integer',
  bool: 'boolean',
  json: 'jsonb',
  timestamp: 'timestamp with time zone',
}

describe('schema', () => {
  test('tables.ts says exactly what the migrations make', async () => {
    const { rows } = await emulator.admin.query<{
      table_name: string
      column_name: string
      data_type: string
      is_nullable: string
    }>(`select table_name, column_name, data_type, is_nullable
        from information_schema.columns where table_schema = 'public'`)
    const real = rows
      .map((r) =>
        [r.table_name, r.column_name, r.data_type, r.is_nullable].join(' ')
      )
      .sort()
    const declared = (Object.keys(TABLES) as TableName[])
      .flatMap((table) =>
        Object.entries(TABLES[table].columns).map(([name, column]) =>
          [
            physicalName(table),
            name,
            TYPES[column.type],
            column.nullable ? 'YES' : 'NO',
          ].join(' ')
        )
      )
      .sort()
    expect(real).toEqual(declared)
  })

  test('running the SQL again changes nothing', async () => {
    await db.insert('projects', [project('p1')])
    await emulator.admin.exec(migrationSql())
    expect(await db.count('projects')).toBe(1)
    expect(await getSchemaVersion(db)).toBe(LATEST_SCHEMA_VERSION)
  })

  test('every table has row level security and nothing for public roles', async () => {
    const { rows } = await emulator.admin.query<{ name: string }>(
      `select c.relname as name from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and (
         not c.relrowsecurity
         or has_table_privilege('anon', c.oid, 'select')
         or has_table_privilege('authenticated', c.oid, 'select'))`
    )
    expect(rows).toEqual([])
  })

  test('the two functions are closed to public roles', async () => {
    const { rows } = await emulator.admin.query<{ open: boolean }>(
      `select has_function_privilege('anon', p.oid, 'execute') as open
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'cp_%'`
    )
    expect(rows).toEqual([{ open: false }, { open: false }])
  })

  test('a project with no tables reads as version 0', async () => {
    const empty = await startEmulator({ migrate: false })
    const fresh = createDatabase({
      SUPABASE_URL: empty.url,
      SUPABASE_SECRET_KEY: empty.key,
    })
    expect(await getSchemaVersion(fresh)).toBe(0)
    await empty.stop()
  })
})

describe('reads and writes', () => {
  test('a row comes back as it went in', async () => {
    const [row] = await db.insert('projects', [project('p1')])
    expect(row).toEqual(project('p1'))
    expect(await db.select('projects')).toEqual([project('p1')])
  })

  test('reads more rows than one page holds, in order', async () => {
    const rows = Array.from({ length: 1203 }, (_, index) =>
      project(`p${String(index).padStart(5, '0')}`)
    )
    await db.insert('projects', rows)
    const read = await db.select('projects', { columns: ['id'] })
    expect(read.map((row) => row.id)).toEqual(rows.map((row) => row.id))
    expect(await db.count('projects')).toBe(1203)
    const part = await db.select('projects', {
      columns: ['id'],
      orderBy: [{ column: 'id', ascending: false }],
      limit: 2,
      offset: 1,
    })
    expect(part.map((row) => row.id)).toEqual(['p01201', 'p01200'])
    expect(await db.select('projects', { offset: 5000 })).toEqual([])
  })

  test('compare-and-set on updated_at writes once', async () => {
    await db.insert('projects', [project('p1')])
    const where = { id: 'p1', updated_at: NOW }
    const patch = { name: 'Mới', updated_at: '2026-12-18T10:00:01.000Z' }
    expect(await db.update('projects', where, patch)).toHaveLength(1)
    expect(await db.update('projects', where, patch)).toHaveLength(0)
  })

  test('a second row with the same slug is a unique violation', async () => {
    await db.insert('projects', [project('p1', 'same')])
    await expect(
      db.insert('projects', [project('p2', 'same')])
    ).rejects.toMatchObject({
      code: 'unique_violation',
      constraint: 'cp_projects_slug_key',
    })
  })

  test('unknown names, odd values and an empty filter never leave this code', async () => {
    await expect(db.select('projects', { where: { nope: 1 } })).rejects.toThrow(
      'Unknown column'
    )
    await expect(
      db.insert('projects', [{ ...project('p1'), is_archived: 'yes' }])
    ).rejects.toThrow('must be a boolean')
    await expect(db.delete('projects', {})).rejects.toThrow('where clause')
    await expect(
      db.insert('projects', [{ ...project('p1'), name: 'a\u0000b' }])
    ).rejects.toThrow('cannot be stored')
  })

  test('the Secret key can add to the log and the revisions, not change them', async () => {
    const [entry] = await db.insert('audit_logs', [
      { id: 'a1', action: 'auth.login', created_at: NOW },
    ])
    expect(entry.before).toBeNull()
    await expect(
      db.update('audit_logs', { id: 'a1' }, { action: 'x' })
    ).rejects.toMatchObject({ code: 'permission' })
    await expect(db.delete('audit_logs', { id: 'a1' })).rejects.toMatchObject({
      code: 'permission',
    })
    await expect(db.delete('revisions', { id: 'a1' })).rejects.toMatchObject({
      code: 'permission',
    })
  })

  test('a wrong key is an auth error', async () => {
    const other = createDatabase({
      SUPABASE_URL: emulator.url,
      SUPABASE_SECRET_KEY: 'sb_secret_wrong',
    })
    await expect(other.count('projects')).rejects.toMatchObject({
      code: 'auth',
    })
  })
})
