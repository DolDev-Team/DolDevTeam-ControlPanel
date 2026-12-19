'use client'

import Link from 'next/link'
import { Button } from '~/components/admin/ui/button'
import { EmptyState } from '~/components/admin/ui/empty-state'

/** Reads the digest Next attaches to server errors, if the value has one */
function digestOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null
  if (!('digest' in error) || typeof error.digest !== 'string') return null
  return error.digest
}

/** Admin error boundary. Never shows the raw message, only a code to quote. */
export default function AdminError({
  error,
  retry,
}: {
  error: unknown
  retry: () => void
}) {
  const digest = digestOf(error)

  return (
    <main className='flex min-h-[100dvh] items-center justify-center p-4'>
      <EmptyState
        title='Không mở được trang này'
        description={
          <>
            Đã có lỗi khi tải trang. Bạn thử lại; nếu vẫn lỗi, hãy về danh sách
            project.
            {digest && (
              <span className='mt-1 block tabular-nums'>Mã lỗi: {digest}</span>
            )}
          </>
        }
        action={
          <>
            <Button variant='primary' onClick={() => retry()}>
              Thử lại
            </Button>
            <Button asChild>
              <Link href='/admin'>Về danh sách project</Link>
            </Button>
          </>
        }
      />
    </main>
  )
}
