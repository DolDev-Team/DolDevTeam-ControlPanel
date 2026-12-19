'use client'

import * as RadixSelect from '@radix-ui/react-select'
import { Check, ChevronDown } from 'lucide-react'
import { useRef, useState } from 'react'
import { cn } from '~/lib/utils'
import { useFieldControl } from './field'

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SelectProps {
  value?: string
  onValueChange: (v: string) => void
  options: SelectOption[]
  placeholder?: string
  disabled?: boolean
  invalid?: boolean
  id?: string
  'aria-label'?: string
  className?: string
}

/** Single-choice dropdown; picks up id and aria wiring from a surrounding Field */
export function Select({
  value,
  onValueChange,
  options,
  placeholder = 'Chọn…',
  disabled,
  invalid,
  id,
  'aria-label': ariaLabel,
  className,
}: SelectProps) {
  const field = useFieldControl({ id, invalid })
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [container, setContainer] = useState<HTMLElement | null>(null)

  /**
   * Inside a dialog the list portals into that dialog. Radix Select 2.4 installs
   * its own copies of DismissableLayer and FocusScope, separate from Dialog's, so
   * the dialog would otherwise treat the list as outside itself: it keeps focus,
   * and arrow keys and Enter never reach the list.
   */
  function handleOpenChange(next: boolean) {
    setOpen(next)
    if (!next) return
    const dialog = triggerRef.current?.closest<HTMLElement>(
      '[role="dialog"], [role="alertdialog"]'
    )
    setContainer(dialog ?? null)
  }

  return (
    <RadixSelect.Root
      open={open}
      value={value}
      onValueChange={onValueChange}
      onOpenChange={handleOpenChange}
      disabled={disabled}
    >
      <RadixSelect.Trigger
        ref={triggerRef}
        id={field.id}
        aria-label={ariaLabel}
        aria-invalid={field.invalid || undefined}
        aria-describedby={field.describedBy}
        aria-required={field.required || undefined}
        className={cn('adm-select-trigger w-full', className)}
      >
        <span>
          <RadixSelect.Value placeholder={placeholder} />
        </span>
        <ChevronDown aria-hidden='true' />
      </RadixSelect.Trigger>
      <RadixSelect.Portal container={container ?? undefined}>
        <RadixSelect.Content
          position='popper'
          sideOffset={4}
          collisionPadding={8}
          className='admin-portal adm-popover adm-select-content'
          // A dialog underneath sees Escape first and marks it handled (see Dialog)
          onEscapeKeyDown={() => setOpen(false)}
        >
          <RadixSelect.Viewport>
            {options.map((option) => (
              <RadixSelect.Item
                key={option.value}
                value={option.value}
                disabled={option.disabled}
                className='adm-option adm-option--select'
              >
                <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
                <RadixSelect.ItemIndicator className='adm-option-check'>
                  <Check aria-hidden='true' />
                </RadixSelect.ItemIndicator>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  )
}
