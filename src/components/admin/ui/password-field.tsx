'use client'

import { Eye, EyeOff } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { useFormContext } from 'react-hook-form'
import { Field } from './field'
import { useFieldError } from './form-fields'
import { Input } from './input'

export interface PasswordFieldProps {
  name: string
  label: ReactNode
  help?: ReactNode
  layout?: 'stacked' | 'row'
  autoComplete: 'current-password' | 'new-password'
  /**
   * The signed-in email, for a field asking for this person's own password. It
   * tells a password manager which saved entry to offer, and keeps it from
   * filling another field of the form as the username.
   */
  username?: string
  /** False where leaving it empty keeps the old one. Default true */
  required?: boolean
}

/** A password input bound to the surrounding form, with show/hide and Caps Lock */
export function PasswordField({
  name,
  label,
  help,
  layout,
  autoComplete,
  username,
  required = true,
}: PasswordFieldProps) {
  const { register } = useFormContext()
  const error = useFieldError(name)
  const [shown, setShown] = useState(false)
  const [capsLock, setCapsLock] = useState(false)
  const Icon = shown ? EyeOff : Eye

  return (
    <Field
      label={label}
      help={capsLock ? 'Caps Lock đang bật' : help}
      error={error}
      required={required}
      layout={layout}
    >
      <div className='relative self-start'>
        {username && (
          <input
            type='text'
            hidden
            readOnly
            autoComplete='username'
            value={username}
          />
        )}
        <Input
          {...register(name)}
          type={shown ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoCapitalize='none'
          autoCorrect='off'
          spellCheck={false}
          className='pr-11'
          onKeyUp={(event) => setCapsLock(event.getModifierState('CapsLock'))}
        />
        <button
          type='button'
          aria-label={shown ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          aria-pressed={shown}
          onClick={() => setShown((value) => !value)}
          className='absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-[10px] text-muted-foreground outline-offset-[-2px] transition-colors [transition-duration:120ms] hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:w-11'
        >
          <Icon aria-hidden className='h-4 w-4' strokeWidth={1.75} />
        </button>
      </div>
    </Field>
  )
}
