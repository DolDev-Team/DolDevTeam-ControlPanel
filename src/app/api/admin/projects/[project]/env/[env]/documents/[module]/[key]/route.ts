import { saveDraftSchema } from '~/lib/document-schema'
import { documentRoute } from '~/server/documents-route'
import { getDocument, saveDraft } from '~/server/repositories/documents'

export const dynamic = 'force-dynamic'

export const GET = documentRoute({ action: 'read' }, ({ db, address }) =>
  getDocument(db, address)
)

/** Saves the draft. Nothing reaches an app until it is published */
export const PUT = documentRoute(
  { action: 'write', schema: saveDraftSchema },
  async ({
    body,
    db,
    admin,
    address,
    definition,
    requireCovers,
    requireGuard,
    auditDocument,
  }) => {
    const value = definition.schema.parse(body.value, { path: ['value'] })
    const current = await getDocument(db, address)
    requireCovers([[current.draft, value]])
    requireGuard(current.published, value)
    const state = await saveDraft(db, address, value, {
      actor: admin,
      expectedUpdatedAt: body.expectedUpdatedAt,
    })
    await auditDocument({
      action: 'document.save',
      after: definition.changes(current.draft, state.draft),
    })
    return state
  }
)
