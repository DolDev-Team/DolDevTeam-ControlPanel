import 'server-only'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { fold } from '~/lib/fold'
import { parseTimestamp } from '~/lib/timestamps'
import { isDbError } from '../db/errors'
import type { Database, Row } from '../db/types'
import {
  RepositoryError,
  conflictOrMissing,
  nextTimestamp,
  notFound,
  parseRows,
} from './shared'
import type { ParsedRows } from './shared'

const MAX_FAILED_ATTEMPTS = 5
const LOCK_MINUTES = 15
const RESERVE_RETRIES = 25

/**
 * How many more passwords a running lock may check. The lock has to keep saying so
 * to someone with the right password, so checks go on, but without an end each one
 * would be a free guess: past this they all fail alike, and no password is checked.
 */
const EXTRA_CHECKS_PER_LOCK = 5

/**
 * Every column except password_hash. Each read and each write of this repository
 * names its columns, so a hash can never ride along into a response. findForLogin is the only reader of the hash.
 */
const PUBLIC_COLUMNS = [
  'id',
  'email',
  'name',
  'is_owner',
  'session_version',
  'failed_attempts',
  'locked_until',
  'last_login_at',
  'must_change_password',
  'is_active',
  'created_at',
  'updated_at',
]

const operatorSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  name: z.string().min(1),
  isOwner: z.boolean(),
  sessionVersion: z.number().int(),
  failedAttempts: z.number().int(),
  lockedUntil: z.string().optional(),
  lastLoginAt: z.string().optional(),
  mustChangePassword: z.boolean(),
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
})

/** An operator as server code sees one. Not for sending to a client as it is */
export type Operator = z.output<typeof operatorSchema>

export interface LoginCandidate extends Operator {
  passwordHash: string
}

/** The one form of an email used for every lookup and write */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

/** Reads an operators row */
function parseOperatorRow(row: Row) {
  return operatorSchema.safeParse({
    id: row.id,
    email: row.email,
    name: row.name,
    isOwner: row.is_owner,
    sessionVersion: row.session_version,
    failedAttempts: row.failed_attempts,
    lockedUntil: row.locked_until ?? undefined,
    lastLoginAt: row.last_login_at ?? undefined,
    mustChangePassword: row.must_change_password,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  })
}

/** Parses what a write returned; the columns are fixed, so it must pass */
function parsedOrThrow(row: Row): Operator {
  const parsed = parseOperatorRow(row)
  if (!parsed.success) throw parsed.error
  return parsed.data
}

/** Every admin, sorted by name in JS because collation differs by service */
export async function listOperators(
  db: Database
): Promise<ParsedRows<Operator>> {
  const rows = await db.select('operators', { columns: PUBLIC_COLUMNS })
  const parsed = parseRows('operators', rows, parseOperatorRow)
  parsed.rows.sort((a, b) => fold(a.name).localeCompare(fold(b.name)))
  return parsed
}

/** One admin by id; a session lookup uses this, so the hash is not loaded */
export async function findOperator(
  db: Database,
  id: string
): Promise<Operator | null> {
  const rows = await db.select('operators', {
    columns: PUBLIC_COLUMNS,
    where: { id },
    limit: 1,
  })
  return parseRows('operators', rows, parseOperatorRow).rows[0] ?? null
}

/**
 * The only function that reads password_hash. What it returns must stay inside
 * the login flow.
 */
export async function findForLogin(
  db: Database,
  email: string
): Promise<LoginCandidate | null> {
  const [row] = await db.select('operators', {
    columns: [...PUBLIC_COLUMNS, 'password_hash'],
    where: { email: normalizeEmail(email) },
    limit: 1,
  })
  if (!row || typeof row.password_hash !== 'string') return null
  const parsed = parseOperatorRow(row)
  if (!parsed.success) return null
  return { ...parsed.data, passwordHash: row.password_hash }
}

/** Exactly how many admins exist; a failure throws and must not read as zero */
export function countOperators(db: Database): Promise<number> {
  return db.count('operators')
}

/** Owners who can still sign in */
function countActiveOwners(db: Database): Promise<number> {
  return db.count('operators', { is_owner: true, is_active: true })
}

export interface NewOperator {
  email: string
  name: string
  isOwner: boolean
  passwordHash: string
  /** New accounts choose their own password at first login */
  mustChangePassword: boolean
}

/**
 * Creates an admin; the unique email also makes a first-login race safe. The row is
 * validated before the insert: one that only fails on the way back would stay
 * behind, an account nobody can use, reset or create again.
 */
export async function createOperator(
  db: Database,
  user: NewOperator
): Promise<Operator> {
  const now = new Date().toISOString()
  const row = {
    id: randomUUID(),
    email: normalizeEmail(user.email),
    name: user.name.trim().normalize('NFC'),
    is_owner: user.isOwner,
    password_hash: user.passwordHash,
    session_version: 1,
    failed_attempts: 0,
    locked_until: null,
    last_login_at: null,
    must_change_password: user.mustChangePassword,
    is_active: true,
    created_at: now,
    updated_at: now,
  }
  parsedOrThrow(row)
  try {
    const [created] = await db.insert('operators', [row], {
      returning: PUBLIC_COLUMNS,
    })
    return parsedOrThrow(created)
  } catch (error) {
    if (isDbError(error) && error.code === 'unique_violation') {
      throw new RepositoryError('email_taken', 'Email này đã có tài khoản', {
        fieldErrors: { email: ['Email này đã có tài khoản'] },
      })
    }
    throw error
  }
}

export interface OperatorChanges {
  name?: string
  isOwner?: boolean
  isActive?: boolean
}

interface OperatorWrite {
  /** Who is acting: only an owner changes others, and never themselves */
  actorId: string
  expectedUpdatedAt: string
}

/**
 * Re-reads who is acting, right before a write. A session was checked when the
 * request began, and a step-up password takes long enough for another owner to have
 * removed this one since.
 */
async function assertActiveOwner(db: Database, actorId: string): Promise<void> {
  const actor = await findOperator(db, actorId)
  if (!actor?.isOwner || !actor.isActive) {
    throw new RepositoryError(
      'owner_only',
      'Bạn không còn quyền thực hiện thao tác này'
    )
  }
}

/**
 * The last-owner rule, after the write that removed an owner. Counting first cannot
 * hold it: two owners removing each other at once would both count two. Whichever
 * write comes last counts what is really left, so one of them always stays. If the
 * count cannot be read the change is undone too, because the answer will be an
 * error and an error must mean nothing changed.
 */
async function assertOwnerRemains(
  db: Database,
  undo: () => Promise<unknown>
): Promise<void> {
  let remaining: number
  try {
    remaining = await countActiveOwners(db)
  } catch (error) {
    await undo().catch(() => undefined)
    throw error
  }
  if (remaining > 0) return
  await undo()
  throw new RepositoryError(
    'last_owner',
    'Phải còn ít nhất một chủ sở hữu đang hoạt động'
  )
}

/**
 * Changes an admin's name, role or active state. A role or active change also
 * bumps session_version, so that person's open sessions end right away. An undo
 * under the last-owner rule keeps the bump: a session once ended is not revived.
 */
export async function updateOperator(
  db: Database,
  id: string,
  changes: OperatorChanges,
  { actorId, expectedUpdatedAt }: OperatorWrite
): Promise<Operator> {
  const target = await findOperator(db, id)
  if (!target) throw notFound()
  const changesOwner =
    changes.isOwner !== undefined && changes.isOwner !== target.isOwner
  const deactivates = changes.isActive === false && target.isActive
  if (target.id === actorId) {
    if (changesOwner || deactivates) {
      throw new RepositoryError(
        'self_change',
        'Bạn không thể tự đổi vai trò hoặc tự khoá tài khoản của mình'
      )
    }
  } else {
    await assertActiveOwner(db, actorId)
  }
  const revokes =
    changesOwner ||
    (changes.isActive !== undefined && changes.isActive !== target.isActive)
  const rows = await db.update(
    'operators',
    { id, updated_at: expectedUpdatedAt },
    {
      name: changes.name?.trim().normalize('NFC'),
      is_owner: changes.isOwner,
      is_active: changes.isActive,
      session_version: revokes ? target.sessionVersion + 1 : undefined,
      updated_at: nextTimestamp(expectedUpdatedAt),
    },
    { returning: PUBLIC_COLUMNS }
  )
  if (rows.length === 0) {
    throw await conflictOrMissing(db, 'operators', { id })
  }
  const updated = parsedOrThrow(rows[0])
  if (target.isOwner && target.isActive && (changesOwner || deactivates)) {
    await assertOwnerRemains(db, () =>
      db.update(
        'operators',
        { id },
        {
          name: target.name,
          is_owner: true,
          is_active: true,
          updated_at: nextTimestamp(updated.updatedAt),
        },
        { returning: ['id'] }
      )
    )
  }
  return updated
}

/**
 * Deletes an admin, under the same rules as demoting them. An owner is switched off
 * first and the row goes only once another owner is sure to remain, because an empty
 * operators table would open the first-owner login again.
 */
export async function deleteOperator(
  db: Database,
  id: string,
  actorId: string
): Promise<void> {
  const target = await findOperator(db, id)
  if (!target) throw notFound()
  if (target.id === actorId) {
    throw new RepositoryError(
      'self_change',
      'Bạn không thể tự xoá tài khoản của mình'
    )
  }
  await assertActiveOwner(db, actorId)
  if (!target.isOwner || !target.isActive) {
    await db.delete('operators', { id })
    return
  }
  const undo = () =>
    db.update('operators', { id }, { is_active: true }, { returning: ['id'] })
  await db.update(
    'operators',
    { id },
    { is_active: false },
    { returning: ['id'] }
  )
  await assertOwnerRemains(db, undo)
  try {
    await db.delete('operators', { id })
  } catch (error) {
    await undo().catch(() => undefined)
    throw error
  }
}

/**
 * Sets a new password: it clears any lock and ends every session of this person.
 * A reset by an owner or the CLI asks for a new one at the next login.
 */
export async function setPassword(
  db: Database,
  id: string,
  passwordHash: string,
  { mustChange }: { mustChange: boolean }
): Promise<Operator> {
  const target = await findOperator(db, id)
  if (!target) throw notFound()
  const rows = await db.update(
    'operators',
    { id },
    {
      password_hash: passwordHash,
      must_change_password: mustChange,
      failed_attempts: 0,
      locked_until: null,
      session_version: target.sessionVersion + 1,
      updated_at: nextTimestamp(target.updatedAt),
    },
    { returning: PUBLIC_COLUMNS }
  )
  if (rows.length === 0) throw notFound()
  return parsedOrThrow(rows[0])
}

/** Ends every session of this admin: logout, deactivation, role change */
export async function bumpSessionVersion(
  db: Database,
  id: string
): Promise<void> {
  const target = await findOperator(db, id)
  if (!target) throw notFound()
  await db.update(
    'operators',
    { id },
    { session_version: target.sessionVersion + 1 },
    { returning: ['id'] }
  )
}

/**
 * A lock still running at this moment. A hand-set time this code cannot read counts
 * as running, unless it lies in the past: `admin:unlock` clears either.
 */
export function isLocked(
  user: Pick<Operator, 'lockedUntil'>,
  now: number = Date.now()
): boolean {
  const { lockedUntil } = user
  if (!lockedUntil) return false
  const until = parseTimestamp(lockedUntil)
  if (until !== null) return Date.parse(until) > now
  return lockedUntil !== '-infinity' && !lockedUntil.endsWith(' BC')
}

export interface LoginAttempt {
  /** False when the account was already locked: the attempt counts for nothing */
  reserved: boolean
  /** True when this attempt started a new lock window */
  lockedNow: boolean
  /** True when a running lock has checked all the passwords it may */
  checksSpent: boolean
}

/**
 * What a compare-and-set on the counter costs, on an id that matches nothing. Paths
 * with no attempt to count do this too, so the time an answer takes does not say
 * whether an account exists, or whether it is locked.
 */
async function updateNobody(db: Database): Promise<void> {
  await db.update(
    'operators',
    { id: randomUUID(), failed_attempts: 0 },
    { failed_attempts: 1, locked_until: null },
    { returning: ['id'] }
  )
}

/**
 * Takes one attempt off the budget before the password is checked, by
 * compare-and-set on the counter: parallel guesses cannot all read the same
 * value and slip past the limit. An expired lock restarts the count.
 * During a lock the counter goes on, without moving the lock, up to the extra checks
 * it allows. If the counter stays contended past the retries, it is treated as
 * locked, and a lock that could not be counted has no checks left.
 */
export async function reserveLoginAttempt(
  db: Database,
  id: string,
  now: number = Date.now()
): Promise<LoginAttempt> {
  let locked = false
  for (let tries = 0; tries < RESERVE_RETRIES; tries += 1) {
    const user = await findOperator(db, id)
    if (!user) return { reserved: false, lockedNow: false, checksSpent: false }
    locked = isLocked(user, now)
    if (
      locked &&
      user.failedAttempts >= MAX_FAILED_ATTEMPTS + EXTRA_CHECKS_PER_LOCK
    ) {
      await updateNobody(db)
      return { reserved: false, lockedNow: false, checksSpent: true }
    }
    const expired = !locked && Boolean(user.lockedUntil)
    const attempts = (expired ? 0 : user.failedAttempts) + 1
    const locks = !locked && attempts >= MAX_FAILED_ATTEMPTS
    const rows = await db.update(
      'operators',
      { id, failed_attempts: user.failedAttempts },
      locked
        ? { failed_attempts: attempts }
        : {
            failed_attempts: attempts,
            locked_until: locks
              ? new Date(now + LOCK_MINUTES * 60_000).toISOString()
              : null,
          },
      { returning: ['id'] }
    )
    if (rows.length > 0) {
      return { reserved: !locked, lockedNow: locks, checksSpent: false }
    }
  }
  return { reserved: false, lockedNow: false, checksSpent: locked }
}

/** The same database work as reserveLoginAttempt, for an unknown or inactive email */
export async function reserveNoAttempt(db: Database): Promise<void> {
  await findOperator(db, randomUUID())
  await updateNobody(db)
}

/** A successful login clears the counter and records when it happened */
export async function recordLoginSuccess(
  db: Database,
  id: string,
  now: number = Date.now()
): Promise<void> {
  await db.update(
    'operators',
    { id },
    {
      failed_attempts: 0,
      locked_until: null,
      last_login_at: new Date(now).toISOString(),
    },
    { returning: ['id'] }
  )
}

/** The CLI's admin:unlock: clears a lock without touching the password */
export async function unlockOperator(db: Database, id: string): Promise<void> {
  const rows = await db.update(
    'operators',
    { id },
    { failed_attempts: 0, locked_until: null },
    { returning: ['id'] }
  )
  if (rows.length === 0) throw notFound()
}
