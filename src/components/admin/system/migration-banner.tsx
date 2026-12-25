'use client'

import { AlertTriangle } from 'lucide-react'
import { useState } from 'react'
import { CopyBlock } from '~/components/admin/setup/copy-block'
import { Button, Dialog } from '~/components/admin/ui'
import type { MigrateAccess } from '~/server/status'
import { MigrateButton } from './migrate-button'

/**
 * The fix for a database behind this version of the code. It lives in the shell
 * because only someone already inside can reach it in production. The button and the
 * SQL go to owners only; everyone else is told who can act.
 */
export function MigrationBanner({
  pendingSql,
  access,
  email,
}: {
  pendingSql?: string
  /** null when only a person can run the SQL */
  access: MigrateAccess | null
  email: string
}) {
  const [open, setOpen] = useState(false)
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
        <div className='flex shrink-0 flex-wrap gap-2'>
          {access && <MigrateButton access={access} email={email} size='sm' />}
          <Button size='sm' onClick={() => setOpen(true)}>
            {access ? 'Xem SQL' : 'Xem cách cập nhật'}
          </Button>
          <Dialog
            open={open}
            onOpenChange={setOpen}
            size='lg'
            title='Tự chạy SQL'
            description='Chạy đoạn SQL này một lần cho cơ sở dữ liệu đang dùng.'
            footer={<Button onClick={() => setOpen(false)}>Đóng</Button>}
          >
            <ol className='mb-4 list-decimal space-y-1 pl-5 text-sm leading-[22px] text-foreground'>
              <li>Mở dự án trên Supabase, vào SQL Editor.</li>
              <li>Dán đoạn SQL bên dưới rồi bấm Run.</li>
              <li>Tải lại trang này.</li>
            </ol>
            <CopyBlock label='SQL' text={pendingSql} copyLabel='Sao chép SQL' />
          </Dialog>
        </div>
      )}
    </div>
  )
}
