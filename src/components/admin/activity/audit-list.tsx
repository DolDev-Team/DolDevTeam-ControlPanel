import { RelativeTime } from '~/components/admin/ui/relative-time'
import { auditLabel } from '~/lib/audit-actions'
import type { AuditRecord } from '~/server/repositories/audit'
import { AuditDetail, hasAuditDetail } from './audit-detail'

/** Entries of the log, newest first. Goes inside a Card without padding */
export function AuditList({
  rows,
  placeOf,
}: {
  rows: AuditRecord[]
  /** Where it happened, when the list covers more than one project */
  placeOf?: (row: AuditRecord) => string | undefined
}) {
  return (
    <ol className='divide-y divide-border'>
      {rows.map((row) => (
        <li key={row.id} className='px-5 py-4'>
          <div className='flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1'>
            <p className='min-w-0 text-[14px] leading-5 [overflow-wrap:anywhere]'>
              <span className='font-medium'>{auditLabel(row.action)}</span>
              {row.entityLabel && `: ${row.entityLabel}`}
            </p>
            <span className='text-[13px] leading-5 text-muted-foreground'>
              <RelativeTime value={row.createdAt} />
            </span>
          </div>
          <p className='adm-help mt-1 [overflow-wrap:anywhere]'>
            {[row.actorEmail ?? 'Không rõ ai', placeOf?.(row), row.ip]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {hasAuditDetail(row.before, row.after) && (
            <details className='mt-2'>
              <summary className='adm-link cursor-pointer text-[13px] leading-5'>
                Chi tiết
              </summary>
              <div className='mt-3'>
                <AuditDetail before={row.before} after={row.after} />
              </div>
            </details>
          )}
        </li>
      ))}
    </ol>
  )
}
