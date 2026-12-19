'use client'

import { MoreHorizontal, Plus, X } from 'lucide-react'
import Link from 'next/link'
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  IconButton,
  Menu,
  PageHeader,
  QueryFilters,
  SearchForm,
  useDialogState,
} from '~/components/admin/ui'
import type {
  DataTableColumn,
  MenuEntry,
  QueryFilter,
  SearchFormProps,
} from '~/components/admin/ui'
import { keyColumns, keyText, listColumns } from '~/lib/app-tables'
import type { AppRow, AppTable } from '~/lib/app-tables'
import { AppValueText } from './app-value'
import { DeleteRowDialog, RowDialog, RowFormDialog } from './row-dialogs'

/** A filter that came with the address, with the way to drop it */
export interface FilterChip {
  label: string
  href: string
}

export interface RowsBrowserProps {
  table: AppTable
  rows: AppRow[]
  /** `…/app-data/rows/<table>`, for adminFetch */
  path: string
  actorEmail: string
  /** Whether this person may change rows at all. The table still has its own say */
  canEdit: boolean
  /** How many rows match, on every page together */
  total: number
  search: SearchFormProps | null
  filters: QueryFilter[]
  chips: FilterChip[]
  /** The address of an account, with `:id` where its id goes. null: not for them */
  userHref: string | null
}

type Action =
  | { kind: 'add' }
  | { kind: 'view' | 'edit' | 'delete'; row: AppRow }

/** One declared table of the app: its rows, and what the declaration allows on them */
export function RowsBrowser({
  table,
  rows,
  path,
  actorEmail,
  canEdit,
  total,
  search,
  filters,
  chips,
  userHref,
}: RowsBrowserProps) {
  const { state, show, hide } = useDialogState<Action>()
  const toUser = userHref
    ? (id: string) => userHref.replace(':id', encodeURIComponent(id))
    : undefined
  const can = {
    insert: canEdit && table.canInsert,
    update: canEdit && table.canUpdate,
    delete: canEdit && table.canDelete,
  }
  const term = search?.value ?? ''
  const isFiltered =
    chips.length > 0 || term !== '' || filters.some(({ value }) => value)
  const hasKey = keyColumns(table).length > 0

  const menuFor = (row: AppRow): MenuEntry[] => [
    { label: 'Xem đầy đủ', onSelect: () => show({ kind: 'view', row }) },
    ...(can.update
      ? [{ label: 'Sửa dòng', onSelect: () => show({ kind: 'edit', row }) }]
      : []),
    ...(can.delete
      ? [
          'separator' as const,
          {
            label: 'Xoá dòng',
            tone: 'danger' as const,
            onSelect: () => show({ kind: 'delete', row }),
          },
        ]
      : []),
  ]

  const columns: DataTableColumn<AppRow>[] = [
    ...listColumns(table).map(
      (column, index): DataTableColumn<AppRow> => ({
        key: column.name,
        header: column.label,
        primary: index === 0,
        cell: (row) => (
          <AppValueText
            column={column}
            value={row[column.name]}
            userHref={toUser}
          />
        ),
      })
    ),
    {
      key: ' actions',
      header: '',
      align: 'right',
      cell: (row) => (
        <Menu
          trigger={
            <IconButton label={`Thao tác với dòng ${keyText(table, row)}`}>
              <MoreHorizontal aria-hidden strokeWidth={1.75} />
            </IconButton>
          }
          items={menuFor(row)}
        />
      ),
    },
  ]

  const action = state?.value
  const dialog = {
    key: `action-${state?.session}`,
    open: state?.open ?? false,
    onClose: hide,
    table,
    path,
    actorEmail,
  }
  const { key, ...dialogProps } = dialog

  return (
    <>
      <PageHeader
        title={table.label}
        description={table.description || table.name}
        status={
          <>
            {table.ownerOnly && <Badge tone='warning'>Chỉ chủ sở hữu</Badge>}
            {!table.canInsert && !table.canUpdate && !table.canDelete && (
              <Badge>Chỉ xem</Badge>
            )}
          </>
        }
        actions={
          can.insert && (
            <Button variant='primary' onClick={() => show({ kind: 'add' })}>
              <Plus aria-hidden strokeWidth={1.75} />
              Thêm dòng
            </Button>
          )
        }
      />
      {table.note && (
        <p className='adm-help mb-4 max-w-[720px] whitespace-pre-line'>
          {table.note}
        </p>
      )}
      {search && (
        <div className='mb-3 flex flex-wrap items-center gap-2'>
          <SearchForm {...search} />
        </div>
      )}
      {filters.length > 0 && <QueryFilters filters={filters} />}
      {chips.length > 0 && (
        <ul aria-label='Đang lọc' className='mb-3 flex flex-wrap gap-2'>
          {chips.map(({ label, href }) => (
            <li key={label}>
              <Button asChild size='sm'>
                <Link href={href}>
                  {label}
                  <X aria-hidden strokeWidth={1.75} />
                  <span className='sr-only'>, bỏ lọc</span>
                </Link>
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p role='status' className='adm-help mb-3'>
        {total.toLocaleString('vi-VN')} dòng
        {term && ` khớp với “${term}”`}.
      </p>
      <DataTable
        rows={rows}
        getId={(row) => (hasKey ? keyText(table, row) : JSON.stringify(row))}
        columns={columns}
        caption={table.label}
        empty={
          total > 0 ? (
            <EmptyState
              title='Trang này không có dòng nào'
              description='Các dòng có thể vừa bị xoá. Hãy về trang trước.'
            />
          ) : (
            <EmptyState
              title={
                isFiltered ? 'Không có dòng nào khớp' : 'Bảng này đang trống'
              }
              description={
                isFiltered ? 'Thử bỏ bớt điều kiện lọc hoặc tìm.' : undefined
              }
            />
          )
        }
      />
      {action?.kind === 'add' && (
        <RowFormDialog key={key} {...dialogProps} row={null} />
      )}
      {action?.kind === 'edit' && (
        <RowFormDialog key={key} {...dialogProps} row={action.row} />
      )}
      {action?.kind === 'delete' && (
        <DeleteRowDialog key={key} {...dialogProps} row={action.row} />
      )}
      {action?.kind === 'view' && (
        <RowDialog
          key={key}
          open={dialogProps.open}
          onClose={hide}
          table={table}
          row={action.row}
          userHref={toUser}
        />
      )}
    </>
  )
}
