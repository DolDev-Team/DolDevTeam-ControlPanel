'use client'

import { ComponentProps, forwardRef } from 'react'
import { cn } from '~/lib/utils'
import { useFieldControl } from './field'

export type InputProps = ComponentProps<'input'> & {
  invalid?: boolean
}

/** Text input; picks up id and aria wiring from a surrounding Field */
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { invalid, id, className, 'aria-describedby': ariaDescribedBy, ...props },
  ref
) {
  const field = useFieldControl({ id, invalid, describedBy: ariaDescribedBy })
  return (
    <input
      ref={ref}
      id={field.id}
      aria-invalid={field.invalid || undefined}
      aria-describedby={field.describedBy}
      aria-required={field.required || undefined}
      className={cn('adm-input w-full', className)}
      {...props}
    />
  )
})
