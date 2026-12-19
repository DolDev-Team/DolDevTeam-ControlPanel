import type { Metadata } from 'next'
import Link from 'next/link'
import { Button } from '~/components/admin/ui/button'
import { EmptyState } from '~/components/admin/ui/empty-state'

export const metadata: Metadata = {
  title: 'Không tìm thấy trang',
}

/** A wrong address, a deleted record or a page this role cannot open */
export default function PanelNotFound() {
  return (
    <div className='pt-8 md:pt-16'>
      <EmptyState
        headingLevel={1}
        title='Không tìm thấy trang này'
        description='Địa chỉ có thể đã đổi, nội dung có thể đã bị xoá, hoặc tài khoản của bạn không có quyền mở trang này.'
        action={
          <Button asChild variant='secondary'>
            <Link href='/admin'>Về danh sách project</Link>
          </Button>
        }
      />
    </div>
  )
}
