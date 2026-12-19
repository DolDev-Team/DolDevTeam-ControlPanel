import Link from 'next/link'
import { RelativeTime } from '~/components/admin/ui/relative-time'
import { formatAppValue } from '~/lib/app-tables'
import type { AppColumn, AppValue } from '~/lib/app-tables'

/** Enough of an id to tell two apart on one page; the whole of it is in the title */
const SHORT_ID = 8

/**
 * One value of an app's table. `full` shows all of it, for a page about one row;
 * otherwise it takes one line of a list.
 */
export function AppValueText({
  column,
  value,
  full = false,
  userHref,
}: {
  column: Pick<AppColumn, 'kind' | 'options' | 'isUser'>
  value: AppValue
  full?: boolean
  /** The page of an account, where this person may open it */
  userHref?: (id: string) => string
}) {
  const text = formatAppValue(column, value)
  if (value === null || value === undefined || value === '') {
    return <span className='text-muted-foreground'>{text}</span>
  }
  if (column.kind === 'timestamp') {
    return <RelativeTime value={String(value)} showExact={full} />
  }
  if (column.kind === 'json' && full) {
    return (
      <pre className='adm-sql-block max-h-60 whitespace-pre-wrap [overflow-wrap:anywhere]'>
        {JSON.stringify(value, null, 2)}
      </pre>
    )
  }
  if (column.kind === 'uuid') {
    const id = (
      <code title={text} className='[overflow-wrap:anywhere]'>
        {full ? text : `${text.slice(0, SHORT_ID)}…`}
      </code>
    )
    if (!column.isUser || !userHref) return id
    return (
      <Link href={userHref(text)} className='adm-link'>
        {id}
      </Link>
    )
  }
  return (
    <span
      title={full ? undefined : text}
      className={
        full
          ? 'whitespace-pre-line [overflow-wrap:anywhere]'
          : 'line-clamp-2 [overflow-wrap:anywhere]'
      }
    >
      {text}
    </span>
  )
}
