'use client'

import { AlertTriangle, Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { Button } from '~/components/admin/ui/button'
import { Dialog } from '~/components/admin/ui/dialog'

const COPIED_MS = 2000

/**
 * The fix for a database behind this version of the code. It lives here because
 * only someone already inside can reach it in production. The SQL goes to owners
 * only; everyone else is told who can act.
 */
export function MigrationBanner({ pendingSql }: { pendingSql?: string }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    if (!pendingSql) return
    await navigator.clipboard.writeText(pendingSql)
    setCopied(true)
    setTimeout(() => setCopied(false), COPIED_MS)
  }

  return (
    <div role='status' className='adm-migration-banner'>
      <AlertTriangle
        aria-hidden
        className='mt-0.5 h-4 w-4 shrink-0'
        strokeWidth={1.75}
      />
      <p className='min-w-0 flex-1'>
        <strong className='font-semibold'>
          Cần cập nhật cấu trúc dữ liệu.
        </strong>{' '}
        {pendingSql
          ? 'Một số thao tác có thể lỗi cho đến khi cập nhật xong.'
          : 'Một số thao tác có thể lỗi cho đến khi cập nhật xong. Hãy báo cho chủ sở hữu.'}
      </p>
      {pendingSql && (
        <>
          <Button
            size='sm'
            variant='secondary'
            className='shrink-0'
            onClick={() => setOpen(true)}
          >
            Xem cách cập nhật
          </Button>
          <Dialog
            open={open}
            onOpenChange={setOpen}
            size='lg'
            title='Cập nhật cấu trúc dữ liệu'
            description='Chạy đoạn SQL này một lần cho cơ sở dữ liệu đang dùng.'
            footer={
              <Button variant='secondary' onClick={() => setOpen(false)}>
                Đóng
              </Button>
            }
          >
            <ol className='mb-4 list-decimal space-y-1 pl-5 text-sm leading-[22px] text-foreground'>
              <li>Mở dự án trên Supabase, vào SQL Editor.</li>
              <li>Dán đoạn SQL bên dưới rồi bấm Run.</li>
              <li>Tải lại trang này.</li>
            </ol>
            <div className='mb-2 flex items-center justify-between gap-3'>
              <span className='text-[13px] font-medium leading-[18px] text-foreground'>
                SQL
              </span>
              <Button size='sm' variant='secondary' onClick={() => void copy()}>
                {copied ? (
                  <Check aria-hidden className='h-4 w-4' strokeWidth={1.75} />
                ) : (
                  <Copy aria-hidden className='h-4 w-4' strokeWidth={1.75} />
                )}
                {copied ? 'Đã sao chép' : 'Sao chép SQL'}
              </Button>
            </div>
            <pre className='adm-sql-block'>{pendingSql}</pre>
          </Dialog>
        </>
      )}
    </div>
  )
}
