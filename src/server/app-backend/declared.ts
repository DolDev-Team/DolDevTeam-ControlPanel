import 'server-only'
import type { AppConfig } from '~/lib/app-config'
import type { AppTable } from '~/lib/app-tables'
import {
  appData,
  readTables,
  tablesDocument,
} from '~/modules/app-data/manifest'
import {
  customConfig,
  readConfigs,
  schemasDocument,
} from '~/modules/custom-config/manifest'
import type { DocumentDef } from '~/modules/types'
import type { Database } from '../db/types'
import { getDocument } from '../repositories/documents'

/**
 * What a project declared about its app, as published. A draft is only a proposal:
 * nothing can be opened or changed through one.
 */

interface Place {
  projectId: string
  environmentId: string
}

async function publishedValue(
  db: Database,
  place: Place,
  module: string,
  definition: unknown
): Promise<unknown> {
  const { published } = await getDocument(db, {
    ...place,
    module,
    definition: definition as DocumentDef,
  })
  return published
}

/** The tables this person may open. Ones for owners do not exist for anyone else */
export async function declaredTables(
  db: Database,
  place: Place,
  person: { isOwner: boolean }
): Promise<AppTable[]> {
  const value = await publishedValue(db, place, appData.id, tablesDocument)
  return readTables(value).filter(
    ({ ownerOnly }) => !ownerOnly || person.isOwner
  )
}

export async function declaredConfigs(
  db: Database,
  place: Place
): Promise<AppConfig[]> {
  return readConfigs(
    await publishedValue(db, place, customConfig.id, schemasDocument)
  )
}
