'use client'

import { useController } from 'react-hook-form'
import type { z } from 'zod'
import type { MigrateAnswer } from '~/app/api/admin/system/migrate/route'
import {
  adminFetch,
  Button,
  Checkbox,
  FormDialog,
  PasswordField,
  toast,
  useDialogState,
} from '~/components/admin/ui'
import type { ButtonProps } from '~/components/admin/ui'
import { migrateSchema } from '~/lib/auth-schema'
import type { MigrateAccess } from '~/server/status'
import { TokenGuide } from './token-guide'

/** Says how it went, the parts that did not work included */
function announce({ before, after, latest, tokenSaved }: MigrateAnswer): void {
  if (after < latest) {
    toast({
      title:
        'SQL đã chạy nhưng chưa đọc được phiên bản mới. Hãy tải lại trang sau ít giây.',
      tone: 'danger',
    })
  } else {
    toast({
      title:
        before === after
          ? 'Cơ sở dữ liệu đã ở phiên bản mới nhất'
          : `Đã cập nhật lên phiên bản ${after}`,
      tone: 'success',
    })
  }
  if (tokenSaved === false) {
    toast({
      title: 'Chưa lưu được token. Hãy lưu lại ở trang Hệ thống.',
      tone: 'danger',
    })
  }
}

/** Keeping the token is a choice, so the box starts empty */
function RememberField() {
  const { field } = useController({ name: 'remember' })
  return (
    <Checkbox
      checked={field.value === true}
      onCheckedChange={field.onChange}
      label='Lưu token để dùng lần sau'
      help='Token được mã hoá trong cơ sở dữ liệu, và cũng dùng để nối project mới với Supabase.'
    />
  )
}

/** Runs the pending SQL, after the password and, when none is stored, a token */
export function MigrateButton({
  access,
  email,
  size,
  variant = 'primary',
}: {
  access: MigrateAccess
  /** The signed-in email, whose password confirms the update */
  email: string
} & Pick<ButtonProps, 'size' | 'variant'>) {
  const dialog = useDialogState<null>()
  const initial: z.input<typeof migrateSchema> = access.hasToken
    ? { currentPassword: '' }
    : { currentPassword: '', accessToken: '', remember: false }
  return (
    <>
      <Button
        size={size}
        variant={variant}
        className='shrink-0'
        onClick={() => dialog.show(null)}
      >
        Cập nhật ngay
      </Button>
      {dialog.state && (
        <FormDialog
          key={dialog.state.session}
          open={dialog.state.open}
          onClose={dialog.hide}
          title='Cập nhật cấu trúc dữ liệu'
          description='Trang quản trị chạy SQL cập nhật trong Supabase thay bạn. Chỉ thêm phần còn thiếu, dữ liệu đang có giữ nguyên.'
          confirmLabel='Cập nhật ngay'
          confirmAs={email}
          schema={migrateSchema}
          initial={initial}
          savedToast={null}
          run={(value) =>
            adminFetch<MigrateAnswer>('/system/migrate', {
              method: 'POST',
              body: value,
            })
          }
          onDone={(answer) => {
            dialog.hide()
            announce(answer)
          }}
        >
          {access.hasToken ? undefined : (
            <>
              <TokenGuide />
              <PasswordField
                name='accessToken'
                label='Access token Supabase'
                autoComplete='new-password'
              />
              {access.canRemember && <RememberField />}
            </>
          )}
        </FormDialog>
      )}
    </>
  )
}
