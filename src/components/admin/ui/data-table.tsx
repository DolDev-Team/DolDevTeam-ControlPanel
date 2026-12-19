import { ReactNode } from 'react'
import { cn } from '~/lib/utils'

export interface DataTableColumn<T> {
  key: string
  header: ReactNode
  cell: (r: T) => ReactNode
  align?: 'left' | 'right'
  hideOnMobile?: boolean
  /** The row's name: shows as the card title below md */
  primary?: boolean
  /**
   * A set width in px, from md up. With any column set the table stops sizing itself
   * to its content, and columns without one share what is left.
   */
  width?: number
}

export interface DataTableProps<T> {
  rows: T[]
  getId: (r: T) => string
  columns: DataTableColumn<T>[]
  /** Shown instead of the table when there are no rows */
  empty?: ReactNode
  /** For screen readers only */
  caption?: string
  className?: string
}

/**
 * Table with 56 px rows that restyles into one card per row below md. There is
 * a single DOM, so switches and menus inside cells never mount twice. Explicit
 * roles keep the table semantics once CSS changes `display`.
 */
export function DataTable<T>({
  rows,
  getId,
  columns,
  empty,
  caption,
  className,
}: DataTableProps<T>) {
  if (rows.length === 0) {
    return (
      <div className={cn('adm-card', className)}>
        {empty ?? <p className='adm-help p-6 text-center'>Chưa có dữ liệu.</p>}
      </div>
    )
  }

  return (
    <div className={cn('adm-card adm-dt-frame', className)}>
      <div className='adm-dt-scroll'>
        <table
          role='table'
          className={cn(
            'adm-dt',
            columns.some((column) => column.width) && 'adm-dt--fixed'
          )}
        >
          {caption && <caption className='sr-only'>{caption}</caption>}
          <thead role='rowgroup' className='adm-dt-head'>
            <tr role='row'>
              {columns.map((column) => (
                <th
                  key={column.key}
                  role='columnheader'
                  scope='col'
                  style={column.width ? { width: column.width } : undefined}
                  className={cn(
                    'adm-dt-th',
                    column.align === 'right' && 'adm-dt-right'
                  )}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role='rowgroup' className='adm-dt-body'>
            {rows.map((row) => (
              <tr key={getId(row)} role='row' className='adm-dt-row'>
                {columns.map((column) => {
                  const showLabel = Boolean(column.header) && !column.primary
                  return (
                    <td
                      key={column.key}
                      role='cell'
                      className={cn(
                        'adm-dt-td',
                        column.align === 'right' && 'adm-dt-right',
                        column.primary && 'adm-dt-primary adm-dt-td--primary',
                        column.hideOnMobile && 'adm-dt-td--mobile-hidden',
                        !showLabel && 'adm-dt-td--no-label'
                      )}
                    >
                      {showLabel && (
                        <span aria-hidden='true' className='adm-dt-label'>
                          {column.header}
                        </span>
                      )}
                      <span className='adm-dt-value'>{column.cell(row)}</span>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
