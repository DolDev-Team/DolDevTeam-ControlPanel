'use client'

import { History } from 'lucide-react'
import { Button } from './button'
import { formatExact } from './relative-time'

export interface DraftBannerProps {
  onRestore: () => void
  onDiscard: () => void
  /** When the draft was last written */
  savedAt?: string
  /** The saved content changed after this draft was started */
  stale?: boolean
}

/** Offers work kept from an earlier visit, in the same place the save bar sits */
export function DraftBanner({
  onRestore,
  onDiscard,
  savedAt,
  stale = false,
}: DraftBannerProps) {
  const time = savedAt ? new Date(savedAt) : null
  return (
    <div
      role='status'
      className='flex flex-col gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between'
    >
      <div className='flex min-w-0 gap-3'>
        <History
          aria-hidden
          className='mt-0.5 h-4 w-4 shrink-0 text-muted-foreground'
        />
        <div className='min-w-0 text-[13px] leading-5'>
          <p className='font-medium text-foreground'>
            Có phần sửa chưa lưu trên máy này
            {time && !Number.isNaN(time.getTime())
              ? ` từ ${formatExact(time)}`
              : ''}
          </p>
          {stale ? (
            <p className='text-muted-foreground'>
              Nội dung đã được người khác cập nhật sau đó. Lấy lại rồi lưu sẽ
              thay bản mới bằng phần sửa của bạn.
            </p>
          ) : null}
        </div>
      </div>
      <div className='flex shrink-0 justify-end gap-2'>
        <Button type='button' variant='ghost' onClick={onDiscard}>
          Bỏ đi
        </Button>
        <Button type='button' variant='secondary' onClick={onRestore}>
          Lấy lại
        </Button>
      </div>
    </div>
  )
}
