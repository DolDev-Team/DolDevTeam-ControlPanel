import { restoreSchema } from '~/lib/document-schema'
import { deliverDocument } from '~/server/delivery'
import { documentRoute } from '~/server/documents-route'
import { notFoundError } from '~/server/http'
import {
  findRevision,
  getDocument,
  restoreRevision,
} from '~/server/repositories/documents'

export const dynamic = 'force-dynamic'

/**
 * Publishes an old version again, as a new one. It also replaces the draft, so the
 * platforms checked are those that change for apps and those whose draft is lost.
 */
export const POST = documentRoute(
  { action: 'publish', schema: restoreSchema },
  async ({
    body,
    db,
    admin,
    project,
    environment,
    address,
    definition,
    requireCovers,
    requireGuard,
    confirmProtected,
    auditDocument,
  }) => {
    const current = await getDocument(db, address)
    if (!current.id) throw notFoundError()
    const revision = await findRevision(db, current.id, body.number)
    const value = definition.read(revision.value)
    const published = current.published ?? definition.empty
    requireCovers([
      [published, value],
      [current.draft, value],
    ])
    requireGuard(published, value)
    await confirmProtected(body.currentPassword)
    const state = await restoreRevision(db, address, current.id, revision, {
      actor: admin,
      expectedUpdatedAt: body.expectedUpdatedAt,
      note: body.note,
    })
    await auditDocument({
      action: 'document.restore',
      before: { number: current.publishedNumber },
      after: {
        number: state.publishedNumber,
        restoredFrom: revision.number,
        note: body.note || null,
        changes: definition.changes(published, state.published),
      },
    })
    return {
      ...state,
      delivery: await deliverDocument(db, project, environment, definition),
    }
  }
)
