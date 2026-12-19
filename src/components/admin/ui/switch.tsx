'use client'

import * as RadixSwitch from '@radix-ui/react-switch'
import { cn } from '~/lib/utils'
import { useFieldControl } from './field'

export interface SwitchProps {
  checked: boolean
  onCheckedChange: (v: boolean) => void
  disabled?: boolean
  /** The change is being saved: shows a spinner, ignores toggles, keeps focus */
  pending?: boolean
  id?: string
  'aria-label'?: string
  className?: string
}

/** On/off control. State shows by thumb position, never by colour alone. */
export function Switch({
  checked,
  onCheckedChange,
  disabled,
  pending = false,
  id,
  'aria-label': ariaLabel,
  className,
}: SwitchProps) {
  const field = useFieldControl({ id })
  return (
    <RadixSwitch.Root
      id={field.id}
      checked={checked}
      onCheckedChange={(next) => {
        if (!pending) onCheckedChange(next)
      }}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-describedby={field.describedBy}
      aria-busy={pending || undefined}
      data-pending={pending ? '' : undefined}
      className={cn('adm-switch', className)}
    >
      <RadixSwitch.Thumb className='adm-switch-thumb'>
        {pending && <span aria-hidden='true' className='adm-switch-spinner' />}
      </RadixSwitch.Thumb>
    </RadixSwitch.Root>
  )
}
