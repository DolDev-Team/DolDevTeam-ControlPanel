import 'server-only'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import {
  contentTypeOf,
  essenceOf,
  RUNNABLE_MESSAGE,
  safeFileName,
} from '~/lib/files'
import type { NewFile, ProjectFile, UploadStart } from '~/lib/files'
import { PLATFORMS } from '~/lib/platforms'
import { files as filesModule } from '~/modules/files/manifest'
import { isDbError } from './db/errors'
import type { Database } from './db/types'
import { getServerEnv, getSupabaseConnection } from './env'
import { createFile, deleteFile, hasFileAt } from './repositories/files'
import type { FileRecord } from './repositories/files'
import type { Project } from './repositories/projects'
import { RepositoryError, notFound } from './repositories/shared'
import type { Actor } from './repositories/shared'
import {
  FILES_BUCKET,
  deleteObjects,
  findObject,
  publicUrl,
  signUpload,
} from './storage'

/**
 * Files go from the browser straight to Supabase Storage, as a server function takes
 * only a few megabytes. The panel says where before, and looks at what arrived after:
 * a file exists once its row does, so an upload that stopped halfway never shows.
 */

/** Short enough that a deleted file soon stops being served from a copy */
const FILE_MAX_AGE = 3600
const FOLDER_BYTES = 12

const TICKET_LABEL = 'dol-control-panel-file-v1'
/** Two gigabytes over a slow line take hours */
const TICKET_HOURS = 12

const ticketSchema = z.object({
  projectId: z.string(),
  operatorId: z.string(),
  path: z.string(),
  name: z.string(),
  contentType: z.string(),
  size: z.number(),
  platform: z.enum(PLATFORMS).nullable(),
  version: z.string().nullable(),
  note: z.string().nullable(),
  expiresAt: z.number(),
})

/** What was allowed when the upload began. Only this server can write one */
export type UploadTicket = z.output<typeof ticketSchema>

type Holder = Pick<UploadTicket, 'projectId' | 'operatorId'>

/** Signs with a key made from the Secret key, which never leaves the server */
function signatureOf(payload: string): Buffer {
  return createHmac('sha256', getSupabaseConnection(getServerEnv()).key)
    .update(`${TICKET_LABEL}:${payload}`)
    .digest()
}

export function signTicket(ticket: UploadTicket): string {
  const payload = Buffer.from(JSON.stringify(ticket)).toString('base64url')
  return `${payload}.${signatureOf(payload).toString('base64url')}`
}

/**
 * The ticket, if this server wrote it for this person and this project and it is still
 * good. Every other one gets the same answer.
 */
export function readTicket(
  text: string,
  { projectId, operatorId }: Holder,
  now: number = Date.now()
): UploadTicket {
  const refusal = () =>
    new RepositoryError(
      'invalid',
      'Lượt tải lên này không còn dùng được. Hãy tải tệp lên lại.'
    )
  const [payload, signature, ...rest] = text.split('.')
  if (!payload || !signature || rest.length > 0) throw refusal()
  const given = Buffer.from(signature, 'base64url')
  const wanted = signatureOf(payload)
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    throw refusal()
  }
  const ticket = ticketSchema.safeParse(
    JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  )
  if (
    !ticket.success ||
    ticket.data.projectId !== projectId ||
    ticket.data.operatorId !== operatorId ||
    ticket.data.expiresAt <= now
  ) {
    throw refusal()
  }
  return ticket.data
}

/** The store is there only while the project has the module on */
export function assertFilesOn({ modules }: Pick<Project, 'modules'>): void {
  if (!modules.includes(filesModule.id)) throw notFound()
}

/** A file as the browser sees it */
export function toProjectFile({
  projectId: _projectId,
  path,
  ...file
}: FileRecord): ProjectFile {
  return { ...file, url: publicUrl(FILES_BUCKET, path) }
}

/** Gives an address for one new file, and the ticket that later claims it */
export async function startUpload(
  project: Pick<Project, 'id' | 'slug'>,
  { type, ...file }: NewFile,
  actor: Pick<Actor, 'id'>
): Promise<UploadStart> {
  const contentType = contentTypeOf(file.name, type)
  if (!contentType) {
    throw new RepositoryError('invalid', RUNNABLE_MESSAGE, {
      fieldErrors: { name: [RUNNABLE_MESSAGE] },
    })
  }
  const folder = randomBytes(FOLDER_BYTES).toString('hex')
  const path = `${project.slug}/${folder}/${safeFileName(file.name)}`
  return {
    uploadUrl: await signUpload(FILES_BUCKET, path),
    contentType,
    maxAge: FILE_MAX_AGE,
    ticket: signTicket({
      ...file,
      projectId: project.id,
      operatorId: actor.id,
      path,
      contentType,
      expiresAt: Date.now() + TICKET_HOURS * 3_600_000,
    }),
  }
}

const alreadyAdded = () =>
  new RepositoryError('in_use', 'Tệp này đã có trong kho rồi')

/**
 * Adds the file a ticket names, after looking at what Storage really holds. A ticket
 * works once: the path is unique, and a second file never gets the same one.
 */
export async function finishUpload(
  db: Database,
  ticket: UploadTicket,
  actor: Actor
): Promise<FileRecord> {
  const { projectId, path, name, contentType, size, platform, version, note } =
    ticket
  if (await hasFileAt(db, path)) throw alreadyAdded()
  const stored = await findObject(FILES_BUCKET, path)
  if (!stored) {
    throw new RepositoryError(
      'invalid',
      'Chưa thấy tệp này trên Supabase Storage. Hãy tải lên lại.'
    )
  }
  if (
    stored.size !== size ||
    essenceOf(stored.contentType) !== essenceOf(contentType)
  ) {
    await deleteObjects(FILES_BUCKET, [path])
    throw new RepositoryError(
      'invalid',
      'Tệp nhận được không giống tệp đã chọn, nên đã bị bỏ. Hãy tải lên lại.'
    )
  }
  try {
    return await createFile(
      db,
      projectId,
      { path, name, contentType, size, platform, version, note },
      actor
    )
  } catch (error) {
    // The same ticket twice at one moment: the other request was first
    if (isDbError(error) && error.code === 'unique_violation') {
      throw alreadyAdded()
    }
    throw error
  }
}

/** The bytes go first: if Storage does not answer, the row stays to try again with */
export async function removeFile(
  db: Database,
  file: FileRecord
): Promise<void> {
  await deleteObjects(FILES_BUCKET, [file.path])
  await deleteFile(db, file)
}
