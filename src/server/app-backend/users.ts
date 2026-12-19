import 'server-only'
import {
  LIST_USERS_FUNCTION,
  REVOKE_SESSIONS_FUNCTION,
  isUuid,
} from '~/lib/app-users'
import type { AppUser } from '~/lib/app-users'
import { isPlainObject } from '~/lib/objects'
import type { PlainObject } from '~/lib/objects'
import {
  AppBackendError,
  appFetch,
  appFunction,
  isAppBackendError,
} from './client'
import type { AppBackend } from './client'

/** The accounts of an app, through the Auth admin API of its Supabase project */

export const USERS_PER_PAGE = 25

const USERS = '/auth/v1/admin/users'
/** Where an app may keep someone's name. The first one in use is the one edited */
const NAME_KEYS = ['display_name', 'full_name', 'name']

const textOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value !== '' ? value : null

const objectOf = (value: unknown): PlainObject =>
  isPlainObject(value) ? value : {}

function nameKey(metadata: PlainObject): string {
  return NAME_KEYS.find((key) => textOrNull(metadata[key])) ?? NAME_KEYS[0]
}

/** One account as the Auth server describes it, without what this panel never shows */
function readUser(value: unknown): AppUser {
  const user = objectOf(value)
  const id = textOrNull(user.id)
  if (!id) throw new AppBackendError('invalid_response')
  const metadata = objectOf(user.user_metadata)
  const app = objectOf(user.app_metadata)
  const providers = Array.isArray(app.providers)
    ? app.providers
    : [app.provider]
  return {
    id,
    email: textOrNull(user.email),
    phone: textOrNull(user.phone),
    name: textOrNull(metadata[nameKey(metadata)]),
    providers: providers.filter(
      (provider): provider is string => typeof provider === 'string'
    ),
    isAnonymous: user.is_anonymous === true,
    createdAt: textOrNull(user.created_at),
    lastSignInAt: textOrNull(user.last_sign_in_at),
    emailConfirmedAt: textOrNull(user.email_confirmed_at),
    bannedUntil: textOrNull(user.banned_until),
  }
}

/** One account as `admin_list_users` answers it */
function readListedUser(row: PlainObject): AppUser {
  const id = textOrNull(row.id)
  if (!id) throw new AppBackendError('invalid_response')
  const provider = textOrNull(row.provider)
  return {
    id,
    email: textOrNull(row.email),
    phone: null,
    name: textOrNull(row.display_name),
    providers: provider ? [provider] : [],
    isAnonymous: false,
    createdAt: textOrNull(row.created_at),
    lastSignInAt: textOrNull(row.last_sign_in_at),
    emailConfirmedAt: textOrNull(row.email_confirmed_at),
    bannedUntil: textOrNull(row.banned_until),
  }
}

export interface UsersPage {
  users: AppUser[]
  total: number
  /** False when the app offers no search by name, so only emails were looked at */
  searchedNames: boolean
}

async function listFromAuth(
  backend: AppBackend,
  page: number,
  perPage: number,
  filter?: string
): Promise<Omit<UsersPage, 'searchedNames'>> {
  const { data, headers } = await appFetch(backend, USERS, {
    query: {
      page: String(page),
      per_page: String(perPage),
      ...(filter ? { filter } : {}),
    },
  })
  const { users } = objectOf(data)
  if (!Array.isArray(users)) throw new AppBackendError('invalid_response')
  const total = Number(headers.get('x-total-count') ?? Number.NaN)
  return {
    users: users.map(readUser),
    total: Number.isSafeInteger(total) ? total : users.length,
  }
}

async function listFromFunction(
  backend: AppBackend,
  page: number,
  term: string
): Promise<Omit<UsersPage, 'searchedNames'>> {
  const ask = async (limit: number, offset: number): Promise<PlainObject[]> => {
    const rows = await appFunction(backend, LIST_USERS_FUNCTION, {
      p_search: term,
      p_limit: limit,
      p_offset: offset,
    })
    if (!Array.isArray(rows) || !rows.every(isPlainObject)) {
      throw new AppBackendError('invalid_response')
    }
    return rows
  }
  const rows = await ask(USERS_PER_PAGE, (page - 1) * USERS_PER_PAGE)
  // The total comes with each row, and a page past the end has none
  const [counted] = rows.length > 0 || page === 1 ? rows : await ask(1, 0)
  return {
    users: rows.map(readListedUser),
    total: Number(counted?.total_count ?? 0),
  }
}

async function findById(backend: AppBackend, id: string): Promise<AppUser[]> {
  try {
    return [await getAppUser(backend, id)]
  } catch (error) {
    if (isAppBackendError(error) && error.code === 'not_found') return []
    throw error
  }
}

/**
 * One page of accounts, newest first. The Auth server itself searches emails only, so
 * names need a function in the app's database; without it the answer says what was left
 * out.
 */
export async function listAppUsers(
  backend: AppBackend,
  { page, search }: { page: number; search: string }
): Promise<UsersPage> {
  if (search === '') {
    const found = await listFromAuth(backend, page, USERS_PER_PAGE)
    return { ...found, searchedNames: true }
  }
  if (isUuid(search)) {
    const users = page === 1 ? await findById(backend, search) : []
    return { users, total: users.length, searchedNames: true }
  }
  try {
    const found = await listFromFunction(backend, page, search)
    return { ...found, searchedNames: true }
  } catch (error) {
    if (!isAppBackendError(error) || error.code !== 'missing_backend')
      throw error
  }
  // Emails are stored in lower case, and the Auth server compares them as they are
  const found = await listFromAuth(
    backend,
    page,
    USERS_PER_PAGE,
    search.toLowerCase()
  )
  return { ...found, searchedNames: false }
}

const MAX_MATCHES = 50

/** The accounts an email, or a part of one, names: to search tables that keep only ids */
export async function findUserIds(
  backend: AppBackend,
  email: string
): Promise<string[]> {
  const { users } = await listFromAuth(
    backend,
    1,
    MAX_MATCHES,
    email.toLowerCase()
  )
  return users.map(({ id }) => id)
}

async function readAuthUser(
  backend: AppBackend,
  id: string
): Promise<PlainObject> {
  if (!isUuid(id)) throw new AppBackendError('not_found')
  const { data } = await appFetch(backend, `${USERS}/${id}`)
  return objectOf(data)
}

export async function getAppUser(
  backend: AppBackend,
  id: string
): Promise<AppUser> {
  return readUser(await readAuthUser(backend, id))
}

export async function createAppUser(
  backend: AppBackend,
  input: {
    email: string
    password: string
    name: string
    emailConfirmed: boolean
  }
): Promise<AppUser> {
  const { data } = await appFetch(backend, USERS, {
    method: 'POST',
    body: {
      email: input.email,
      password: input.password,
      email_confirm: input.emailConfirmed,
      user_metadata: input.name ? { [NAME_KEYS[0]]: input.name } : {},
    },
  })
  return readUser(data)
}

async function putUser(
  backend: AppBackend,
  id: string,
  body: PlainObject
): Promise<AppUser> {
  const { data } = await appFetch(backend, `${USERS}/${id}`, {
    method: 'PUT',
    body,
  })
  return readUser(data)
}

export interface AppUserChange {
  before: AppUser
  after: AppUser
}

/** Changes what is given. A new password also signs the person out everywhere */
export async function updateAppUser(
  backend: AppBackend,
  id: string,
  changes: {
    email?: string
    password?: string
    name?: string
    confirmEmail?: true
  }
): Promise<AppUserChange> {
  const stored = await readAuthUser(backend, id)
  const before = readUser(stored)
  const metadata = objectOf(stored.user_metadata)
  const after = await putUser(backend, before.id, {
    ...(changes.email === undefined ? {} : { email: changes.email }),
    ...(changes.password === undefined ? {} : { password: changes.password }),
    // The server merges this into what is there, and null takes a key away
    ...(changes.name === undefined
      ? {}
      : { user_metadata: { [nameKey(metadata)]: changes.name || null } }),
    ...(changes.confirmEmail ? { email_confirm: true } : {}),
  })
  return { before, after }
}

/** Ends every session of a person. How many there were */
export async function revokeSessions(
  backend: AppBackend,
  id: string
): Promise<number> {
  const count = await appFunction(backend, REVOKE_SESSIONS_FUNCTION, {
    p_user: id,
  })
  return typeof count === 'number' ? count : 0
}

/** 100 years: the Auth server has no "forever" */
const FOREVER = '876000h'

/**
 * Locks an account. That alone stops the next refresh, not a session someone already
 * has, so those are ended too where the app's database offers the function.
 */
export async function banAppUser(
  backend: AppBackend,
  id: string
): Promise<AppUserChange & { sessionsEnded: number | null }> {
  const before = await getAppUser(backend, id)
  const after = await putUser(backend, before.id, { ban_duration: FOREVER })
  let sessionsEnded: number | null = null
  try {
    sessionsEnded = await revokeSessions(backend, before.id)
  } catch (error) {
    if (!isAppBackendError(error)) throw error
  }
  return { before, after, sessionsEnded }
}

export async function unbanAppUser(
  backend: AppBackend,
  id: string
): Promise<AppUserChange> {
  const before = await getAppUser(backend, id)
  const after = await putUser(backend, before.id, { ban_duration: 'none' })
  return { before, after }
}

/** Deletes an account for good, along with every row that hangs on it */
export async function deleteAppUser(
  backend: AppBackend,
  id: string
): Promise<AppUser> {
  const user = await getAppUser(backend, id)
  await appFetch(backend, `${USERS}/${user.id}`, {
    method: 'DELETE',
    body: { should_soft_delete: false },
  })
  return user
}
