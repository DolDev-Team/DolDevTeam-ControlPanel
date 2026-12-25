import 'server-only'
import { createHmac } from 'node:crypto'
import { PUBLISHED_FORMAT } from '~/lib/delivery'
import type {
  DeliveryReport,
  DeliveryView,
  PublishedFile,
  SiteReport,
} from '~/lib/delivery'
import { stableJson } from '~/lib/objects'
import { findDocument, findModule } from '~/modules/registry'
import type { DocumentDef } from '~/modules/types'
import type { Database } from './db/types'
import { getServerEnv, getSupabaseConnection } from './env'
import { listClientKeys } from './repositories/client-keys'
import { listConnectors, readConnectorSecret } from './repositories/connectors'
import { listLiveDocuments } from './repositories/documents'
import type { Environment, Project } from './repositories/projects'
import { refreshSite, signPreviewToken, siteOrigin } from './sites'
import {
  CONFIG_BUCKET,
  FILES_BUCKET,
  MEDIA_BUCKET,
  deleteFolder,
  deleteObjects,
  listObjects,
  publicUrl,
  readObject,
  storageHint,
  uploadObject,
} from './storage'

/**
 * Publishing writes everything an environment has published into one file on Supabase
 * Storage, and that file is what apps and websites read. They keep working while this
 * panel is down, and nothing they do reaches its database.
 *
 * The database stays the truth. A file that could not be written is reported, can be
 * sent again, and never takes a release back.
 */

/** Short, so an app that reads through the CDN sees a release within a minute */
const FILE_MAX_AGE = 60
/** Two people releasing at once: whoever writes last must have read last */
const MAX_WRITES = 4

/** The key is in every copy of the app already, so it can be in an address */
function filePath(publicKey: string): string {
  return `v1/${publicKey}.json`
}

/** Where anyone who has the key reads its environment */
const addressOf = (publicKey: string) =>
  publicUrl(CONFIG_BUCKET, filePath(publicKey))

type Target = Pick<Project, 'id' | 'slug'>
type Place = Pick<Environment, 'id' | 'key'>

/** The working public keys of one environment, or of the whole project with null */
async function publicKeys(
  db: Database,
  projectId: string,
  environmentId: string | null
): Promise<string[]> {
  const keys = await listClientKeys(db, projectId)
  return keys.flatMap((key) =>
    key.publicValue &&
    !key.revokedAt &&
    (environmentId === null || key.environmentId === environmentId)
      ? [key.publicValue]
      : []
  )
}

/**
 * Whether a module may have published documents this panel does not declare, such as the
 * news the website's own admin edits. Only where every one it does declare is public:
 * elsewhere nobody could say whether an unknown one is meant for a public file.
 */
function mayHaveOthers(moduleId: string): boolean {
  const documents = (findModule(moduleId)?.documents ?? []) as DocumentDef[]
  return (
    documents.length > 0 && documents.every(({ isInternal }) => !isInternal)
  )
}

async function readDocuments(
  db: Database,
  environment: Place,
  which: 'published' | 'draft' = 'published'
): Promise<PublishedFile['documents']> {
  const documents: PublishedFile['documents'] = {}
  for (const {
    module,
    key,
    number,
    publishedAt,
    value,
  } of await listLiveDocuments(
    db,
    findDocument,
    environment.id,
    which,
    mayHaveOthers
  )) {
    documents[module] ??= {}
    documents[module][key] = { number, publishedAt, value }
  }
  return documents
}

function toFile(
  project: Target,
  environment: Place,
  documents: PublishedFile['documents']
): PublishedFile {
  return {
    format: PUBLISHED_FORMAT,
    project: project.slug,
    environment: environment.key,
    exportedAt: new Date().toISOString(),
    documents,
  }
}

async function write(path: string, file: PublishedFile): Promise<void> {
  await uploadObject(CONFIG_BUCKET, path, JSON.stringify(file), {
    contentType: 'application/json',
    maxAge: FILE_MAX_AGE,
  })
}

/** Writes the file of every public key. null when all went well, else why not */
export async function storeFiles(
  db: Database,
  project: Target,
  environment: Place
): Promise<string | null> {
  try {
    const keys = await publicKeys(db, project.id, environment.id)
    if (keys.length === 0) {
      return 'Môi trường này không còn khoá công khai nào, nên không có địa chỉ để đọc nội dung. Hãy tạo một khoá trong Cài đặt project.'
    }
    let documents = await readDocuments(db, environment)
    for (let round = 0; round < MAX_WRITES; round += 1) {
      const file = toFile(project, environment, documents)
      await Promise.all(keys.map((key) => write(filePath(key), file)))
      // Someone may have released between the read and the write
      const now = await readDocuments(db, environment)
      if (stableJson(now) === stableJson(documents)) return null
      documents = now
    }
    return null
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn(`Published file not written: ${(error as Error)?.message}`)
    return storageHint(error)
  }
}

/** The websites of a project that should hear about a release in this environment */
async function websites(db: Database, project: Target, environment: Place) {
  const connectors = await listConnectors(db, project.id)
  return connectors.filter(
    ({ type, environmentId }) =>
      type === 'website' &&
      (environmentId === null || environmentId === environment.id)
  )
}

async function refreshSites(
  db: Database,
  project: Target,
  environment: Place
): Promise<SiteReport[]> {
  const sites = await websites(db, project, environment)
  return Promise.all(
    sites.map(async (site) => ({
      name: site.name,
      ...(await refreshSite(
        site.config.url ?? '',
        await readConnectorSecret(db, site.id)
      )),
    }))
  )
}

/** Everything that follows a release. It never throws: the release has happened */
export async function deliver(
  db: Database,
  project: Target,
  environment: Place
): Promise<DeliveryReport> {
  const problem = await storeFiles(db, project, environment)
  let sites: SiteReport[] = []
  // Also without the file: a website that reads the database has the release already.
  // One that reads the file finds the old one, and is told again when it is sent again
  try {
    sites = await refreshSites(db, project, environment)
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn(`Websites not told: ${(error as Error)?.name}`)
  }
  return { stored: problem === null, problem, sites }
}

/** null where nothing left this panel: no app and no website reads that document */
export async function deliverDocument(
  db: Database,
  project: Target,
  environment: Place,
  { isInternal }: Pick<DocumentDef, 'isInternal'>
): Promise<DeliveryReport | null> {
  return isInternal ? null : deliver(db, project, environment)
}

/** Compares the file with the database, rather than trust a note about the last try */
export async function checkDelivery(
  db: Database,
  project: Target,
  environment: Place
): Promise<DeliveryView> {
  const keys = await publicKeys(db, project.id, environment.id)
  if (keys.length === 0) return { state: 'no_key', addresses: [] }
  const addresses = keys.map(addressOf)
  try {
    const [documents, files] = await Promise.all([
      readDocuments(db, environment),
      Promise.all(keys.map((key) => readObject(CONFIG_BUCKET, filePath(key)))),
    ])
    if (files.some((file) => file === null)) {
      return { state: 'missing', addresses }
    }
    const wanted = stableJson(documents)
    const isCurrent = files.every((file) => {
      try {
        const stored = JSON.parse(file ?? '') as PublishedFile
        return stableJson(stored.documents) === wanted
      } catch {
        return false
      }
    })
    return { state: isCurrent ? 'current' : 'behind', addresses }
  } catch {
    return { state: 'unknown', addresses }
  }
}

/** The addresses a website may read: of its own environment, or of any */
export async function contentAddresses(
  db: Database,
  {
    projectId,
    environmentId,
  }: { projectId: string; environmentId: string | null }
): Promise<string[]> {
  return (await publicKeys(db, projectId, environmentId)).map(addressOf)
}

/** A cleanup nobody waits for: a file left behind is not worth an error */
async function quietly(work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn(`Storage cleanup failed: ${(error as Error)?.message}`)
  }
}

const PREVIEW_LABEL = 'dol-control-panel-preview-v1'

/**
 * One file per environment, rewritten by each preview. Its name cannot be guessed, as
 * it comes from the Secret key, and it holds only what a website shows.
 */
function previewName(environment: Pick<Environment, 'id'>): string {
  return createHmac('sha256', getSupabaseConnection(getServerEnv()).key)
    .update(`${PREVIEW_LABEL}:${environment.id}`)
    .digest('hex')
    .slice(0, 48)
}

const previewPath = (environment: Pick<Environment, 'id'>) =>
  `preview/${previewName(environment)}.json`

interface Withdrawn {
  /** Public values; a server key has none */
  keys: (string | null)[]
  /** Environments that are gone, with the last preview of each */
  environments?: Pick<Environment, 'id'>[]
}

/** Takes files away: whoever still has one of these keys reads nothing */
export function withdraw({
  keys,
  environments = [],
}: Withdrawn): Promise<void> {
  return quietly(() =>
    deleteObjects(CONFIG_BUCKET, [
      ...keys.flatMap((key) => (key ? [filePath(key)] : [])),
      ...environments.map(previewPath),
    ])
  )
}

/** Removes everything a project kept on Storage, with the project itself */
export async function removeProjectFiles(
  project: Target,
  withdrawn: Withdrawn
): Promise<void> {
  await withdraw(withdrawn)
  await quietly(async () => {
    const images = await listObjects(MEDIA_BUCKET, project.slug)
    await deleteObjects(
      MEDIA_BUCKET,
      images.map(({ name }) => `${project.slug}/${name}`)
    )
  })
  // Also uploads that were never finished, which no row knows of
  await quietly(() => deleteFolder(FILES_BUCKET, project.slug))
}

export interface PreviewLink {
  name: string
  url: string
}

/** Writes the drafts of one module, and gives the address that shows them */
export async function preparePreview(
  db: Database,
  project: Target,
  environment: Place,
  { module, path }: { module: string; path: string }
): Promise<PreviewLink[]> {
  const sites = await websites(db, project, environment)
  const ready = (
    await Promise.all(
      sites.map(async (site) => ({
        name: site.name,
        origin: siteOrigin(site.config.url ?? ''),
        secret: await readConnectorSecret(db, site.id),
      }))
    )
  ).flatMap(({ name, origin, secret }) =>
    origin && secret ? [{ name, origin, secret }] : []
  )
  if (ready.length === 0) return []
  const drafts = await readDocuments(db, environment, 'draft')
  await write(
    previewPath(environment),
    toFile(project, environment, { [module]: drafts[module] ?? {} })
  )
  return ready.map(({ name, origin, secret }) => {
    const url = new URL('/api/preview', origin)
    url.searchParams.set(
      'token',
      signPreviewToken(previewName(environment), secret)
    )
    url.searchParams.set('path', path)
    return { name, url: url.href }
  })
}
