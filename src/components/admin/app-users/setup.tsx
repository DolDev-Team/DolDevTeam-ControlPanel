'use client'

import { useRouter } from 'next/navigation'
import { CopyBlock } from '~/components/admin/setup/copy-block'
import {
  adminFetch,
  Button,
  FormDialog,
  useDialogState,
} from '~/components/admin/ui'
import { stepUpSchema } from '~/lib/auth-schema'

/**
 * The two functions Supabase does not have, with the SQL that adds them: run from here
 * where the panel can, and always there to copy.
 */
export function AppUsersSetup({
  sql,
  path,
  actorEmail,
  problem,
}: {
  /** What both ways run */
  sql: string
  /** `…/app-users/setup`, for adminFetch */
  path: string
  actorEmail: string
  /** Why it cannot run from here, or null */
  problem: string | null
}) {
  const router = useRouter()
  const dialog = useDialogState<null>()
  return (
    <div className='mt-3 grid gap-3'>
      <p className='adm-help'>
        Supabase không có sẵn việc tìm theo tên và thu hồi phiên. Đoạn SQL này
        thêm hai hàm chỉ Secret key gọi được. Chỉ cần chạy một lần; hàm nào app
        đã có thì được giữ nguyên.
      </p>
      {problem ? (
        <p className='adm-help'>
          {problem} Hãy sao chép SQL rồi chạy trong SQL Editor của app.
        </p>
      ) : (
        <div>
          <Button variant='primary' onClick={() => dialog.show(null)}>
            Cài đặt tự động
          </Button>
        </div>
      )}
      <CopyBlock label='SQL cho Supabase của app' text={sql} />
      {dialog.state && (
        <FormDialog
          key={dialog.state.session}
          open={dialog.state.open}
          onClose={dialog.hide}
          title='Cài đặt hàm hỗ trợ'
          description='Chạy đúng đoạn SQL đang hiện trên trang này trong Supabase của app.'
          confirmLabel='Cài đặt'
          confirmAs={actorEmail}
          schema={stepUpSchema}
          initial={{ currentPassword: '' }}
          savedToast='Đã cài đặt hai hàm hỗ trợ'
          run={(body) => adminFetch<null>(path, { method: 'POST', body })}
          onDone={() => {
            dialog.hide()
            router.refresh()
          }}
        />
      )}
    </div>
  )
}
