'use client'

import type { ReactNode } from 'react'
import {
  adminFetch,
  Badge,
  Button,
  FormDialog,
  FormSection,
  PasswordField,
  RelativeTime,
  useDialogState,
} from '~/components/admin/ui'
import type { BadgeProps } from '~/components/admin/ui'
import { accessTokenFormSchema, stepUpSchema } from '~/lib/auth-schema'
import type { AccessTokenStatus } from '~/server/status'
import { TokenGuide } from './token-guide'

const PATH = '/system/token'

/** One badge for the four things this section can find */
function badgeOf({ fromEnvironment, saved }: AccessTokenStatus): {
  tone: BadgeProps['tone']
  label: string
} {
  if (fromEnvironment) return { tone: 'success', label: 'Từ biến môi trường' }
  if (!saved) return { tone: 'neutral', label: 'Chưa có' }
  return saved.readable
    ? { tone: 'success', label: 'Đã lưu' }
    : { tone: 'warning', label: 'Không đọc được' }
}

/** Where the token comes from, in one or two sentences */
function describe({ fromEnvironment, saved }: AccessTokenStatus): ReactNode {
  const savedLine = saved && (
    <>
      Token đã lưu có đuôi <code className='text-[13px]'>{saved.hint}</code>,{' '}
      {saved.updatedBy ? `${saved.updatedBy} lưu ` : 'lưu '}
      <RelativeTime value={saved.updatedAt} />.
    </>
  )
  if (fromEnvironment) {
    return (
      <>
        Đang dùng <code className='text-[13px]'>SUPABASE_ACCESS_TOKEN</code>{' '}
        trong biến môi trường, được ưu tiên hơn token lưu ở đây. {savedLine}
      </>
    )
  }
  if (!saved) {
    return 'Chưa có token. Mọi thứ vẫn chạy, chỉ là SQL phải tự sao chép và chạy trong SQL Editor.'
  }
  return (
    <>
      {savedLine}
      {!saved.readable &&
        ' Không đọc lại được vì APP_ENCRYPTION_KEY đã đổi, hãy lưu lại token.'}
    </>
  )
}

/** The token that lets the panel run its own SQL and connect projects by itself */
export function AccessTokenSection({
  token,
  canSave,
  email,
}: {
  token: AccessTokenStatus
  /** False without APP_ENCRYPTION_KEY, or while the database is behind */
  canSave: boolean
  email: string
}) {
  const dialog = useDialogState<'save' | 'delete'>()
  const badge = badgeOf(token)
  const session = dialog.state?.session
  const base = {
    open: dialog.state?.open ?? false,
    onClose: dialog.hide,
    onDone: dialog.hide,
    confirmAs: email,
  }
  return (
    <FormSection
      title='Access token Supabase'
      description='Để trang quản trị tự chạy SQL và nối project mới với Supabase. Không bắt buộc.'
      aside={<Badge tone={badge.tone}>{badge.label}</Badge>}
    >
      <p className='text-[14px] leading-6'>{describe(token)}</p>
      <details>
        <summary className='cursor-pointer text-[14px] font-medium leading-6'>
          Cách tạo token
        </summary>
        <div className='mt-3'>
          <TokenGuide />
        </div>
      </details>
      {!canSave && (
        <p className='adm-help'>
          Chưa lưu được token: cần có APP_ENCRYPTION_KEY hợp lệ và cấu trúc dữ
          liệu mới nhất.
        </p>
      )}
      <div className='flex flex-wrap gap-2'>
        <Button disabled={!canSave} onClick={() => dialog.show('save')}>
          {token.saved ? 'Thay token' : 'Lưu token'}
        </Button>
        {token.saved && (
          <Button variant='ghost' onClick={() => dialog.show('delete')}>
            Xoá token
          </Button>
        )}
      </div>

      {dialog.state?.value === 'save' && (
        <FormDialog
          key={session}
          {...base}
          title={token.saved ? 'Thay access token' : 'Lưu access token'}
          description='Token được thử với Supabase trước khi lưu, và được mã hoá trong cơ sở dữ liệu.'
          confirmLabel='Lưu token'
          schema={accessTokenFormSchema}
          initial={{ currentPassword: '', accessToken: '' }}
          savedToast='Đã lưu access token'
          run={(value) =>
            adminFetch<AccessTokenStatus>(PATH, { method: 'PUT', body: value })
          }
        >
          <PasswordField
            name='accessToken'
            label='Access token Supabase'
            autoComplete='new-password'
          />
        </FormDialog>
      )}
      {dialog.state?.value === 'delete' && (
        <FormDialog
          key={session}
          {...base}
          title='Xoá access token?'
          description='Trang quản trị quên token này. Token vẫn còn hiệu lực ở Supabase cho đến khi bạn thu hồi nó ở đó.'
          confirmLabel='Xoá token'
          tone='danger'
          schema={stepUpSchema}
          initial={{ currentPassword: '' }}
          savedToast='Đã xoá access token'
          run={(value) =>
            adminFetch<AccessTokenStatus>(PATH, {
              method: 'DELETE',
              body: value,
            })
          }
        />
      )}
    </FormSection>
  )
}
