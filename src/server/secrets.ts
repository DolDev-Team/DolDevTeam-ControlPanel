import 'server-only'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import type { ServerEnv } from './db/types'
import { getEncryptionKeys, getServerEnv } from './env'
import { RepositoryError } from './repositories/shared'

const VERSION = 'v1'
const IV_BYTES = 12
const TAG_BYTES = 16

/** Whether secrets can be stored at all: a usable APP_ENCRYPTION_KEY is set */
export function canStoreSecrets(env: ServerEnv = getServerEnv()): boolean {
  return getEncryptionKeys(env).length > 0
}

/**
 * Encrypts a secret for the database with AES-256-GCM. `context` names the row it
 * belongs to and is bound into the result, so stored text copied onto another row
 * does not decrypt there.
 */
export function encryptSecret(
  secret: string,
  context: string,
  env: ServerEnv = getServerEnv()
): string {
  const [key] = getEncryptionKeys(env)
  if (!key) {
    throw new RepositoryError(
      'encryption_unavailable',
      'Chưa lưu được bí mật: APP_ENCRYPTION_KEY chưa có hoặc không hợp lệ. Xem trang Hệ thống.'
    )
  }
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key.bytes, iv)
  cipher.setAAD(Buffer.from(context))
  const sealed = Buffer.concat([
    cipher.update(secret, 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ])
  return [
    VERSION,
    key.id,
    iv.toString('base64url'),
    sealed.toString('base64url'),
  ].join('.')
}

/**
 * The secret, or null when it cannot be read: the key it was made with is gone, or
 * the stored text was changed. The caller says so and asks for it again.
 */
export function decryptSecret(
  stored: string,
  context: string,
  env: ServerEnv = getServerEnv()
): string | null {
  const [version, keyId, iv, sealedText] = stored.split('.')
  const key = getEncryptionKeys(env).find(({ id }) => id === keyId)
  if (version !== VERSION || !key || !iv || !sealedText) return null
  try {
    const sealed = Buffer.from(sealedText, 'base64url')
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key.bytes,
      Buffer.from(iv, 'base64url'),
      { authTagLength: TAG_BYTES }
    )
    decipher.setAAD(Buffer.from(context))
    decipher.setAuthTag(sealed.subarray(-TAG_BYTES))
    return Buffer.concat([
      decipher.update(sealed.subarray(0, -TAG_BYTES)),
      decipher.final(),
    ]).toString('utf8')
  } catch {
    return null
  }
}
