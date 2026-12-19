'use client'

import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import {
  AdminApiError,
  adminFetch,
  errorMessage,
  setReloginHandler,
} from './admin-fetch'
import { Button } from './button'
import { Dialog } from './dialog'
import { Field } from './field'
import { Input } from './input'
import { resumeDrafts } from './draft-scope'
import { DirtyGuardHost } from './use-dirty-guard'

export interface ReloginProviderProps {
  /** The signed-in person's email, so that only the password has to be typed */
  email?: string
  children: ReactNode
}

/**
 * Hosts the dialogs of the admin kit that belong to no single form: re-login and the
 * dirty guard. When a call answers 401 the dialog opens over the page and the form
 * under it stays mounted with everything typed. All calls waiting on a login share
 * one dialog and all retry once it succeeds.
 */
export function ReloginProvider({
  email = '',
  children,
}: ReloginProviderProps) {
  const [open, setOpen] = useState(false)
  const [emailValue, setEmailValue] = useState(email)
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const waiters = useRef<((ok: boolean) => void)[]>([])
  const id = useId()

  /** Answers everyone waiting and closes */
  const settle = useCallback((ok: boolean) => {
    const waiting = waiters.current
    waiters.current = []
    waiting.forEach((resolve) => resolve(ok))
    setOpen(false)
    setPassword('')
    setError(null)
  }, [])

  useEffect(() => {
    const uninstall = setReloginHandler(
      () =>
        new Promise<boolean>((resolve) => {
          waiters.current.push(resolve)
          setOpen(true)
        })
    )
    return () => {
      uninstall()
      // Whoever still waits gets the original 401 rather than hanging
      const waiting = waiters.current
      waiters.current = []
      waiting.forEach((resolve) => resolve(false))
    }
  }, [])

  /** Signs in again without leaving the page */
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    event.stopPropagation()
    if (submitting) return
    if (emailValue.trim() === '' || password === '') {
      setError('Hãy nhập email và mật khẩu')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      const { user } = await adminFetch<{ user: { id: string } }>(
        '/auth/login',
        {
          method: 'POST',
          body: { email: emailValue.trim(), password },
          retryOn401: false,
        }
      )
      resumeDrafts(user.id)
      settle(true)
    } catch (caught) {
      setPassword('')
      setError(
        caught instanceof AdminApiError ? caught.message : errorMessage(caught)
      )
    } finally {
      setSubmitting(false)
    }
  }

  const formId = `${id}-form`

  return (
    <>
      {children}
      <DirtyGuardHost />
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && !submitting) settle(false)
        }}
        size='sm'
        title='Đăng nhập lại để tiếp tục'
        description='Phiên đăng nhập đã hết hạn. Nội dung bạn đang nhập vẫn còn nguyên trên trang.'
        footer={
          <>
            <Button
              type='button'
              variant='ghost'
              disabled={submitting}
              onClick={() => settle(false)}
            >
              Để sau
            </Button>
            <Button
              type='submit'
              variant='primary'
              form={formId}
              loading={submitting}
            >
              Đăng nhập
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} className='space-y-4' noValidate>
          <Field label='Email' htmlFor={`${id}-email`}>
            <Input
              id={`${id}-email`}
              type='email'
              autoComplete='username'
              value={emailValue}
              autoFocus={email === ''}
              onChange={(event) => setEmailValue(event.target.value)}
            />
          </Field>
          <Field
            label='Mật khẩu'
            htmlFor={`${id}-password`}
            error={error ?? undefined}
          >
            <Input
              id={`${id}-password`}
              type='password'
              autoComplete='current-password'
              value={password}
              autoFocus={email !== ''}
              invalid={error !== null}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
        </form>
      </Dialog>
    </>
  )
}
