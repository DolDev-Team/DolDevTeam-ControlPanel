import { randomBytes } from 'node:crypto'
import { NextRequest } from 'next/server'
import { startEmulator } from '../../scripts/supabase-emulator'
import type { SupabaseEmulator } from '../../scripts/supabase-emulator'
import type { AssignmentInput } from '~/lib/auth-schema'
import { DEFAULT_ENVIRONMENTS } from '~/lib/project-schema'
import { hashPassword } from '~/server/auth/password'
import { createSessionToken, sessionCookie } from '~/server/auth/session'
import { getDb } from '~/server/db'
import type { Database } from '~/server/db'
import { getServerEnv } from '~/server/env'
import { createOperator } from '~/server/repositories/operators'
import type { Operator } from '~/server/repositories/operators'
import { createProject } from '~/server/repositories/projects'
import type { Project } from '~/server/repositories/projects'
import { setAssignments } from '~/server/repositories/roles'
import { clearPanelStatusCache } from '~/server/status'

/** The whole panel against the emulator: real routes, real SQL, real sessions */

export const PASSWORD = 'mot cau dai de nho 42'
const ORIGIN = 'http://localhost:3000'

export interface Panel {
  emulator: SupabaseEmulator
  db: Database
  reset(): Promise<void>
  stop(): Promise<void>
}

export async function startPanel(): Promise<Panel> {
  const emulator = await startEmulator()
  Object.assign(getServerEnv(), {
    SUPABASE_URL: emulator.url,
    SUPABASE_SECRET_KEY: emulator.key,
    APP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  })
  return {
    emulator,
    db: await getDb(),
    async reset() {
      clearPanelStatusCache()
      await emulator.reset()
    },
    async stop() {
      for (const name of [
        'SUPABASE_URL',
        'SUPABASE_SECRET_KEY',
        'APP_ENCRYPTION_KEY',
      ]) {
        delete getServerEnv()[name]
      }
      await emulator.stop()
    },
  }
}

export interface Person extends Operator {
  cookie: string
}

/** scrypt is slow on purpose, so every test person shares one hash */
let passwordHash: Promise<string> | undefined

export async function addPerson(
  db: Database,
  name: string,
  options: { isOwner?: boolean; assignments?: AssignmentInput[] } = {}
): Promise<Person> {
  passwordHash ??= hashPassword(PASSWORD)
  const operator = await createOperator(db, {
    email: `${name}@example.com`,
    name,
    isOwner: options.isOwner ?? false,
    passwordHash: await passwordHash,
    mustChangePassword: false,
  })
  await setAssignments(db, operator.id, options.assignments ?? [], operator)
  const cookie = sessionCookie(createSessionToken(operator))
  return { ...operator, cookie: `${cookie.name}=${cookie.value}` }
}

export function addProject(
  db: Database,
  actor: Operator,
  slug = 'dol-share',
  modules = ['remote-config']
): Promise<Project> {
  return createProject(
    db,
    {
      name: 'Dol Share',
      slug,
      platforms: [{ platform: 'ios' }, { platform: 'windows' }],
      environments: DEFAULT_ENVIRONMENTS,
      modules,
    },
    actor
  )
}

type Handler = (
  request: NextRequest,
  context?: { params: Promise<Record<string, string>> }
) => Promise<Response>

export interface Answer {
  status: number
  headers: Headers
  data: any
  error?: {
    code: string
    message: string
    fieldErrors?: Record<string, string[]>
    details?: Record<string, unknown>
  }
}

/** Calls a route the way a browser on this origin would */
export async function call(
  handler: Handler,
  {
    method = 'GET',
    person,
    params = {},
    body,
    headers = {},
  }: {
    method?: string
    person?: Pick<Person, 'cookie'>
    params?: Record<string, string>
    body?: unknown
    headers?: Record<string, string>
  } = {}
): Promise<Answer> {
  const request = new NextRequest(`${ORIGIN}/api/admin/test`, {
    method,
    headers: {
      host: 'localhost:3000',
      ...(method === 'GET' ? {} : { origin: ORIGIN }),
      ...(person ? { cookie: person.cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const response = await handler(request, { params: Promise.resolve(params) })
  const json = (await response.json()) as Partial<Answer>
  return {
    status: response.status,
    headers: response.headers,
    data: json.data,
    error: json.error,
  }
}
