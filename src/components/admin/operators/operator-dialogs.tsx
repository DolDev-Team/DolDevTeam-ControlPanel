'use client'

import type { z } from 'zod'
import {
  adminFetch,
  Button,
  Dialog,
  FormDialog,
  isDeepEqual,
  TextField,
} from '~/components/admin/ui'
import {
  newOperatorSchema,
  operatorChangesSchema,
  stepUpSchema,
} from '~/lib/auth-schema'
import type { OperatorView } from '~/server/auth/session'
import { AccessFields } from './access-fields'
import { isTemporarilyLocked } from './people'
import type { OperatorRow, ProjectOption, RoleOption } from './people'

/** A password that was just issued, for the one time it is shown */
export interface IssuedPassword {
  user: OperatorView
  oneTimePassword: string
}

const editOperatorSchema = operatorChangesSchema
  .omit({ expectedUpdatedAt: true, isActive: true })
  .required()

type EditOperatorForm = z.input<typeof editOperatorSchema>

interface DialogBase {
  open: boolean
  onClose: () => void
  actorEmail: string
}

interface AccessOptions {
  roles: RoleOption[]
  projects: ProjectOption[]
}

interface OperatorDialogBase extends DialogBase {
  user: OperatorRow
}

/** Adds a person. The password is made by the server and comes back once */
export function AddOperatorDialog({
  open,
  onClose,
  actorEmail,
  isOwner,
  onCreated,
  ...options
}: DialogBase &
  AccessOptions & {
    isOwner: boolean
    onCreated: (issued: IssuedPassword) => void
  }) {
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size='lg'
      title='Thêm người vận hành'
      description='Hệ thống tạo một mật khẩu tạm thời để bạn gửi cho người này. Họ sẽ tự đặt mật khẩu mới khi đăng nhập lần đầu.'
      confirmLabel='Tạo tài khoản'
      confirmAs={actorEmail}
      schema={newOperatorSchema}
      initial={{
        name: '',
        email: '',
        isOwner,
        assignments: [],
        currentPassword: '',
      }}
      savedToast={null}
      run={(value) =>
        adminFetch<IssuedPassword>('/operators', {
          method: 'POST',
          body: value,
        })
      }
      onDone={onCreated}
    >
      <TextField name='name' label='Họ và tên' required autoComplete='off' />
      <TextField
        name='email'
        label='Email'
        type='email'
        required
        autoComplete='off'
        help='Người này dùng email để đăng nhập. Hệ thống không gửi thư nào cả.'
      />
      <AccessFields {...options} />
    </FormDialog>
  )
}

/** Changes a name and what someone may do */
export function EditOperatorDialog({
  open,
  onClose,
  actorEmail,
  user,
  onSaved,
  ...options
}: OperatorDialogBase &
  AccessOptions & { onSaved: (user: OperatorRow) => void }) {
  const before: EditOperatorForm = {
    name: user.name,
    isOwner: user.isOwner,
    assignments: user.assignments,
    currentPassword: '',
  }
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size='lg'
      title={`Sửa quyền của ${user.name}`}
      description='Vai trò mới có hiệu lực ngay. Đổi quyền chủ sở hữu thì người này bị đăng xuất và phải đăng nhập lại.'
      confirmLabel='Lưu thay đổi'
      confirmAs={actorEmail}
      schema={editOperatorSchema}
      initial={before}
      canConfirm={(values) =>
        !isDeepEqual({ ...values, currentPassword: '' }, before)
      }
      run={async (value, expected) => {
        const saved = await adminFetch<OperatorView>(`/operators/${user.id}`, {
          method: 'PATCH',
          body: { ...value, expectedUpdatedAt: expected ?? user.updatedAt },
        })
        return {
          ...saved,
          assignments: value.isOwner ? [] : value.assignments,
        }
      }}
      onDone={onSaved}
    >
      <TextField name='name' label='Họ và tên' required autoComplete='off' />
      <AccessFields {...options} />
    </FormDialog>
  )
}

/** Replaces someone's password: old one dead, sessions ended, any lock cleared */
export function ResetPasswordDialog({
  open,
  onClose,
  actorEmail,
  user,
  onIssued,
}: OperatorDialogBase & { onIssued: (issued: IssuedPassword) => void }) {
  const lockNote = isTemporarilyLocked(user)
    ? ' Tài khoản đang tạm khoá do nhập sai mật khẩu nhiều lần, việc này cũng mở khoá ngay.'
    : ''
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={`Đặt lại mật khẩu của ${user.name}?`}
      description={`Mật khẩu cũ ngừng hoạt động và ${user.name} bị đăng xuất khỏi mọi thiết bị. Bạn sẽ nhận một mật khẩu tạm thời để gửi cho họ.${lockNote}`}
      confirmLabel='Đặt lại mật khẩu'
      confirmAs={actorEmail}
      schema={stepUpSchema}
      initial={{ currentPassword: '' }}
      savedToast={null}
      run={(value) =>
        adminFetch<IssuedPassword>(`/operators/${user.id}/reset-password`, {
          method: 'POST',
          body: value,
        })
      }
      onDone={onIssued}
    />
  )
}

/** Turns an account off or back on, without touching anything else about it */
export function ToggleActiveDialog({
  open,
  onClose,
  actorEmail,
  user,
  onSaved,
}: OperatorDialogBase & { onSaved: (user: OperatorRow) => void }) {
  const deactivating = user.isActive
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={
        deactivating
          ? `Vô hiệu hoá tài khoản của ${user.name}?`
          : `Kích hoạt lại tài khoản của ${user.name}?`
      }
      description={
        deactivating
          ? `${user.name} bị đăng xuất ngay và không đăng nhập được nữa. Nhật ký và các vai trò vẫn được giữ nguyên, và bạn có thể kích hoạt lại bất cứ lúc nào.`
          : `${user.name} đăng nhập lại được bằng mật khẩu đang có. Nếu họ đã quên, hãy đặt lại mật khẩu sau bước này.`
      }
      confirmLabel={deactivating ? 'Vô hiệu hoá' : 'Kích hoạt lại'}
      tone={deactivating ? 'danger' : 'primary'}
      confirmAs={actorEmail}
      schema={stepUpSchema}
      initial={{ currentPassword: '' }}
      savedToast={
        deactivating ? 'Đã vô hiệu hoá tài khoản' : 'Đã kích hoạt lại'
      }
      run={async (value, expected) => ({
        ...(await adminFetch<OperatorView>(`/operators/${user.id}`, {
          method: 'PATCH',
          body: {
            ...value,
            isActive: !deactivating,
            expectedUpdatedAt: expected ?? user.updatedAt,
          },
        })),
        assignments: user.assignments,
      })}
      onDone={onSaved}
    />
  )
}

/** Removes an account for good */
export function DeleteOperatorDialog({
  open,
  onClose,
  actorEmail,
  user,
  onDeleted,
}: OperatorDialogBase & { onDeleted: (id: string) => void }) {
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={`Xoá tài khoản của ${user.name}?`}
      description={`Không thể hoàn tác. ${user.name} bị đăng xuất ngay và không đăng nhập lại được. Nhật ký vẫn giữ những thao tác họ đã làm. Nếu chỉ muốn tạm ngừng, hãy chọn Vô hiệu hoá.`}
      confirmLabel='Xoá tài khoản'
      tone='danger'
      confirmAs={actorEmail}
      schema={stepUpSchema}
      initial={{ currentPassword: '' }}
      savedToast='Đã xoá tài khoản'
      run={(value) =>
        adminFetch(`/operators/${user.id}`, { method: 'DELETE', body: value })
      }
      onDone={() => onDeleted(user.id)}
    />
  )
}

/**
 * Why the actions that would need a password are not offered on one's own row. The
 * server refuses them too; saying so here spares typing a password to hear it.
 */
export function SelfChangeDialog({
  open,
  onClose,
  soleOwner,
  onAddOwner,
}: {
  open: boolean
  onClose: () => void
  soleOwner: boolean
  onAddOwner: () => void
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      size='sm'
      title='Không thể tự đổi quyền hay tự khoá mình'
      description={
        soleOwner
          ? 'Bạn đang là chủ sở hữu duy nhất, và trang quản trị phải luôn còn ít nhất một chủ sở hữu đang hoạt động. Muốn chuyển quyền, hãy thêm một chủ sở hữu mới, đăng nhập bằng tài khoản đó rồi đổi quyền của bạn.'
          : 'Quy tắc này giữ cho trang quản trị luôn có người nắm quyền. Một chủ sở hữu khác có thể làm việc đó cho bạn.'
      }
      footer={
        <>
          <Button variant={soleOwner ? 'ghost' : 'primary'} onClick={onClose}>
            Đã hiểu
          </Button>
          {soleOwner && (
            <Button variant='primary' onClick={onAddOwner}>
              Thêm chủ sở hữu
            </Button>
          )}
        </>
      }
    />
  )
}
