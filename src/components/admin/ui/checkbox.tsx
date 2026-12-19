'use client'

import * as RadixCheckbox from '@radix-ui/react-checkbox'
import { Check } from 'lucide-react'
import { ReactNode, useId } from 'react'
import { cn } from '~/lib/utils'

export interface CheckboxProps {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  label: ReactNode
  help?: ReactNode
  disabled?: boolean
  className?: string
}

/** A box with its label; the whole line is the target */
export function Checkbox({
  checked,
  onCheckedChange,
  label,
  help,
  disabled,
  className,
}: CheckboxProps) {
  const id = useId()
  return (
    <div className={cn('adm-check', className)}>
      <RadixCheckbox.Root
        id={id}
        checked={checked}
        onCheckedChange={(next) => onCheckedChange(next === true)}
        disabled={disabled}
        aria-describedby={help ? `${id}-help` : undefined}
        className='adm-check-box'
      >
        <RadixCheckbox.Indicator>
          <Check aria-hidden='true' strokeWidth={3} />
        </RadixCheckbox.Indicator>
      </RadixCheckbox.Root>
      <div className='min-w-0'>
        <label htmlFor={id} className='adm-check-label'>
          {label}
        </label>
        {help && (
          <p id={`${id}-help`} className='adm-help'>
            {help}
          </p>
        )}
      </div>
    </div>
  )
}
