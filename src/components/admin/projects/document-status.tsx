import { Badge } from '~/components/admin/ui/badge'
import type { DocumentSummary } from '~/server/repositories/documents'

/** Where one document of one environment stands, in a word or two */
export function DocumentStatus({ summary }: { summary?: DocumentSummary }) {
  const number = summary?.publishedNumber ?? 0
  return (
    <span className='inline-flex flex-wrap items-center gap-1.5'>
      {number > 0 ? (
        <Badge tone='success'>Bản {number}</Badge>
      ) : (
        <Badge>Chưa xuất bản</Badge>
      )}
      {summary?.hasChanges && <Badge tone='warning'>Có bản nháp</Badge>}
    </span>
  )
}
