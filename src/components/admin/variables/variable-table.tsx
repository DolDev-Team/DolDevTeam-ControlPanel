'use client'

import { MoreHorizontal } from 'lucide-react'
import {
  Badge,
  DataTable,
  IconButton,
  Menu,
  RelativeTime,
} from '~/components/admin/ui'
import type { DataTableColumn } from '~/components/admin/ui'
import type { Variable } from '~/server/repositories/variables'

/** A value as this page may show it: the text itself, or only how a secret ends */
function StoredValue({ row }: { row: Variable }) {
  if (!row.isReadable) return <Badge tone='danger'>Cần nhập lại</Badge>
  return (
    <code className='line-clamp-2 text-[13px] [overflow-wrap:anywhere]'>
      {row.isSecret ? row.hint : row.value}
    </code>
  )
}

/** The variables of one place. Only draws: what a menu item does is the screen's */
export function VariableTable({
  rows,
  caption,
  empty,
  overridden,
  canEdit,
  onEdit,
  onDelete,
}: {
  rows: Variable[]
  caption: string
  empty: string
  /** Names the environment has a value of its own for */
  overridden?: Set<string>
  canEdit: boolean
  onEdit: (row: Variable) => void
  onDelete: (row: Variable) => void
}) {
  const columns: DataTableColumn<Variable>[] = [
    {
      key: 'name',
      header: 'Tên',
      primary: true,
      cell: ({ name, note }) => (
        <span className='grid gap-0.5'>
          <code className='text-[13px] [overflow-wrap:anywhere]'>{name}</code>
          {note && <span className='adm-help'>{note}</span>}
        </span>
      ),
    },
    {
      key: 'value',
      header: 'Giá trị',
      cell: (row) => <StoredValue row={row} />,
    },
    {
      key: 'kind',
      header: 'Loại',
      cell: ({ name, isSecret }) => (
        <span className='flex flex-wrap gap-1.5'>
          {isSecret ? (
            <Badge tone='warning'>Bí mật</Badge>
          ) : (
            <span className='text-muted-foreground'>Thường</span>
          )}
          {overridden?.has(name) && (
            <Badge>Môi trường này dùng giá trị riêng</Badge>
          )}
        </span>
      ),
    },
    {
      key: 'updated',
      header: 'Cập nhật',
      hideOnMobile: true,
      cell: ({ updatedAt, updatedBy }) => (
        <span className='text-[13px] text-muted-foreground'>
          <RelativeTime value={updatedAt} />
          {updatedBy && `, ${updatedBy}`}
        </span>
      ),
    },
    ...(canEdit
      ? [
          {
            key: 'actions',
            header: '',
            align: 'right' as const,
            cell: (row: Variable) => (
              <Menu
                trigger={
                  <IconButton label={`Thao tác với ${row.name}`}>
                    <MoreHorizontal aria-hidden strokeWidth={1.75} />
                  </IconButton>
                }
                items={[
                  { label: 'Sửa biến', onSelect: () => onEdit(row) },
                  'separator',
                  {
                    label: 'Xoá biến',
                    tone: 'danger',
                    onSelect: () => onDelete(row),
                  },
                ]}
              />
            ),
          },
        ]
      : []),
  ]
  return (
    <DataTable
      rows={rows}
      getId={({ id }) => id}
      columns={columns}
      caption={caption}
      empty={<p className='adm-help p-6 text-center'>{empty}</p>}
    />
  )
}
