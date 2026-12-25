import 'server-only'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { keepUnknown, tabFields } from '~/lib/content-fields'
import type { ContentObject } from '~/lib/content-fields'
import { stableJson } from '~/lib/objects'
import type { DocumentDef } from '~/modules/types'
import { isDbError } from '../db/errors'
import type { Database, Row } from '../db/types'
import {
  RepositoryError,
  conflict,
  conflictOrMissing,
  nextTimestamp,
  notFound,
  parseRows,
} from './shared'
import type { Actor } from './shared'

/** Which document: one per environment, module and key */
export interface DocumentAddress {
  projectId: string
  environmentId: string
  module: string
  definition: DocumentDef
}

export interface DocumentState {
  id: string | null
  draft: unknown
  /** null until the first publish */
  published: unknown
  publishedNumber: number
  publishedAt: string | null
  publishedBy: string | null
  updatedAt: string | null
  updatedBy: string | null
  /** The draft differs from what apps get */
  hasChanges: boolean
  /** So do parts of it that no form here shows, which are published along with the rest */
  hasHiddenChanges: boolean
}

const documentRow = z.object({
  id: z.string().min(1),
  projectId: z.string(),
  environmentId: z.string(),
  module: z.string(),
  key: z.string(),
  draft: z.unknown(),
  published: z.unknown(),
  publishedNumber: z.number().int(),
  publishedAt: z.string().nullable(),
  publishedBy: z.string().nullable(),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
})

type StoredDocument = z.output<typeof documentRow>

function parseDocument(row: Row) {
  return documentRow.safeParse({
    id: row.id,
    projectId: row.project_id,
    environmentId: row.environment_id,
    module: row.module,
    key: row.key,
    draft: row.draft,
    published: row.published_value,
    publishedNumber: row.published_number,
    publishedAt: row.published_at,
    publishedBy: row.published_by,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  })
}

/** The stored row as the rest of the code reads it, through the definition */
function toState(
  definition: DocumentDef,
  row: StoredDocument | null
): DocumentState {
  if (!row) {
    return {
      id: null,
      draft: definition.empty,
      published: null,
      publishedNumber: 0,
      publishedAt: null,
      publishedBy: null,
      updatedAt: null,
      updatedBy: null,
      hasChanges: false,
      hasHiddenChanges: false,
    }
  }
  const draft = definition.read(row.draft)
  const published =
    row.publishedNumber > 0 ? definition.read(row.published) : null
  return {
    id: row.id,
    draft,
    published,
    publishedNumber: row.publishedNumber,
    publishedAt: row.publishedAt,
    publishedBy: row.publishedBy,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
    hasChanges: stableJson(draft) !== stableJson(published ?? definition.empty),
    // The same draft with what each side holds beyond it, so only that can differ
    hasHiddenChanges:
      stableJson(withUnknown(definition, draft, row.draft)) !==
      stableJson(withUnknown(definition, draft, row.published)),
  }
}

/**
 * A value on its way to the database or the public file, with what `stored` holds and
 * this code does not declare put back: the website's own admin edits the same documents
 * and knows more of them. `live` is what is published, and only gives fields that are
 * missing altogether, for drafts that lost some before this was done.
 *
 * Settings per platform, and what only this panel reads, have no other editor.
 */
function withUnknown(
  { tabs, isInternal }: DocumentDef,
  value: unknown,
  stored: unknown,
  live?: unknown
): unknown {
  if (!tabs || isInternal) return value
  const fields = tabFields(tabs)
  const kept = keepUnknown(fields, stored, value as ContentObject)
  return keepUnknown(fields, live, kept, { fields: true, options: false })
}

async function findRow(
  db: Database,
  { environmentId, module, definition }: DocumentAddress
): Promise<StoredDocument | null> {
  const rows = await db.select('documents', {
    where: { environment_id: environmentId, module, key: definition.key },
    limit: 1,
  })
  return parseRows('documents', rows, parseDocument).rows[0] ?? null
}

/** A document nobody has saved yet reads as its empty value */
export async function getDocument(
  db: Database,
  address: DocumentAddress
): Promise<DocumentState> {
  return toState(address.definition, await findRow(db, address))
}

export interface DocumentSummary {
  projectId: string
  environmentId: string
  module: string
  key: string
  publishedNumber: number
  publishedAt: string | null
  publishedBy: string | null
  hasChanges: boolean
}

/** Where every document stands, of one project or of all, for the overviews */
export async function listDocuments(
  db: Database,
  definitionOf: (module: string, key: string) => DocumentDef | undefined,
  projectId?: string
): Promise<DocumentSummary[]> {
  const rows = await db.select('documents', {
    where: projectId ? { project_id: projectId } : undefined,
  })
  return parseRows('documents', rows, parseDocument).rows.flatMap((row) => {
    const definition = definitionOf(row.module, row.key)
    if (!definition) return []
    const state = toState(definition, row)
    return [
      {
        projectId: row.projectId,
        environmentId: row.environmentId,
        module: row.module,
        key: row.key,
        publishedNumber: state.publishedNumber,
        publishedAt: state.publishedAt,
        publishedBy: state.publishedBy,
        hasChanges: state.hasChanges,
      },
    ]
  })
}

export interface LiveDocument {
  module: string
  key: string
  number: number
  publishedAt: string | null
  value: unknown
}

/**
 * What one environment has out in the world, or with 'draft' what it would have if
 * every draft were published now. A document nobody published is not there at all: what
 * reads it uses its own defaults. One that only this panel reads never is. One this
 * panel does not declare goes out as it is stored, in modules `mayHaveOthers` allows.
 */
export async function listLiveDocuments(
  db: Database,
  definitionOf: (module: string, key: string) => DocumentDef | undefined,
  environmentId: string,
  which: 'published' | 'draft' = 'published',
  mayHaveOthers: (module: string) => boolean = () => false
): Promise<LiveDocument[]> {
  const rows = await db.select('documents', {
    where: { environment_id: environmentId },
  })
  return parseRows('documents', rows, parseDocument).rows.flatMap((row) => {
    const definition = definitionOf(row.module, row.key)
    if (definition ? definition.isInternal : !mayHaveOthers(row.module)) {
      return []
    }
    const isDraft = which === 'draft'
    if (!isDraft && row.publishedNumber === 0) return []
    const stored = isDraft ? row.draft : row.published
    return [
      {
        module: row.module,
        key: row.key,
        number: row.publishedNumber,
        publishedAt: row.publishedAt,
        value: definition
          ? withUnknown(
              definition,
              definition.read(stored),
              stored,
              isDraft ? row.published : undefined
            )
          : stored,
      },
    ]
  })
}

/** Saves a draft. Apps see nothing of it until it is published */
export async function saveDraft(
  db: Database,
  address: DocumentAddress,
  value: unknown,
  {
    actor,
    expectedUpdatedAt,
  }: { actor: Actor; expectedUpdatedAt: string | null }
): Promise<DocumentState> {
  const { projectId, environmentId, module, definition } = address
  const where = {
    environment_id: environmentId,
    module,
    key: definition.key,
  }
  let row: Row | undefined
  if (expectedUpdatedAt === null) {
    const now = new Date().toISOString()
    try {
      ;[row] = await db.insert('documents', [
        {
          id: randomUUID(),
          project_id: projectId,
          ...where,
          draft: value,
          published_value: null,
          published_number: 0,
          published_at: null,
          published_by: null,
          created_at: now,
          updated_at: now,
          updated_by: actor.name,
        },
      ])
    } catch (error) {
      // Someone saved the first draft while this form was open
      if (isDbError(error) && error.code === 'unique_violation') {
        throw await conflictOrMissing(db, 'documents', where)
      }
      throw error
    }
  } else {
    // Should it change after this read, the condition below refuses the save
    const stored = await findRow(db, address)
    ;[row] = await db.update(
      'documents',
      { ...where, updated_at: expectedUpdatedAt },
      {
        draft: withUnknown(definition, value, stored?.draft, stored?.published),
        updated_at: nextTimestamp(expectedUpdatedAt),
        updated_by: actor.name,
      }
    )
  }
  if (!row) throw await conflictOrMissing(db, 'documents', where)
  return toState(definition, documentRow.parse(parseDocument(row).data))
}

const publishAnswer = z.discriminatedUnion('status', [
  z.object({ status: z.literal('published'), number: z.number().int() }),
  z.object({ status: z.literal('not_found') }),
  z.object({
    status: z.literal('conflict'),
    updated_at: z.string(),
    updated_by: z.string().nullable(),
  }),
])

interface PublishWrite {
  actor: Actor
  expectedUpdatedAt: string
  note?: string | null
}

/** Makes a value the published one, in one step with the revision that records it */
async function publishValue(
  db: Database,
  address: DocumentAddress,
  documentId: string,
  value: unknown,
  restoredFrom: number | null,
  { actor, expectedUpdatedAt, note }: PublishWrite
): Promise<DocumentState> {
  const answer = publishAnswer.parse(
    await db.call('publish_document', {
      document_id: documentId,
      revision_id: randomUUID(),
      expected_updated_at: expectedUpdatedAt,
      value,
      note: note || null,
      restored_from: restoredFrom,
      actor_id: actor.id,
      actor_name: actor.name,
      now: nextTimestamp(expectedUpdatedAt),
    })
  )
  if (answer.status === 'not_found') throw notFound()
  if (answer.status === 'conflict') {
    throw conflict(new Date(answer.updated_at).toISOString(), answer.updated_by)
  }
  return getDocument(db, address)
}

/** Publishes the draft as it is stored, checked once more on the way out */
export async function publishDraft(
  db: Database,
  address: DocumentAddress,
  state: DocumentState,
  write: PublishWrite
): Promise<DocumentState> {
  if (!state.id || !state.hasChanges) {
    throw new RepositoryError(
      'nothing_to_publish',
      'Bản nháp giống bản đang chạy, không có gì để xuất bản'
    )
  }
  const parsed = address.definition.schema.safeParse(state.draft)
  if (!parsed.success) {
    throw new RepositoryError(
      'invalid',
      'Bản nháp có giá trị không còn hợp lệ với quy tắc hiện tại, hãy sửa rồi lưu lại'
    )
  }
  const stored = await findRow(db, address)
  return publishValue(
    db,
    address,
    state.id,
    withUnknown(
      address.definition,
      parsed.data,
      stored?.draft,
      stored?.published
    ),
    null,
    write
  )
}

const revisionRow = z.object({
  id: z.string().min(1),
  number: z.number().int(),
  value: z.unknown(),
  note: z.string().nullable(),
  restoredFrom: z.number().int().nullable(),
  actorName: z.string().nullable(),
  createdAt: z.string(),
})

export type Revision = z.output<typeof revisionRow>

function parseRevision(row: Row) {
  return revisionRow.safeParse({
    id: row.id,
    number: row.number,
    value: row.value,
    note: row.note,
    restoredFrom: row.restored_from,
    actorName: row.actor_name,
    createdAt: row.created_at,
  })
}

/** The latest published versions, newest first */
export async function listRevisions(
  db: Database,
  documentId: string,
  limit = 50
): Promise<Revision[]> {
  const rows = await db.select('revisions', {
    where: { document_id: documentId },
    orderBy: [{ column: 'number', ascending: false }],
    limit,
  })
  return parseRows('revisions', rows, parseRevision).rows
}

export async function findRevision(
  db: Database,
  documentId: string,
  number: number
): Promise<Revision> {
  const rows = await db.select('revisions', {
    where: { document_id: documentId, number },
    limit: 1,
  })
  const [revision] = parseRows('revisions', rows, parseRevision).rows
  if (!revision) throw notFound()
  return revision
}

/**
 * Publishes an old version again, as a new one: history is never rewritten. A value
 * that today's rules refuse is not brought back, because the app would get it too.
 */
export async function restoreRevision(
  db: Database,
  address: DocumentAddress,
  documentId: string,
  revision: Revision,
  write: PublishWrite
): Promise<DocumentState> {
  const { definition } = address
  const parsed = definition.schema.safeParse(definition.read(revision.value))
  if (!parsed.success) {
    throw new RepositoryError(
      'invalid',
      'Bản này không còn hợp lệ với quy tắc hiện tại, hãy sửa tay thay vì khôi phục'
    )
  }
  const stored = await findRow(db, address)
  return publishValue(
    db,
    address,
    documentId,
    withUnknown(definition, parsed.data, revision.value, stored?.published),
    revision.number,
    write
  )
}
