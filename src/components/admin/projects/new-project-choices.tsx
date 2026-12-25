'use client'

import { cn } from '~/lib/utils'

export interface Choice<T extends string> {
  value: T
  label: string
  help: string
}

/** One of a few ways to go on, each with a sentence. Arrow keys move between them */
export function ChoiceCards<T extends string>({
  name,
  label,
  choices,
  value,
  onChange,
  disabled,
}: {
  name: string
  /** Read out to screen readers; the heading above already shows it */
  label: string
  choices: Choice<T>[]
  value: T
  onChange: (value: T) => void
  disabled?: boolean
}) {
  return (
    <fieldset data-field={name} className='grid gap-3 sm:grid-cols-2'>
      <legend className='sr-only'>{label}</legend>
      {choices.map((choice) => (
        <label
          key={choice.value}
          className={cn(
            'flex cursor-pointer items-start gap-3 rounded-[10px] border p-4 transition-colors [transition-duration:120ms]',
            choice.value === value ? 'border-primary' : 'border-border'
          )}
        >
          <input
            type='radio'
            name={name}
            value={choice.value}
            checked={choice.value === value}
            disabled={disabled}
            onChange={() => onChange(choice.value)}
            className='mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand)]'
          />
          <span className='min-w-0'>
            <span className='block text-[14px] font-medium leading-5'>
              {choice.label}
            </span>
            <span className='adm-help block'>{choice.help}</span>
          </span>
        </label>
      ))}
    </fieldset>
  )
}
