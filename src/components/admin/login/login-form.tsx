'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import * as CheckboxPrimitive from '@radix-ui/react-checkbox'
import { AlertCircle, Check, Eye, EyeOff } from 'lucide-react'
import {
  FormEvent,
  KeyboardEvent,
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
} from 'react'
import { Resolver, useForm } from 'react-hook-form'
import {
  adminFetch,
  AdminApiError,
  errorMessage,
} from '~/components/admin/ui/admin-fetch'
import { Button } from '~/components/admin/ui/button'
import { resumeDrafts } from '~/components/admin/ui/draft-scope'
import { Field } from '~/components/admin/ui/field'
import { Input } from '~/components/admin/ui/input'
import { isComposingEnter } from '~/components/admin/ui/shortcut'
import { loginSchema } from '~/lib/auth-schema'
import type { LoginForm as LoginValues } from '~/lib/auth-schema'
import { viErrorMap } from '~/lib/schema'
import { ForgotPassword } from './forgot-password'

const resolver = zodResolver(loginSchema, {
  errorMap: viErrorMap,
}) as unknown as Resolver<LoginValues>

/** An origin stays secure or not for the life of the page */
const neverChanges = () => () => undefined

/**
 * Email, password and remember me. `nextPath` has already been through
 * safeAdminPath on the server; this form never reads the address bar. No draft is
 * kept, and method='post' keeps a password out of the URL if scripts fail to load.
 */
export function LoginForm({ nextPath }: { nextPath: string }) {
  // Email and password have no default on purpose: a default would overwrite what
  // a password manager filled in before the page became interactive.
  const form = useForm<LoginValues>({
    resolver,
    defaultValues: { remember: false },
  })
  const { errors } = form.formState
  const [showPassword, setShowPassword] = useState(false)
  const [capsLock, setCapsLock] = useState(false)
  const [remember, setRemember] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const insecure = useSyncExternalStore(
    neverChanges,
    () => !window.isSecureContext,
    () => false
  )
  const rememberId = useId()
  const formErrorId = useId()

  // A page restored from the back/forward cache must not stay on its spinner
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setSubmitting(false)
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [])

  const send = form.handleSubmit(async (values) => {
    setFormError(null)
    setSubmitting(true)
    setShowPassword(false)
    try {
      const { user } = await adminFetch<{ user: { id: string } }>(
        '/auth/login',
        { method: 'POST', body: values, retryOn401: false }
      )
      // Forms left open in other tabs may store drafts again
      resumeDrafts(user.id)
      // A full load: the shell and its data start clean, and Back cannot return here
      window.location.replace(nextPath)
    } catch (error) {
      setSubmitting(false)
      const fieldErrors =
        error instanceof AdminApiError ? error.fieldErrors : undefined
      if (fieldErrors?.email?.[0]) {
        form.setError('email', { message: fieldErrors.email[0] })
      } else if (fieldErrors?.password?.[0]) {
        form.setError('password', { message: fieldErrors.password[0] })
      } else {
        setFormError(errorMessage(error))
      }
      form.setFocus('password', { shouldSelect: true })
    }
  })

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return
    // Browsers can autofill without firing a change event
    const filled = new FormData(event.currentTarget)
    form.setValue('email', String(filled.get('email') ?? ''))
    form.setValue('password', String(filled.get('password') ?? ''))
    void send(event)
  }

  /** Enter that only confirms a Telex or VNI syllable must not submit */
  const onFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (isComposingEnter(event)) event.preventDefault()
  }

  const clearFormError = () => {
    if (formError) setFormError(null)
  }
  const emailField = form.register('email', { onChange: clearFormError })
  const passwordField = form.register('password', { onChange: clearFormError })

  return (
    <form
      method='post'
      onSubmit={submit}
      noValidate
      className='mt-8 grid gap-4'
    >
      {insecure && (
        <p
          role='note'
          className='rounded-[10px] bg-[var(--warn-bg)] px-3 py-2 text-[13px] leading-5 text-[var(--warn)]'
        >
          Trang này đang mở qua http nên trình duyệt có thể từ chối phiên đăng
          nhập và đưa bạn trở lại đây. Hãy mở trang bằng https.
        </p>
      )}
      <Field label='Email' error={errors.email?.message}>
        <Input
          {...emailField}
          type='email'
          autoComplete='username'
          autoCapitalize='none'
          autoCorrect='off'
          spellCheck={false}
          inputMode='email'
          autoFocus
          onKeyDown={onFieldKeyDown}
        />
      </Field>
      <Field
        label='Mật khẩu'
        error={errors.password?.message}
        help={capsLock ? 'Caps Lock đang bật' : undefined}
      >
        <div className='relative'>
          <Input
            {...passwordField}
            type={showPassword ? 'text' : 'password'}
            autoComplete='current-password'
            autoCapitalize='none'
            autoCorrect='off'
            spellCheck={false}
            invalid={Boolean(errors.password || formError) || undefined}
            aria-describedby={formError ? formErrorId : undefined}
            className='pr-11'
            onKeyDown={onFieldKeyDown}
            onKeyUp={(event) => setCapsLock(event.getModifierState('CapsLock'))}
          />
          <button
            type='button'
            aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((value) => !value)}
            className='absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-[10px] text-muted-foreground outline-offset-[-2px] transition-colors [transition-duration:120ms] hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:w-11'
          >
            {showPassword ? (
              <EyeOff aria-hidden className='h-4 w-4' strokeWidth={1.75} />
            ) : (
              <Eye aria-hidden className='h-4 w-4' strokeWidth={1.75} />
            )}
          </button>
        </div>
      </Field>
      <div className='relative flex flex-wrap items-center justify-between gap-x-4 gap-y-1'>
        <label
          htmlFor={rememberId}
          className='flex cursor-pointer items-center gap-2 text-[13px] leading-[18px] [@media(pointer:coarse)]:min-h-[44px]'
        >
          <CheckboxPrimitive.Root
            id={rememberId}
            checked={remember}
            onCheckedChange={(checked) => {
              const value = checked === true
              setRemember(value)
              form.setValue('remember', value)
            }}
            className='flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-[var(--input-strong)] bg-surface text-white transition-colors [transition-duration:120ms] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[state=checked]:border-brand-deep data-[state=checked]:bg-brand-deep'
          >
            <CheckboxPrimitive.Indicator>
              <Check aria-hidden className='h-3 w-3' strokeWidth={3} />
            </CheckboxPrimitive.Indicator>
          </CheckboxPrimitive.Root>
          Ghi nhớ đăng nhập 30 ngày
        </label>
        <ForgotPassword />
      </div>
      {/* The line is always reserved, so the button does not jump */}
      <div id={formErrorId} role='alert' className='min-h-[20px]'>
        {formError && (
          <p className='adm-error'>
            <AlertCircle aria-hidden='true' />
            <span>{formError}</span>
          </p>
        )}
      </div>
      <Button
        type='submit'
        variant='primary'
        loading={submitting}
        className='w-full'
      >
        Đăng nhập
      </Button>
    </form>
  )
}
