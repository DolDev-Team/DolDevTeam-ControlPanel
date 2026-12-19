import { z } from 'zod'
import {
  changesSchema,
  deleteRowSchema,
  insertRowSchema,
  keySchema,
  keyText,
  loggedValues,
  newRowSchema,
  rowKey,
  updateRowSchema,
} from '~/lib/app-tables'
import type { AppRow, AppTable } from '~/lib/app-tables'
import { tableRoute } from '~/server/app-backend/route'
import {
  deleteAppRow,
  insertAppRow,
  updateAppRow,
} from '~/server/app-backend/rows'
import { respond } from '~/server/http'

export const dynamic = 'force-dynamic'

/** Checks a row, with errors under `row.<column>` as the form names its boxes */
function checkRow(
  schema: z.ZodType<AppRow, z.ZodTypeDef, unknown>,
  row: AppRow
): AppRow {
  return z.object({ row: schema }).parse({ row }).row
}

function rowEntity(table: AppTable, row: AppRow) {
  const key = keyText(table, row)
  return {
    entityType: 'app_row',
    entityId: `${table.name}/${key}`.slice(0, 200),
    entityLabel: key ? `${table.label} · ${key}` : table.label,
  }
}

/** The columns a change touched, as the log may keep them */
function touched(table: AppTable, row: AppRow, changes: AppRow): AppRow {
  return Object.fromEntries(
    Object.entries(loggedValues(table, row)).filter(([name]) =>
      Object.hasOwn(changes, name)
    )
  )
}

export const POST = tableRoute(
  { schema: insertRowSchema, allows: 'canInsert' },
  async ({ backend, table, body, auditApp }) => {
    const values = checkRow(newRowSchema(table), body.row)
    const row = await insertAppRow(backend, table, values)
    await auditApp({
      action: 'app_data.create',
      ...rowEntity(table, row),
      after: loggedValues(table, row),
    })
    return respond({ key: rowKey(table, row) }, { status: 201 })
  }
)

export const PATCH = tableRoute(
  { schema: updateRowSchema, allows: 'canUpdate' },
  async ({ backend, table, body, auditApp }) => {
    const key = keySchema(table).parse(body.key)
    const changes = checkRow(changesSchema(table), body.row)
    const { before, after } = await updateAppRow(backend, table, {
      key,
      before: body.before,
      changes,
    })
    await auditApp({
      action: 'app_data.update',
      ...rowEntity(table, after),
      before: touched(table, before, changes),
      after: touched(table, after, changes),
    })
    return null
  }
)

export const DELETE = tableRoute(
  { schema: deleteRowSchema, allows: 'canDelete' },
  async ({ backend, table, body, auditApp }) => {
    const row = await deleteAppRow(
      backend,
      table,
      keySchema(table).parse(body.key)
    )
    await auditApp({
      action: 'app_data.delete',
      ...rowEntity(table, row),
      before: loggedValues(table, row),
    })
    return null
  }
)
