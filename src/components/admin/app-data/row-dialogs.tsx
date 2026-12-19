'use client'

import { useRouter } from 'next/navigation'
import { useMemo } from 'react'
import { z } from 'zod'
import {
  adminFetch,
  Button,
  Dialog,
  FormDialog,
  isDeepEqual,
  SelectField,
  TextareaField,
  TextField,
} from '~/components/admin/ui'
import {
  NO_VALUE,
  editableColumns,
  keyColumns,
  keyText,
  rowFormShape,
  rowKey,
  toRowForm,
} from '~/lib/app-tables'
import type { AppColumn, AppRow, AppTable } from '~/lib/app-tables'
import { stepUpSchema, stepUpShape } from '~/lib/auth-schema'
import { AppValueText } from './app-value'

interface RowDialogProps {
  open: boolean
  onClose: () => void
  table: AppTable
  /** `…/app-data/rows/<table>`, for adminFetch */
  path: string
  actorEmail: string
}

/** Longer than this, a text gets a box with several lines */
const LONG_TEXT = 200

const BOOLEANS = [
  { value: 'true', label: 'Có' },
  { value: 'false', label: 'Không' },
]

/** Says what an empty box does, where that is not obvious */
function emptyHelp(column: AppColumn, isNew: boolean): string | null {
  if (isNew && column.fill !== '') return 'Để trống thì được tự điền.'
  return column.nullable ? 'Có thể để trống.' : null
}

function ValueField({
  column,
  isNew,
  opened,
}: {
  column: AppColumn
  isNew: boolean
  opened: string
}) {
  const { kind, label, nullable, fill, maxLength, options } = column
  const props = {
    name: `row.${column.name}`,
    label,
    help:
      [column.help, emptyHelp(column, isNew)].filter(Boolean).join(' ') ||
      undefined,
    required:
      !nullable && !(isNew && fill !== '') && (kind !== 'text' || isNew),
  }
  if (kind === 'boolean' || kind === 'select') {
    const canSkip = nullable || (isNew && fill !== '')
    const choices = kind === 'boolean' ? BOOLEANS : options
    // A value nobody declared is still what the row says, until someone changes it
    const isUnknown =
      opened !== '' &&
      opened !== NO_VALUE &&
      !choices.some(({ value }) => value === opened)
    return (
      <SelectField
        {...props}
        placeholder='Chọn một giá trị'
        options={[
          ...(canSkip ? [{ value: NO_VALUE, label: 'Để trống' }] : []),
          ...choices,
          ...(isUnknown ? [{ value: opened, label: opened }] : []),
        ]}
      />
    )
  }
  const isLong =
    kind === 'json' ||
    (kind === 'text' &&
      (maxLength === null || maxLength > LONG_TEXT) &&
      (opened.length > LONG_TEXT || opened.includes('\n')))
  if (isLong) return <TextareaField {...props} rows={6} />
  const TYPES: Partial<Record<AppColumn['kind'], string>> = {
    timestamp: 'datetime-local',
    date: 'date',
  }
  return (
    <TextField {...props} type={TYPES[kind] ?? 'text'} autoComplete='off' />
  )
}

/** Adds a row, or changes one. Only the boxes someone touched are sent */
export function RowFormDialog({
  open,
  onClose,
  table,
  path,
  actorEmail,
  row,
}: RowDialogProps & { row: AppRow | null }) {
  const router = useRouter()
  const isNew = row === null
  const columns = useMemo(
    () => (isNew ? table.columns : editableColumns(table)),
    [isNew, table]
  )
  const initial = useMemo(
    () => ({ row: toRowForm(columns, row), currentPassword: '' }),
    [columns, row]
  )
  const schema = useMemo(
    () =>
      z.object({
        ...stepUpShape,
        row: z.object(rowFormShape(columns, isNew ? null : initial.row)),
      }),
    [columns, initial, isNew]
  )
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size='lg'
      title={
        isNew ? `Thêm dòng vào ${table.label}` : `Sửa dòng trong ${table.label}`
      }
      description={
        <>
          {!isNew && (
            <code className='block [overflow-wrap:anywhere]'>
              {keyText(table, row)}
            </code>
          )}
          {table.note}
        </>
      }
      confirmLabel={isNew ? 'Thêm dòng' : 'Lưu thay đổi'}
      confirmAs={actorEmail}
      schema={
        schema as unknown as z.ZodType<
          { row: AppRow; currentPassword: string },
          z.ZodTypeDef,
          typeof initial
        >
      }
      initial={initial}
      savedToast={isNew ? 'Đã thêm dòng' : 'Đã lưu dòng này'}
      canConfirm={(values) => isNew || !isDeepEqual(values.row, initial.row)}
      run={({ currentPassword, row: read }) => {
        const values = Object.fromEntries(
          Object.entries(read).filter(([, value]) => value !== undefined)
        )
        if (isNew) {
          return adminFetch(path, {
            method: 'POST',
            body: { currentPassword, row: values },
          })
        }
        const before = Object.fromEntries(
          Object.keys(values).map((name) => [name, row[name] ?? null])
        )
        return adminFetch(path, {
          method: 'PATCH',
          body: {
            currentPassword,
            key: rowKey(table, row),
            before,
            row: values,
          },
        })
      }}
      onDone={() => {
        onClose()
        router.refresh()
      }}
    >
      {columns.map((column) => (
        <ValueField
          key={column.name}
          column={column}
          isNew={isNew}
          opened={initial.row[column.name]}
        />
      ))}
    </FormDialog>
  )
}

export function DeleteRowDialog({
  open,
  onClose,
  table,
  path,
  actorEmail,
  row,
}: RowDialogProps & { row: AppRow }) {
  const router = useRouter()
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      tone='danger'
      title={`Xoá dòng này khỏi ${table.label}?`}
      description={
        <>
          <code className='block [overflow-wrap:anywhere]'>
            {keyText(table, row)}
          </code>
          {table.deleteNote || 'Dòng bị xoá vĩnh viễn, không khôi phục được.'}
        </>
      }
      confirmLabel='Xoá dòng'
      confirmAs={actorEmail}
      schema={stepUpSchema}
      initial={{ currentPassword: '' }}
      savedToast='Đã xoá dòng'
      run={({ currentPassword }) =>
        adminFetch(path, {
          method: 'DELETE',
          body: { currentPassword, key: rowKey(table, row) },
        })
      }
      onDone={() => {
        onClose()
        router.refresh()
      }}
    />
  )
}

/** Every declared column of one row, whatever the list leaves out */
export function RowDialog({
  open,
  onClose,
  table,
  row,
  userHref,
}: Pick<RowDialogProps, 'open' | 'onClose' | 'table'> & {
  row: AppRow
  userHref?: (id: string) => string
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      size='lg'
      title={table.label}
      description={
        keyColumns(table).length > 0 ? keyText(table, row) : undefined
      }
      footer={<Button onClick={onClose}>Đóng</Button>}
    >
      <dl className='grid gap-3 text-[14px] leading-5'>
        {table.columns.map((column) => (
          <div
            key={column.name}
            className='grid gap-x-4 gap-y-0.5 sm:grid-cols-[180px_minmax(0,1fr)]'
          >
            <dt className='text-muted-foreground'>{column.label}</dt>
            <dd className='min-w-0'>
              <AppValueText
                column={column}
                value={row[column.name]}
                full
                userHref={userHref}
              />
            </dd>
          </div>
        ))}
      </dl>
    </Dialog>
  )
}
