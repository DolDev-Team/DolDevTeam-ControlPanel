import 'server-only'
import { z } from 'zod'
import type { Database, ServerEnv } from '../db/types'
import {
  getBootstrapCredentials,
  getServerEnv,
  isPlaceholderPassword,
} from '../env'
import {
  countBootstrapFailures,
  countStepUpFailures,
  writeAudit,
} from '../repositories/audit'
import { isRepositoryError } from '../repositories/shared'
import {
  countOperators,
  createOperator,
  findForLogin,
  isLocked,
  normalizeEmail,
  recordLoginSuccess,
  reserveLoginAttempt,
  reserveNoAttempt,
  unlockOperator,
} from '../repositories/operators'
import type { Operator, LoginCandidate } from '../repositories/operators'
import { withPasswordSlot } from './password'
import type { PasswordTools } from './password'
import {
  createDeviceToken,
  createSessionToken,
  secretsEqual,
  verifyDeviceToken,
} from './session'
import type { AdminSession, SessionPayload } from './session'

/** The one answer for a failed login: it says nothing about which part failed */
export const LOGIN_FAILED_MESSAGE = 'Email hoặc mật khẩu không đúng'

/** Only ever shown to someone who just proved they know the password */
export const LOGIN_LOCKED_MESSAGE = 'Tài khoản đang tạm khoá, thử lại sau'

export { isPlaceholderPassword } from '../env'

const BOOTSTRAP_PASSWORD_MIN = 12
const BOOTSTRAP_BUDGET = 20
const BOOTSTRAP_BUCKET_MS = 15 * 60_000

/** Wrong step-up passwords one session may send per window */
const STEP_UP_BUDGET = 5
const STEP_UP_WINDOW_MS = 15 * 60_000

/**
 * The first-owner credentials, only if they may be used at all. A blank
 * template gives null, so two empty strings can never compare as equal.
 */
export function getUsableBootstrap(
  env: ServerEnv = getServerEnv()
): { email: string; password: string } | null {
  const { email, password } = getBootstrapCredentials(env)
  if (!email || !password) return null
  if (!z.string().email().safeParse(email).success) return null
  if (password.length < BOOTSTRAP_PASSWORD_MIN) return null
  return isPlaceholderPassword(password) ? null : { email, password }
}

export interface LoginInput {
  email: string
  password: string
  remember: boolean
  /** The value of the device cookie, if the browser sent one */
  deviceToken?: string | null
  /** For the log, when it can be known */
  ip?: string | null
}

export interface LoginTokens {
  session: { token: string; payload: SessionPayload }
  device: string
}

export type LoginResult =
  | {
      status: 'success'
      user: { id: string; name: string }
      tokens: LoginTokens
    }
  | { status: 'invalid' }
  | { status: 'locked' }

const INVALID: LoginResult = { status: 'invalid' }

interface LoginContext {
  db: Database
  input: LoginInput
  scrypt: PasswordTools
  env: ServerEnv
  now: number
}

/** Writes both cookies' values for an account that just proved itself */
function issueTokens(
  { input, env, now }: LoginContext,
  user: Pick<Operator, 'id' | 'sessionVersion'> & { passwordHash: string }
): LoginTokens {
  return {
    session: createSessionToken(user, {
      remember: input.remember,
      now,
      env,
    }),
    device: createDeviceToken(user, { now, env }),
  }
}

/** The bucket a time falls in, stored as the audit row's entity id */
export function bootstrapBucket(now: number): string {
  return String(Math.floor(now / BOOTSTRAP_BUCKET_MS))
}

/** Exactly zero admins, from a real answer. An error or a non-number disables */
async function hasNoAdmins(db: Database): Promise<boolean> {
  try {
    return (await countOperators(db)) === 0
  } catch {
    return false
  }
}

/** Failed attempts are budgeted; if the count cannot be read, none are left */
async function isBootstrapBudgetLeft(
  db: Database,
  bucket: string
): Promise<boolean> {
  try {
    return (await countBootstrapFailures(db, bucket)) < BOOTSTRAP_BUDGET
  } catch {
    return false
  }
}

/** Creates the first owner */
async function createFirstOwner(
  context: LoginContext,
  email: string,
  passwordHash: string
): Promise<LoginResult> {
  const { db, input, now } = context
  let user: Operator
  try {
    user = await createOperator(db, {
      email,
      name: email.split('@')[0],
      isOwner: true,
      passwordHash,
      mustChangePassword: false,
    })
  } catch (error) {
    // Another first login won the race on the unique email
    if (isRepositoryError(error) && error.code === 'email_taken') return INVALID
    throw error
  }
  await recordLoginSuccess(db, user.id, now)
  const actor = { id: user.id, email: user.email }
  await writeAudit(db, {
    action: 'bootstrap.success',
    actor,
    entityType: 'operator',
    entityId: user.id,
    ip: input.ip,
  })
  await writeAudit(db, { action: 'auth.login', actor, ip: input.ip })
  return {
    status: 'success',
    user: { id: user.id, name: user.name },
    tokens: issueTokens(context, { ...user, passwordHash }),
  }
}

/**
 * A login for an email with no account, which is also how the first owner is
 * created. It costs one scrypt whatever happens, like a real login, and it answers
 * exactly like one, so the login page gives no sign of whether admins exist.
 * Both fields are always compared, in constant time and without short-circuiting.
 */
async function unknownEmailLogin(
  context: LoginContext,
  bootstrap: { email: string; password: string } | null
): Promise<LoginResult> {
  const { db, input, scrypt, now } = context
  await reserveNoAttempt(db)
  await scrypt.burn(input.password)
  if (!bootstrap) return INVALID
  const bucket = bootstrapBucket(now)
  if (!(await isBootstrapBudgetLeft(db, bucket))) return INVALID
  const emailMatches = secretsEqual(
    normalizeEmail(input.email),
    bootstrap.email
  )
  const passwordMatches = secretsEqual(
    input.password.normalize('NFC'),
    bootstrap.password.normalize('NFC')
  )
  if (!emailMatches || !passwordMatches) {
    await writeAudit(db, {
      action: 'bootstrap.failed',
      entityType: 'bootstrap',
      entityId: bucket,
      ip: input.ip,
    })
    return INVALID
  }
  return createFirstOwner(
    context,
    bootstrap.email,
    await scrypt.hash(input.password)
  )
}

/** Marks a lock in the log, once per window: only one attempt can start it */
async function auditLock(
  db: Database,
  user: Pick<Operator, 'id' | 'email'>,
  ip?: string | null
): Promise<void> {
  await writeAudit(db, {
    action: 'auth.locked',
    actor: { id: user.id, email: user.email },
    entityType: 'operator',
    entityId: user.id,
    ip,
  })
}

/**
 * A login for a real account. The attempt is taken off the budget before the
 * password is checked, and scrypt always runs, so a locked account answers in the
 * same time as any other. A valid device cookie gets past the lock, never past the
 * password, so a stranger cannot lock the owner out of a known browser.
 *
 * Only a correct password hears about a lock, which makes each check during one a
 * way to test a guess. So a lock checks only a few: past those every answer is the
 * generic one and no password is compared, except from a known browser.
 */
async function accountLogin(
  context: LoginContext,
  candidate: LoginCandidate
): Promise<LoginResult> {
  const { db, input, scrypt, env, now } = context
  const knownDevice = verifyDeviceToken(input.deviceToken, candidate, {
    now,
    env,
  })
  const attempt = await reserveLoginAttempt(db, candidate.id, now)
  if (attempt.checksSpent && !knownDevice) {
    await scrypt.burn(input.password)
    return INVALID
  }
  const matches = await scrypt.verify(input.password, candidate.passwordHash)
  if (!matches) {
    if (attempt.lockedNow) await auditLock(db, candidate, input.ip)
    return INVALID
  }
  if (!attempt.reserved && !knownDevice) return { status: 'locked' }
  await recordLoginSuccess(db, candidate.id, now)
  await writeAudit(db, {
    action: 'auth.login',
    actor: { id: candidate.id, email: candidate.email },
    ip: input.ip,
  })
  return {
    status: 'success',
    user: { id: candidate.id, name: candidate.name },
    tokens: issueTokens(context, candidate),
  }
}

/**
 * The login flow. The slot is held from the first line, so requests
 * over the limit are refused before they read anything or spend any attempt. Never
 * says why a login failed, except that a correct password on a locked account hears
 * about the lock. A database failure throws, and adminRoute answers 503.
 *
 * Every path does the same reads and writes, because timing is the other way a
 * login could say whether an email has an account.
 */
export function login(
  db: Database,
  input: LoginInput,
  {
    env = getServerEnv(),
    now = Date.now(),
  }: { env?: ServerEnv; now?: number } = {}
): Promise<LoginResult> {
  return withPasswordSlot(async (scrypt) => {
    const context: LoginContext = { db, input, scrypt, env, now }
    const usable = getUsableBootstrap(env)
    const bootstrap = usable && (await hasNoAdmins(db)) ? usable : null
    const candidate = await findForLogin(db, input.email)
    if (!candidate) return unknownEmailLogin(context, bootstrap)
    if (!candidate.isActive) {
      await reserveNoAttempt(db)
      await scrypt.burn(input.password)
      return INVALID
    }
    return accountLogin(context, candidate)
  })
}

export type StepUpResult = 'ok' | 'wrong' | 'locked' | 'limited'

/** One session in one time window, as the audit row's entity id */
function stepUpWindow(
  session: Pick<SessionPayload, 'iat'>,
  now: number
): string {
  return `${session.iat}.${Math.floor(now / STEP_UP_WINDOW_MS)}`
}

/** How long until a session's window of wrong passwords starts over */
export function stepUpRetrySeconds(now: number = Date.now()): number {
  return Math.ceil((STEP_UP_WINDOW_MS - (now % STEP_UP_WINDOW_MS)) / 1000)
}

/**
 * Checks the password of someone already signed in, before a dangerous action.
 * Failures count on the same counter as login, so a stolen session cannot guess at
 * leisure, and a success gives the attempt back: without that, five
 * dangerous actions in a row would lock the account.
 *
 * A lock does not stop this. A stranger can lock any account by knowing its email,
 * and must not be able to keep its owner from changing a leaked password: a correct
 * password goes through and leaves the lock alone, a wrong one answers `locked`.
 * What holds back a stolen session, then, is a budget of its own, which nobody else
 * can spend: logging in again starts a new one, and takes the password.
 */
export function verifyCurrentPassword(
  db: Database,
  admin: Pick<AdminSession, 'id' | 'email'>,
  session: Pick<SessionPayload, 'iat'>,
  password: string,
  now: number = Date.now()
): Promise<StepUpResult> {
  return withPasswordSlot(async (scrypt) => {
    const candidate = await findForLogin(db, admin.email)
    if (!candidate || candidate.id !== admin.id) {
      await scrypt.burn(password)
      return 'wrong'
    }
    const window = stepUpWindow(session, now)
    const failures = await countStepUpFailures(db, admin.id, window)
    if (failures >= STEP_UP_BUDGET) {
      await scrypt.burn(password)
      return 'limited'
    }
    const attempt = isLocked(candidate, now)
      ? null
      : await reserveLoginAttempt(db, candidate.id, now)
    if (await scrypt.verify(password, candidate.passwordHash)) {
      if (attempt?.reserved) await unlockOperator(db, candidate.id)
      return 'ok'
    }
    await writeAudit(db, {
      action: 'auth.step_up_failed',
      actor: { id: candidate.id, email: candidate.email },
      entityType: 'session',
      entityId: window,
    })
    if (attempt?.lockedNow) await auditLock(db, candidate)
    return attempt?.reserved ? 'wrong' : 'locked'
  })
}
