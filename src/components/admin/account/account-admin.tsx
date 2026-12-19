'use client'

import { AlertCircle, KeyRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { FormProvider } from 'react-hook-form'
import { z } from 'zod'
import { useLogout } from '~/components/admin/shell/use-logout'
import { RoleBadges } from '~/components/admin/shell/user-menu'
import {
  adminFetch,
  asInlineFailure,
  Button,
  Field,
  FormSection,
  Input,
  PageHeader,
  PasswordField,
  SaveBar,
  TextField,
  useAdminForm,
} from '~/components/admin/ui'
import {
  adminNameSchema,
  PASSWORD_MAX_LENGTH,
  passwordSchema,
} from '~/lib/auth-schema'
import type { AdminSession, OperatorView } from '~/server/auth/session'

export const nameFormSchema = z.object({ name: adminNameSchema })

/** The fields of the password form, on top of what the route itself checks */
export const passwordFormSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, 'Hãy nhập mật khẩu hiện tại')
      .max(PASSWORD_MAX_LENGTH),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .superRefine((value, context) => {
    const next = value.newPassword.normalize('NFC')
    if (next === value.currentPassword.normalize('NFC')) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['newPassword'],
        message: 'Mật khẩu mới phải khác mật khẩu hiện tại',
      })
    }
    if (next !== value.confirmPassword.normalize('NFC')) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['confirmPassword'],
        message: 'Mật khẩu nhập lại chưa khớp',
      })
    }
  })

type PasswordValues = z.infer<typeof passwordFormSchema>

const EMPTY_PASSWORDS: PasswordValues = {
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
}

const NEW_PASSWORD_HELP =
  'Ít nhất 10 ký tự. Một câu ngắn dễ nhớ thường an toàn hơn một từ khó nhớ.'

/**
 * A token that never changes. With one, a clean password form ignores ⌘S meant for
 * the name above it. Its own button handles the clean case in `onSubmit`.
 */
const NO_VERSION = 'password'

/** A value that is shown but cannot be edited here, in the row layout of a field */
function ReadOnlyRow({
  label,
  help,
  children,
}: {
  label: string
  help: string
  children: React.ReactNode
}) {
  return (
    <div className='adm-field adm-field--row'>
      <div className='adm-field-text'>
        <p className='adm-label'>{label}</p>
        <p className='adm-help'>{help}</p>
      </div>
      <div className='adm-field-body'>{children}</div>
    </div>
  )
}

export interface AccountAdminProps {
  user: OperatorView
  roleNames: AdminSession['roleNames']
}

/** Own name, with the email and roles that are shown but not edited here */
function ProfileForm({ user, roleNames }: AccountAdminProps) {
  const f = useAdminForm({
    schema: nameFormSchema,
    initial: { name: user.name },
    updatedAt: user.updatedAt,
    save: async (value) => {
      const saved = await adminFetch<{ user: OperatorView }>('/account', {
        method: 'PATCH',
        body: value,
      })
      return { updatedAt: saved.user.updatedAt }
    },
  })

  return (
    <FormProvider {...f.form}>
      <form onSubmit={f.submit} noValidate>
        <PageHeader title='Tài khoản' savedAt={f.savedAt} />
        <FormSection title='Thông tin của bạn'>
          <TextField
            name='name'
            label='Tên'
            layout='row'
            required
            autoComplete='name'
            help='Hiện ở menu tài khoản và trong Nhật ký, để cả nhóm biết ai đã sửa gì.'
          />
          <Field
            label='Email'
            layout='row'
            help='Dùng để đăng nhập, không đổi được ở đây.'
          >
            <Input value={user.email} readOnly />
          </Field>
          <ReadOnlyRow
            label='Vai trò'
            help={
              user.isOwner
                ? 'Toàn quyền. Chỉ chủ sở hữu khác mới đổi được vai trò của bạn.'
                : 'Chỉ chủ sở hữu mới đổi được vai trò của bạn.'
            }
          >
            <RoleBadges
              admin={{ isOwner: user.isOwner, roleNames }}
              className='min-h-9 items-center'
            />
          </ReadOnlyRow>
        </FormSection>
        <SaveBar {...f.saveBar} />
      </form>
    </FormProvider>
  )
}

interface PasswordFormProps {
  email: string
  /** The first-login form: it has one way forward, and leads to the panel */
  forced: boolean
}

/** Changes own password. This browser stays signed in, every other one is signed out */
function PasswordForm({ email, forced }: PasswordFormProps) {
  const [leaving, setLeaving] = useState(false)
  const logout = useLogout()
  const f = useAdminForm({
    schema: passwordFormSchema,
    initial: EMPTY_PASSWORDS,
    updatedAt: NO_VERSION,
    // The next page is the proof in the forced flow: a toast would die with this one
    savedToast: forced ? null : 'Đã đổi mật khẩu',
    save: async ({ currentPassword, newPassword }) => {
      try {
        await adminFetch('/account', {
          method: 'PATCH',
          body: { currentPassword, newPassword },
        })
      } catch (error) {
        throw asInlineFailure(error)
      }
      return { updatedAt: NO_VERSION }
    },
    onSaved: () => {
      if (forced) {
        setLeaving(true)
        // A full load: the shell comes back with its menu and with fresh data
        window.location.replace('/admin')
      } else {
        // The form must not keep passwords as its 'saved' values
        f.form.reset(EMPTY_PASSWORDS)
      }
    },
  })
  const { errors } = f.form.formState
  const failure = errors.root?.server?.message

  // A wrong password is retyped from the start, so select what is there
  const wrong = errors.currentPassword?.type === 'server'
  const { setFocus } = f.form
  useEffect(() => {
    if (wrong) setFocus('currentPassword', { shouldSelect: true })
  }, [setFocus, wrong])

  return (
    <FormProvider {...f.form}>
      <form
        noValidate
        className={forced ? '' : 'mt-6'}
        onSubmit={(event) => {
          if (f.dirty) {
            void f.submit(event)
            return
          }
          // Untouched, the hook would treat this as nothing to save: say what is missing
          event.preventDefault()
          event.stopPropagation()
          void f.form.trigger(undefined, { shouldFocus: true })
        }}
      >
        <FormSection
          title={forced ? 'Mật khẩu của riêng bạn' : 'Mật khẩu'}
          description={
            forced
              ? undefined
              : 'Sau khi đổi, các thiết bị khác sẽ bị đăng xuất. Thiết bị này vẫn đăng nhập.'
          }
        >
          <PasswordField
            name='currentPassword'
            label={forced ? 'Mật khẩu tạm thời' : 'Mật khẩu hiện tại'}
            help={
              forced
                ? 'Mật khẩu bạn vừa dùng để đăng nhập, do chủ sở hữu gửi cho bạn.'
                : undefined
            }
            layout='row'
            autoComplete='current-password'
            username={email}
          />
          <PasswordField
            name='newPassword'
            label='Mật khẩu mới'
            help={NEW_PASSWORD_HELP}
            layout='row'
            autoComplete='new-password'
          />
          <PasswordField
            name='confirmPassword'
            label='Nhập lại mật khẩu mới'
            help='Để tránh gõ nhầm, vì hệ thống không khôi phục mật khẩu qua email.'
            layout='row'
            autoComplete='new-password'
          />
          <div className='adm-field adm-field--row'>
            <span aria-hidden='true' className='hidden lg:block' />
            <div className='grid gap-3'>
              {failure && (
                <p role='alert' className='adm-error'>
                  <AlertCircle aria-hidden='true' />
                  <span>{failure}</span>
                </p>
              )}
              <div className='flex flex-wrap items-center gap-2'>
                <Button
                  type='submit'
                  variant={forced ? 'primary' : 'secondary'}
                  loading={f.saving || leaving}
                >
                  <KeyRound
                    aria-hidden
                    className='h-4 w-4'
                    strokeWidth={1.75}
                  />
                  {forced ? 'Đặt mật khẩu và tiếp tục' : 'Đổi mật khẩu'}
                </Button>
                {forced && (
                  <Button variant='ghost' onClick={() => logout()}>
                    Đăng xuất
                  </Button>
                )}
              </div>
            </div>
          </div>
        </FormSection>
      </form>
    </FormProvider>
  )
}

/**
 * Tài khoản: name and password. Someone who still holds a temporary password sees
 * only the step that lets them in; every other page sends them back here anyway.
 */
export function AccountAdmin({ user, roleNames }: AccountAdminProps) {
  if (user.mustChangePassword) {
    return (
      <>
        <PageHeader
          title='Đặt mật khẩu mới'
          description={`Chào ${user.name}. Bạn đang dùng mật khẩu tạm thời, hãy đặt mật khẩu của riêng bạn để bắt đầu làm việc.`}
        />
        <PasswordForm email={user.email} forced />
      </>
    )
  }
  return (
    <>
      <ProfileForm user={user} roleNames={roleNames} />
      <PasswordForm email={user.email} forced={false} />
    </>
  )
}
