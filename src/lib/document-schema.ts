import { z } from 'zod'
import { expectedUpdatedAt } from './schema'

/** Requests of the document API, the same for every module */

const note = z.string().trim().max(300).nullish()
/** Only asked for where the environment is protected */
const currentPassword = z.string().max(256).optional()

export const saveDraftSchema = z
  .object({
    /** Checked by the document's own schema, which the route looks up */
    value: z.unknown(),
    /** null when nobody had saved this document yet */
    expectedUpdatedAt: expectedUpdatedAt.nullable(),
  })
  .strict()

export const publishSchema = z
  .object({ expectedUpdatedAt, note, currentPassword })
  .strict()

export const restoreSchema = z
  .object({
    number: z.number().int().positive(),
    expectedUpdatedAt,
    note,
    currentPassword,
  })
  .strict()
