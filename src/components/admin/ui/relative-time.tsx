'use client'

import { format, formatDistanceToNowStrict, isValid } from 'date-fns'
import { vi } from 'date-fns/locale'
import { useEffect, useState } from 'react'
import { Tooltip } from './tooltip'

const REFRESH_MS = 30_000
const JUST_NOW_MS = 60_000

/** 'vừa xong' under a minute, then '3 phút trước' */
export function formatRelative(date: Date, now: Date = new Date()): string {
  const elapsed = now.getTime() - date.getTime()
  if (elapsed >= 0 && elapsed < JUST_NOW_MS) return 'vừa xong'
  return formatDistanceToNowStrict(date, { addSuffix: true, locale: vi })
}

/** '22:31, 05/11/2026' */
export function formatExact(date: Date): string {
  return format(date, 'HH:mm, dd/MM/yyyy')
}

export interface RelativeTimeProps {
  value: string | Date
  /** Also prints the exact time beside the relative one */
  showExact?: boolean
}

/**
 * A time as '3 phút trước', with the exact time in a tooltip. The server clock
 * and zone differ from the browser's, so the text may correct itself on hydration.
 */
export function RelativeTime({ value, showExact = false }: RelativeTimeProps) {
  const [, setTick] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(
      () => setTick((tick) => tick + 1),
      REFRESH_MS
    )
    return () => window.clearInterval(timer)
  }, [])

  const date = value instanceof Date ? value : new Date(value)
  if (!isValid(date)) return <span>Không rõ thời gian</span>
  const exact = formatExact(date)

  return (
    <Tooltip content={exact}>
      <time
        dateTime={date.toISOString()}
        className='tabular-nums'
        suppressHydrationWarning
      >
        {formatRelative(date)}
        {showExact ? ` · ${exact}` : null}
      </time>
    </Tooltip>
  )
}
