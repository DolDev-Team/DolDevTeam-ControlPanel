'use client'

import { useRouter } from 'next/navigation'
import {
  adminFetch,
  FormDialog,
  isDeepEqual,
  PasswordField,
  SwitchField,
  TextField,
  toast,
  useDialogState,
} from '~/components/admin/ui'
import type { MenuEntry } from '~/components/admin/ui'
import {
  USER_PASSWORD_MIN_LENGTH,
  appUserFormSchema,
  isBanned,
  newAppUserSchema,
  userTitle,
} from '~/lib/app-users'
import type { AppUser } from '~/lib/app-users'
import { stepUpSchema } from '~/lib/auth-schema'

type Kind = 'edit' | 'ban' | 'unban' | 'revoke' | 'delete'

export type UserAction = { kind: 'create' } | { kind: Kind; user: AppUser }

export interface UserActionsOptions {
  /** `…/env/<env>/app-users`, for adminFetch */
  api: string
  /** Who is signed in: every change asks for their password */
  actorEmail: string
  /** Where the list is, for after someone is deleted */
  listHref: string
}

interface DialogProps extends UserActionsOptions {
  open: boolean
  onClose: () => void
}

function CreateDialog({ open, onClose, api, actorEmail }: DialogProps) {
  const router = useRouter()
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title='Thêm người dùng app'
      description='Tạo tài khoản đăng nhập bằng email trong app. Hãy gửi mật khẩu cho người đó: trang này không gửi thư nào.'
      confirmLabel='Tạo tài khoản'
      confirmAs={actorEmail}
      schema={newAppUserSchema}
      initial={{
        email: '',
        password: '',
        name: '',
        emailConfirmed: true,
        currentPassword: '',
      }}
      savedToast='Đã tạo tài khoản'
      run={(body) =>
        adminFetch<{ user: AppUser }>(api, { method: 'POST', body })
      }
      onDone={() => {
        onClose()
        router.refresh()
      }}
    >
      <TextField
        name='email'
        label='Email'
        type='email'
        required
        autoComplete='off'
      />
      <PasswordField
        name='password'
        label='Mật khẩu của tài khoản mới'
        autoComplete='new-password'
        help={`Ít nhất ${USER_PASSWORD_MIN_LENGTH} ký tự. App có thể đòi mật khẩu mạnh hơn.`}
      />
      <TextField name='name' label='Tên hiển thị' autoComplete='off' />
      <SwitchField
        name='emailConfirmed'
        label='Xác nhận email luôn'
        help='Bật thì đăng nhập được ngay. Tắt thì tài khoản chờ đến khi email được xác nhận.'
        layout='row'
      />
    </FormDialog>
  )
}

function EditDialog({
  open,
  onClose,
  api,
  actorEmail,
  user,
}: DialogProps & { user: AppUser }) {
  const router = useRouter()
  const before = {
    email: user.email ?? '',
    name: user.name ?? '',
    password: '',
    confirmEmail: false,
    currentPassword: '',
  }
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={`Sửa ${userTitle(user)}`}
      description='Thay đổi có hiệu lực ngay trong app. Đặt mật khẩu mới thì người này bị đăng xuất khỏi mọi thiết bị.'
      confirmLabel='Lưu thay đổi'
      confirmAs={actorEmail}
      schema={appUserFormSchema(user)}
      initial={before}
      canConfirm={(values) =>
        !isDeepEqual({ ...values, currentPassword: '' }, before)
      }
      run={({ currentPassword, email, name, password, confirmEmail }) =>
        adminFetch<{ user: AppUser }>(`${api}/${user.id}`, {
          method: 'PATCH',
          body: {
            currentPassword,
            ...(email !== '' && email !== user.email ? { email } : {}),
            ...(name !== before.name ? { name } : {}),
            ...(password !== '' ? { password } : {}),
            ...(confirmEmail ? { confirmEmail } : {}),
          },
        })
      }
      onDone={() => {
        onClose()
        router.refresh()
      }}
    >
      <TextField
        name='email'
        label='Email'
        type='email'
        required={user.email !== null}
        autoComplete='off'
        help='Email mới dùng được ngay để đăng nhập, không có thư xác nhận nào được gửi.'
      />
      <TextField name='name' label='Tên hiển thị' autoComplete='off' />
      <PasswordField
        name='password'
        label='Mật khẩu mới'
        required={false}
        autoComplete='new-password'
        help='Để trống thì giữ mật khẩu cũ.'
      />
      {user.email !== null && user.emailConfirmedAt === null && (
        <SwitchField
          name='confirmEmail'
          label='Xác nhận email giúp người này'
          help='Không bỏ xác nhận lại được.'
          layout='row'
        />
      )}
    </FormDialog>
  )
}

interface Confirmation {
  title: (name: string) => string
  description: string
  confirmLabel: string
  tone: 'primary' | 'danger'
  /** What follows the account's id in the address */
  path: string
  method: 'POST' | 'DELETE'
  done: string
}

const CONFIRMATIONS: Record<Exclude<Kind, 'edit'>, Confirmation> = {
  ban: {
    title: (name) => `Khoá ${name}?`,
    description:
      'Người này không đăng nhập và không gia hạn phiên được nữa, cho đến khi bạn mở khoá. Thiết bị đang mở app còn dùng được tới khi token hết hạn, thường không quá 1 giờ.',
    confirmLabel: 'Khoá tài khoản',
    tone: 'danger',
    path: '/ban',
    method: 'POST',
    done: 'Đã khoá tài khoản',
  },
  unban: {
    title: (name) => `Mở khoá ${name}?`,
    description: 'Người này đăng nhập lại được ngay.',
    confirmLabel: 'Mở khoá',
    tone: 'primary',
    path: '/ban',
    method: 'DELETE',
    done: 'Đã mở khoá tài khoản',
  },
  revoke: {
    title: (name) => `Đăng xuất ${name} khỏi mọi thiết bị?`,
    description:
      'Mọi phiên của người này bị thu hồi, họ phải đăng nhập lại. Thiết bị đang mở app còn dùng được tới khi token hết hạn, thường không quá 1 giờ.',
    confirmLabel: 'Thu hồi phiên',
    tone: 'primary',
    path: '/revoke-sessions',
    method: 'POST',
    done: 'Đã thu hồi phiên',
  },
  delete: {
    title: (name) => `Xoá ${name}?`,
    description:
      'Tài khoản bị xoá vĩnh viễn, cùng mọi dữ liệu mà cơ sở dữ liệu của app gắn với nó. Không khôi phục được. Muốn chặn tạm thời thì hãy khoá.',
    confirmLabel: 'Xoá vĩnh viễn',
    tone: 'danger',
    path: '',
    method: 'DELETE',
    done: 'Đã xoá tài khoản',
  },
}

function ConfirmAction({
  open,
  onClose,
  api,
  actorEmail,
  listHref,
  user,
  kind,
}: DialogProps & { user: AppUser; kind: Exclude<Kind, 'edit'> }) {
  const router = useRouter()
  const { title, description, confirmLabel, tone, path, method, done } =
    CONFIRMATIONS[kind]
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={title(userTitle(user))}
      description={description}
      confirmLabel={confirmLabel}
      tone={tone}
      confirmAs={actorEmail}
      schema={stepUpSchema}
      initial={{ currentPassword: '' }}
      savedToast={null}
      run={(body) =>
        adminFetch<{ sessionsEnded?: number | null } | null>(
          `${api}/${user.id}${path}`,
          { method, body }
        )
      }
      onDone={(result) => {
        const ended = result?.sessionsEnded
        toast({
          title: done,
          description:
            typeof ended === 'number'
              ? `${ended} phiên đã kết thúc.`
              : undefined,
          tone: 'success',
        })
        onClose()
        if (kind === 'delete') router.push(listHref)
        router.refresh()
      }}
    />
  )
}

/** What can be done to the accounts of an app, for their list and for their own pages */
export function useUserActions(options: UserActionsOptions) {
  const { state, show, hide } = useDialogState<UserAction>()
  const action = state?.value
  const props = { ...options, open: state?.open ?? false, onClose: hide }
  const key = `action-${state?.session}`

  const menuFor = (user: AppUser): MenuEntry[] => {
    const open = (kind: Kind) => () => show({ kind, user })
    return [
      { label: 'Sửa tài khoản', onSelect: open('edit') },
      { label: 'Thu hồi phiên', onSelect: open('revoke') },
      'separator',
      isBanned(user)
        ? { label: 'Mở khoá', onSelect: open('unban') }
        : { label: 'Khoá tài khoản', onSelect: open('ban') },
      { label: 'Xoá tài khoản', tone: 'danger', onSelect: open('delete') },
    ]
  }

  return {
    show,
    menuFor,
    dialog: !action ? null : action.kind === 'create' ? (
      <CreateDialog key={key} {...props} />
    ) : action.kind === 'edit' ? (
      <EditDialog key={key} {...props} user={action.user} />
    ) : (
      <ConfirmAction
        key={key}
        {...props}
        user={action.user}
        kind={action.kind}
      />
    ),
  }
}
