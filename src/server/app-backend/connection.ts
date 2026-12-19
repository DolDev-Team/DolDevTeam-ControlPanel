import 'server-only'
import type { Database } from '../db/types'
import { listConnectors, readConnectorSecret } from '../repositories/connectors'
import type { Connector } from '../repositories/connectors'
import { AppBackendError, appBackend, isAppBackendError } from './client'
import type { AppBackend } from './client'

/** The connector type that holds an app's Supabase project */
const SUPABASE = 'supabase'

/**
 * The connection of a type that an environment uses: one made for it alone comes before
 * one shared by every environment, and the oldest of equals wins, so adding another
 * changes nothing. One of another environment is never borrowed: Staging must not reach
 * Production's users by accident.
 */
export function pickConnector(
  connectors: Connector[],
  type: string,
  environmentId: string
): Connector | undefined {
  const rows = connectors.filter((row) => row.type === type)
  return (
    rows.find((row) => row.environmentId === environmentId) ??
    rows.find((row) => row.environmentId === null)
  )
}

/** The same, for an app's own Supabase project. Without a key it is no use */
export function pickAppConnector(
  connectors: Connector[],
  environmentId: string
): Connector | undefined {
  const usable = connectors.filter(({ secretHint }) => secretHint !== null)
  return pickConnector(usable, SUPABASE, environmentId)
}

export interface OpenAppBackend extends AppBackend {
  connector: Connector
}

/** The app's Supabase project as this environment reaches it */
export async function openAppBackend(
  db: Database,
  projectId: string,
  environmentId: string
): Promise<OpenAppBackend> {
  const connector = pickAppConnector(
    await listConnectors(db, projectId),
    environmentId
  )
  if (!connector) throw new AppBackendError('not_configured')
  const key = await readConnectorSecret(db, connector.id)
  if (key === null) throw new AppBackendError('secret_unreadable')
  return { ...appBackend(connector.config.url ?? '', key), connector }
}

export interface AppProblem {
  code: string
  message: string
}

export type Attempt<T> =
  | { value: T; problem: null }
  | { value: null; problem: AppProblem }

/** For pages: an app that does not answer is something to say, not a broken page */
export async function attempt<T>(work: Promise<T>): Promise<Attempt<T>> {
  try {
    return { value: await work, problem: null }
  } catch (error) {
    if (!isAppBackendError(error)) throw error
    return {
      value: null,
      problem: { code: error.code, message: error.message },
    }
  }
}
