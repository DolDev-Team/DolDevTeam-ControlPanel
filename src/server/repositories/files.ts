import 'server-only'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { FileDetails } from '~/lib/files'
import { PLATFORMS } from '~/lib/platforms'
import type { Database, Row } from '../db/types'
import { notFound, parseRows } from './shared'
import type { Actor } from './shared'

export const FILES_PER_PAGE = 50

const fileRow = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  /** Where it is in the bucket */
  path: z.string().min(1),
  name: z.string(),
  contentType: z.string(),
  size: z.number(),
  platform: z.enum(PLATFORMS).nullable(),
  version: z.string().nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
  createdBy: z.string().nullable(),
})

export type FileRecord = z.output<typeof fileRow>

function parseFile(row: Row) {
  return fileRow.safeParse({
    id: row.id,
    projectId: row.project_id,
    path: row.path,
    name: row.name,
    contentType: row.content_type,
    size: row.size_bytes,
    platform: row.platform,
    version: row.version,
    note: row.note,
    createdAt: row.created_at,
    createdBy: row.created_by,
  })
}

/** One page of a project's files, newest first, and how many there are in all */
export async function listFiles(
  db: Database,
  projectId: string,
  page = 1
): Promise<{ files: FileRecord[]; total: number }> {
  const where = { project_id: projectId }
  const [rows, total] = await Promise.all([
    db.select('files', {
      where,
      // The id settles files of the same moment, so no page repeats one
      orderBy: [
        { column: 'created_at', ascending: false },
        { column: 'id', ascending: true },
      ],
      limit: FILES_PER_PAGE,
      offset: (page - 1) * FILES_PER_PAGE,
    }),
    db.count('files', where),
  ])
  return { files: parseRows('files', rows, parseFile).rows, total }
}

/** A file of this project. One of another project does not exist here */
export async function findFile(
  db: Database,
  projectId: string,
  id: string
): Promise<FileRecord> {
  const rows = await db.select('files', {
    where: { id, project_id: projectId },
    limit: 1,
  })
  const [file] = parseRows('files', rows, parseFile).rows
  if (!file) throw notFound()
  return file
}

/** Whether a stored object already belongs to a file */
export async function hasFileAt(db: Database, path: string): Promise<boolean> {
  return (await db.count('files', { path })) > 0
}

export interface FileInput extends FileDetails {
  path: string
  name: string
  contentType: string
  size: number
}

export async function createFile(
  db: Database,
  projectId: string,
  input: FileInput,
  actor: Actor
): Promise<FileRecord> {
  const [row] = await db.insert('files', [
    {
      id: randomUUID(),
      project_id: projectId,
      path: input.path,
      name: input.name,
      content_type: input.contentType,
      size_bytes: input.size,
      platform: input.platform,
      version: input.version,
      note: input.note,
      created_at: new Date().toISOString(),
      created_by: actor.name,
    },
  ])
  return fileRow.parse(parseFile(row).data)
}

/** Changes what is written about a file. The bytes never change */
export async function updateFile(
  db: Database,
  file: Pick<FileRecord, 'id' | 'projectId'>,
  { platform, version, note }: FileDetails
): Promise<FileRecord> {
  const [row] = await db.update(
    'files',
    { id: file.id, project_id: file.projectId },
    { platform, version, note }
  )
  if (!row) throw notFound()
  return fileRow.parse(parseFile(row).data)
}

export async function deleteFile(
  db: Database,
  file: Pick<FileRecord, 'id' | 'projectId'>
): Promise<void> {
  await db.delete('files', { id: file.id, project_id: file.projectId })
}
