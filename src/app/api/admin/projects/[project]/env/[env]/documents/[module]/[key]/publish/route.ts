import { publishSchema } from '~/lib/document-schema'
import { deliverDocument } from '~/server/delivery'
import { documentRoute } from '~/server/documents-route'
import { getDocument, publishDraft } from '~/server/repositories/documents'

export const dynamic = 'force-dynamic'

/** Makes the stored draft the version apps get */
export const POST = documentRoute(
  { action: 'publish', schema: publishSchema },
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
    const published = current.published ?? definition.empty
    requireCovers([[published, current.draft]])
    requireGuard(published, current.draft)
    await confirmProtected(body.currentPassword)
    const state = await publishDraft(db, address, current, {
      actor: admin,
      expectedUpdatedAt: body.expectedUpdatedAt,
      note: body.note,
    })
    await auditDocument({
      action: 'document.publish',
      before: { number: current.publishedNumber },
      after: {
        number: state.publishedNumber,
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
