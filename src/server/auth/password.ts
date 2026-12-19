import 'server-only'
import {
  randomBytes,
  randomInt,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto'

const COST = 2 ** 15
const BLOCK_SIZE = 8
const PARALLELIZATION = 1
const KEY_BYTES = 32
const SALT_BYTES = 16
const MAX_IN_FLIGHT = 4

/** Accepted when reading a stored hash, so a raised cost keeps old ones valid */
const COST_RANGE = { min: 2 ** 14, max: 2 ** 18 }
const KEY_RANGE = { min: 16, max: 64 }
const SALT_RANGE = { min: 8, max: 64 }

const HASH_FORMAT = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([\w-]+)\$([\w-]+)$/

/** No 0/O or 1/l/I: a person reads this off a screen once and retypes it */
const ONE_TIME_ALPHABET =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
const ONE_TIME_LENGTH = 20

/** Too many password checks are running; adminRoute answers 429 */
export class PasswordBusyError extends Error {
  constructor() {
    super('Too many password checks in flight')
    this.name = 'PasswordBusyError'
  }
}

/** True for a PasswordBusyError, also when bundling produced two copies */
export function isPasswordBusyError(error: unknown): boolean {
  return (error as Error)?.name === 'PasswordBusyError'
}

interface ParsedHash {
  cost: number
  salt: Buffer
  hash: Buffer
}

/**
 * Enough for these parameters: 128 * N * r for the main buffer, doubled. Node's
 * default of 32 MiB refuses N = 2^15 outright.
 */
function memoryLimit(cost: number): number {
  return 256 * cost * BLOCK_SIZE
}

/**
 * The one call to scrypt. Passwords are NFC first: the same Vietnamese password
 * typed on two systems can arrive as different code points.
 */
function derive(
  password: string,
  salt: Buffer,
  keyBytes: number,
  cost: number
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(
      password.normalize('NFC'),
      salt,
      keyBytes,
      {
        N: cost,
        r: BLOCK_SIZE,
        p: PARALLELIZATION,
        maxmem: memoryLimit(cost),
      },
      (error, key) => (error ? reject(error) : resolve(key))
    )
  })
}

/** Reads `scrypt$N$r$p$salt$hash`, refusing anything this code would not write */
function parseHash(stored: string): ParsedHash | null {
  const match = HASH_FORMAT.exec(stored)
  if (!match) return null
  const [, cost, block, parallel, saltText, hashText] = match
  const parsed = {
    cost: Number(cost),
    salt: Buffer.from(saltText, 'base64url'),
    hash: Buffer.from(hashText, 'base64url'),
  }
  const isPowerOfTwo = Number.isInteger(Math.log2(parsed.cost))
  const usable =
    isPowerOfTwo &&
    parsed.cost >= COST_RANGE.min &&
    parsed.cost <= COST_RANGE.max &&
    Number(block) === BLOCK_SIZE &&
    Number(parallel) === PARALLELIZATION &&
    parsed.salt.length >= SALT_RANGE.min &&
    parsed.salt.length <= SALT_RANGE.max &&
    parsed.hash.length >= KEY_RANGE.min &&
    parsed.hash.length <= KEY_RANGE.max
  return usable ? parsed : null
}

/** The scrypt operations, only reachable through a slot */
export interface PasswordTools {
  /** A new `scrypt$N$r$p$salt$hash` with a random salt */
  hash(password: string): Promise<string>
  /** Compares in constant time. A malformed hash costs the same and is false */
  verify(password: string, stored: string): Promise<boolean>
  /** Costs what a verify costs, for an unknown or inactive account */
  burn(password: string): Promise<void>
}

const tools: PasswordTools = {
  async hash(password) {
    const salt = randomBytes(SALT_BYTES)
    const key = await derive(password, salt, KEY_BYTES, COST)
    return [
      'scrypt',
      COST,
      BLOCK_SIZE,
      PARALLELIZATION,
      salt.toString('base64url'),
      key.toString('base64url'),
    ].join('$')
  },

  async verify(password, stored) {
    const parsed = parseHash(stored)
    if (!parsed) {
      await tools.burn(password)
      return false
    }
    const key = await derive(
      password,
      parsed.salt,
      parsed.hash.length,
      parsed.cost
    )
    return timingSafeEqual(key, parsed.hash)
  },

  async burn(password) {
    await derive(password, randomBytes(SALT_BYTES), KEY_BYTES, COST)
  },
}

const SLOTS_KEY = Symbol.for('dol.password.slots')

/** The count is on globalThis: every route handler must share one budget */
const slotStore = globalThis as unknown as Record<
  symbol,
  { inFlight: number } | undefined
>

/** The process-wide counter of running password flows */
function slots(): { inFlight: number } {
  slotStore[SLOTS_KEY] ??= { inFlight: 0 }
  return slotStore[SLOTS_KEY]
}

/**
 * Runs password work holding one of four slots, which is also the size of Node's
 * thread pool: more could only queue and delay everything else on that pool
 *. The slot is taken synchronously on entry, before any database read, so
 * a flood is refused at once and never spends a victim's login attempts.
 */
export async function withPasswordSlot<T>(
  work: (scrypt: PasswordTools) => Promise<T>
): Promise<T> {
  const counter = slots()
  if (counter.inFlight >= MAX_IN_FLIGHT) throw new PasswordBusyError()
  counter.inFlight += 1
  try {
    return await work(tools)
  } finally {
    counter.inFlight -= 1
  }
}

/** Hashes one password in a slot of its own */
export function hashPassword(password: string): Promise<string> {
  return withPasswordSlot((scrypt) => scrypt.hash(password))
}

/** A password an owner reads once and passes on; it is changed at first login */
export function generateOneTimePassword(): string {
  let password = ''
  for (let index = 0; index < ONE_TIME_LENGTH; index += 1) {
    password += ONE_TIME_ALPHABET[randomInt(ONE_TIME_ALPHABET.length)]
  }
  return password
}
