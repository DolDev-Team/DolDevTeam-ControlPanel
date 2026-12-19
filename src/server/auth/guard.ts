import 'server-only'
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { cache } from 'react'
import { can } from '~/lib/permissions'
import { getDb, isDbError } from '../db'
import type { Database } from '../db'
import {
  findProject,
  listEnvironments,
  listPlatforms,
} from '../repositories/projects'
import type {
  Environment,
  Project,
  ProjectPlatform,
} from '../repositories/projects'
import { getSessionCookieName, loadSession } from './session'
import type { AdminSession } from './session'

/**
 * The guard for pages, and the only auth file that uses next/headers. A layout
 * cannot protect a page: a request can claim to have the layout already and only the
 * page runs, and even without that the page body runs first. So every
 * admin/(panel)/**\/page.tsx starts with requireAdmin or requireProject, before
 * reading any data.
 *
 * Use static `metadata` on admin pages. A generateMetadata must call it first too.
 * Route handlers do not use this: adminRoute reads the session from the request.
 *
 * The panel layout calls getCurrentAdmin() and, with nobody signed in, renders its
 * children bare. The page's guard then answers 307 with ?next=. A redirect of the
 * layout's own would win over it and lose the way back.
 */

export const LOGIN_PATH = '/admin/login'
export const ACCOUNT_PATH = '/admin/account'

type Lookup =
  | { kind: 'admin'; admin: AdminSession }
  | { kind: 'none' }
  | { kind: 'unavailable' }

/**
 * Who this request is, once per render. The cookie is read first, whatever comes
 * next, so the page can never be treated as static. With the secret missing no
 * session verifies, and the login page then shows the setup guide.
 */
const lookup = cache(async (): Promise<Lookup> => {
  const store = await cookies()
  const token = store.get(getSessionCookieName())?.value
  if (!token) return { kind: 'none' }
  try {
    const session = await loadSession(await getDb(), token)
    return session ? { kind: 'admin', admin: session.admin } : { kind: 'none' }
  } catch (error) {
    if (!isDbError(error)) throw error
    // eslint-disable-next-line no-console
    console.warn(`Admin session not checked: ${error.code}`)
    return { kind: 'unavailable' }
  }
})

/**
 * The person signed in, or null: no session, or a database that cannot say. For
 * pages that also work signed out, such as the login page. It redirects nowhere.
 */
export async function getCurrentAdmin(): Promise<AdminSession | null> {
  const result = await lookup()
  return result.kind === 'admin' ? result.admin : null
}

export interface RequireAdminOptions {
  /** This page's own path, for the way back after login */
  path: string
  /** Only an owner may open it: people and roles, system */
  ownerOnly?: boolean
}

/**
 * The first line of every guarded page. Returns the person, or never returns: no
 * session goes to the login page and back, a database that cannot answer goes to the
 * login page, which shows the status, and a page for owners is a plain 404 to anyone
 * else. Someone who must change their password goes to Tài khoản first.
 */
export async function requireAdmin({
  path,
  ownerOnly = false,
}: RequireAdminOptions): Promise<AdminSession> {
  const result = await lookup()
  if (result.kind === 'unavailable') redirect(LOGIN_PATH)
  if (result.kind === 'none') {
    redirect(`${LOGIN_PATH}?next=${encodeURIComponent(path)}`)
  }
  const { admin } = result
  if (admin.mustChangePassword && path !== ACCOUNT_PATH) redirect(ACCOUNT_PATH)
  if (ownerOnly && !admin.isOwner) notFound()
  return admin
}

export interface ProjectPage {
  admin: AdminSession
  db: Database
  project: Project
  platforms: ProjectPlatform[]
  environments: Environment[]
}

/**
 * The first line of every page under /admin/p/[project]: requireAdmin, then the
 * project, which is a 404 to anyone who may not see it or lacks `permission`.
 */
export async function requireProject({
  slug,
  path,
  permission = 'project.read',
}: {
  slug: string
  path: string
  permission?: string
}): Promise<ProjectPage> {
  const admin = await requireAdmin({ path })
  const db = await getDb()
  const project = await findProject(db, slug)
  if (
    !project ||
    !can(admin.access, 'project.read', { projectId: project.id }) ||
    !can(admin.access, permission, { projectId: project.id })
  ) {
    notFound()
  }
  const [platforms, environments] = await Promise.all([
    listPlatforms(db, project.id),
    listEnvironments(db, project.id),
  ])
  return { admin, db, project, platforms, environments }
}
