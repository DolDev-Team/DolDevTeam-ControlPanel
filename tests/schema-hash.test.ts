import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * This panel and the website of the team share one database, and each brings the SQL that
 * makes its tables. The same test with the same hashes is in the other repository, in
 * tests/schema-versions.test.ts. When one of these files differs, do not store its new
 * hash: SQL that already ran somewhere cannot be edited. Put it back, and write the next
 * migration, the same file in both repositories, with its hash in both tests.
 */
const HASHES: Record<string, string> = {
  '0001_initial.ts':
    '3e4a8b16df8b5b15a2e126bfaf1f66c7e42369032891131470c2b94939c8ab2e',
  '0002_operations.ts':
    '3a6d801f9738eda5d5dc441a8e16e741e8f65ffd3fde82550a5e4dc9c2a85db0',
  // Writes the grants of both, so it is part of their SQL
  'security.ts':
    '894744f979e599cca3382cae8bac82926cc09f132253202bc64069ef5570247b',
}
const MIGRATIONS_DIR = join(import.meta.dir, '../src/server/db/migrations')

test('the migrations are, byte for byte, the ones the website has', () => {
  const files = readdirSync(MIGRATIONS_DIR).filter(
    (name) => name.endsWith('.ts') && name !== 'index.ts'
  )
  const hashes = files.map((name) => [
    name,
    createHash('sha256')
      .update(readFileSync(join(MIGRATIONS_DIR, name)))
      .digest('hex'),
  ])
  expect(Object.fromEntries(hashes)).toEqual(HASHES)
})
