'use client'

import { ReactNode, useSyncExternalStore } from 'react'

export interface PageHeaderProps {
  title: string
  description?: ReactNode
  status?: ReactNode
  /** When the content was last saved: ISO timestamp */
  savedAt?: string | null
  actions?: ReactNode
}

/** The team works from Vietnam: the zone the server renders times in */
const SERVER_TIME_ZONE = 'Asia/Ho_Chi_Minh'

const subscribeNever = () => () => {}

/**
 * '22:31' for today, '22:31, 03/11' for other days. The server renders Vietnam
 * time, then the browser switches to its own zone without a hydration mismatch.
 */
function formatSavedAt(value: string, timeZone?: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const zone = { timeZone, hourCycle: 'h23' } as const
  const time = date.toLocaleTimeString('vi-VN', {
    ...zone,
    hour: '2-digit',
    minute: '2-digit',
  })
  const dayOf = (d: Date) =>
    d.toLocaleDateString('vi-VN', {
      ...zone,
      day: '2-digit',
      month: '2-digit',
    })
  const day = dayOf(date)
  return day === dayOf(new Date()) ? time : `${time}, ${day}`
}

/** Page title in serif with status, last saved time and the page's actions */
export function PageHeader({
  title,
  description,
  status,
  savedAt,
  actions,
}: PageHeaderProps) {
  const inBrowser = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false
  )

  return (
    <header className='adm-page-header'>
      <div className='adm-page-header-main'>
        <div className='adm-page-header-title'>
          <h1 className='adm-title'>{title}</h1>
          {status}
        </div>
        {description && <p className='adm-page-header-desc'>{description}</p>}
        {savedAt && (
          <p className='adm-page-header-meta' aria-live='polite'>
            Đã lưu{' '}
            {formatSavedAt(savedAt, inBrowser ? undefined : SERVER_TIME_ZONE)}
          </p>
        )}
      </div>
      {actions && <div className='adm-page-header-actions'>{actions}</div>}
    </header>
  )
}
