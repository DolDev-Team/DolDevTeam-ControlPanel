import { randomBytes } from 'node:crypto'
import { describe, expect, test } from 'bun:test'
import { canStoreSecrets, decryptSecret, encryptSecret } from '~/server/secrets'

const key = () => randomBytes(32).toString('base64')
const first = key()
const second = key()
const env = (value?: string) => ({ APP_ENCRYPTION_KEY: value })

describe('stored secrets', () => {
  test('come back on their own row only', () => {
    const stored = encryptSecret('bí mật', 'connector:1', env(first))
    expect(stored).not.toContain('bí mật')
    expect(decryptSecret(stored, 'connector:1', env(first))).toBe('bí mật')
    expect(decryptSecret(stored, 'connector:2', env(first))).toBeNull()
  })

  test('never look the same twice', () => {
    const seal = () => encryptSecret('same', 'a', env(first))
    expect(seal()).not.toBe(seal())
  })

  test('a changed byte is refused', () => {
    const stored = encryptSecret('secret', 'a', env(first))
    const parts = stored.split('.')
    const sealed = Buffer.from(parts[3], 'base64url')
    sealed[0] ^= 1
    parts[3] = sealed.toString('base64url')
    expect(decryptSecret(parts.join('.'), 'a', env(first))).toBeNull()
    expect(decryptSecret('', 'a', env(first))).toBeNull()
    expect(decryptSecret('v1.x', 'a', env(first))).toBeNull()
  })

  test('changing keys: the first encrypts, the old one still reads', () => {
    const old = encryptSecret('secret', 'a', env(first))
    const both = env(`${second}, ${first}`)
    expect(decryptSecret(old, 'a', both)).toBe('secret')
    const renewed = encryptSecret('secret', 'a', both)
    expect(decryptSecret(renewed, 'a', env(second))).toBe('secret')
    expect(decryptSecret(renewed, 'a', env(first))).toBeNull()
  })

  test('no usable key refuses to store, and one bad entry refuses the lot', () => {
    for (const value of [undefined, '', 'short', `${first},short`]) {
      expect(canStoreSecrets(env(value))).toBe(false)
      expect(() => encryptSecret('x', 'a', env(value))).toThrow(
        'APP_ENCRYPTION_KEY'
      )
    }
    expect(canStoreSecrets(env(randomBytes(32).toString('hex')))).toBe(true)
  })
})
