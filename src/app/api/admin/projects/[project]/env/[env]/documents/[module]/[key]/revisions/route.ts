import { documentRoute } from '~/server/documents-route'
import { getDocument, listRevisions } from '~/server/repositories/documents'

export const dynamic = 'force-dynamic'

/**
 * The published versions, newest first. `changes` is what each one changed from the one
 * before it, null for the oldest one listed unless it is the first ever. `toRestore` is
 * what apps would see change if it were brought back today.
 */
export const GET = documentRoute(
  { action: 'read' },
  async ({ db, address, definition }) => {
    const { id, published } = await getDocument(db, address)
    const revisions = id ? await listRevisions(db, id) : []
    return revisions.map(({ value, ...revision }, index) => {
      const previous = revisions[index + 1]
      const isFirst = revision.number === 1
      return {
        ...revision,
        toRestore: definition.changes(
          published ?? definition.empty,
          definition.read(value)
        ),
        changes:
          previous || isFirst
            ? definition.changes(
                previous ? definition.read(previous.value) : definition.empty,
                definition.read(value)
              )
            : null,
      }
    })
  }
)
