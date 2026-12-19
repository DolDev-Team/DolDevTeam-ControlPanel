/**
 * Values for .env, made in the browser and never sent anywhere. The password's
 * alphabet has no vowels and no digit that reads as a letter, so it can never spell a
 * word the password check refuses, and no `$`, `#` or quote, so a line loads as written.
 */
const ALPHABET = 'BCDFHJKLMNPQRSTVWYbcdfhjkmnpqrstvwy2468'

export const GENERATED_PASSWORD_LENGTH = 24
export const ENCRYPTION_KEY_BYTES = 32

/** Fills an array with random bytes; Web Crypto in the browser, a stub in tests */
type FillRandom = (bytes: Uint8Array) => void

/** A random string with every character equally likely (rejection sampling) */
export function randomValue(length: number, fill: FillRandom): string {
  const limit = 256 - (256 % ALPHABET.length)
  const bytes = new Uint8Array(length * 2)
  let value = ''
  while (value.length < length) {
    fill(bytes)
    for (const byte of bytes) {
      if (byte < limit && value.length < length) {
        value += ALPHABET[byte % ALPHABET.length]
      }
    }
  }
  return value
}

/** The same shape as `openssl rand -base64 32` */
function randomKey(fill: FillRandom): string {
  const bytes = new Uint8Array(ENCRYPTION_KEY_BYTES)
  fill(bytes)
  return btoa(String.fromCharCode(...bytes))
}

export type GeneratedName = 'APP_ENCRYPTION_KEY' | 'ADMIN_PASSWORD'

/** The .env lines for these names, in the order of .env.example */
export function generateEnvLines(
  names: GeneratedName[],
  fill: FillRandom
): string {
  const lines: string[] = []
  if (names.includes('APP_ENCRYPTION_KEY')) {
    lines.push(`APP_ENCRYPTION_KEY=${randomKey(fill)}`)
  }
  if (names.includes('ADMIN_PASSWORD')) {
    lines.push(
      'ADMIN_EMAIL=',
      `ADMIN_PASSWORD=${randomValue(GENERATED_PASSWORD_LENGTH, fill)}`
    )
  }
  return lines.join('\n')
}
