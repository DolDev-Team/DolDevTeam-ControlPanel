import Link from 'next/link'
import { Button } from './button'

export interface PagerProps {
  page: number
  pages: number
  /** The address of a page, with everything else it shows kept */
  href: (page: number) => string
  previousLabel?: string
  nextLabel?: string
}

/** Steps through a long list. Nothing at all when it fits on one page */
export function Pager({
  page,
  pages,
  href,
  previousLabel = 'Trang trước',
  nextLabel = 'Trang sau',
}: PagerProps) {
  if (pages <= 1 && page <= 1) return null
  return (
    <nav
      aria-label='Trang'
      className='mt-4 flex items-center justify-between gap-3'
    >
      {page > 1 ? (
        <Button asChild>
          {/* Past the end, the way back is the last page there is */}
          <Link href={href(Math.min(page - 1, pages))}>{previousLabel}</Link>
        </Button>
      ) : (
        <span />
      )}
      <span className='text-[13px] tabular-nums text-muted-foreground'>
        Trang {Math.min(page, pages)} / {pages}
      </span>
      {page < pages ? (
        <Button asChild>
          <Link href={href(page + 1)}>{nextLabel}</Link>
        </Button>
      ) : (
        <span />
      )}
    </nav>
  )
}
