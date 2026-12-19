'use client'

import { type ReactNode, useId } from 'react'
import { useFormContext, useWatch } from 'react-hook-form'
import { Field } from './field'
import { initialFieldValue, useFieldError } from './form-fields'
import { Input } from './input'
import { Textarea } from './textarea'

export interface LocalizedFieldProps {
  name: string
  label: string
  /** Keeps the label for screen readers only, where the heading above says it */
  labelHidden?: boolean
  help?: ReactNode
  multiline?: boolean
  required?: boolean
  layout?: 'stacked' | 'row'
  /** Drawn under both inputs, in the same column: a live preview, for example */
  below?: ReactNode
}

const SIDES = [
  { lang: 'vi', label: 'Tiếng Việt', other: 'en', otherLabel: 'tiếng Anh' },
  { lang: 'en', label: 'Tiếng Anh', other: 'vi', otherLabel: 'tiếng Việt' },
] as const

function isFilled(value: unknown): boolean {
  return typeof value === 'string' && value.trim() !== ''
}

function Side({
  name,
  label,
  side,
  multiline,
  invalid,
  id,
}: {
  name: string
  label: string
  side: (typeof SIDES)[number]
  multiline: boolean
  invalid: boolean
  id: string
}) {
  const { register, getValues } = useFormContext()
  const path = `${name}.${side.lang}`
  const error = useFieldError(path)
  const [own, other]: unknown[] = useWatch({
    name: [path, `${name}.${side.other}`],
  })
  const Control = multiline ? Textarea : Input
  return (
    <div className='min-w-0 space-y-1'>
      <label
        htmlFor={id}
        className='block text-[12px] leading-4 text-muted-foreground'
      >
        <span className='sr-only'>{label}, </span>
        {side.label}
      </label>
      <Control
        id={id}
        lang={side.lang}
        invalid={invalid || error !== undefined}
        defaultValue={initialFieldValue(getValues(path))}
        {...register(path)}
      />
      {error && <p className='adm-error'>{error}</p>}
      {!isFilled(own) && isFilled(other) && (
        <p className='adm-help'>Đang dùng bản {side.otherLabel}</p>
      )}
    </div>
  )
}

/**
 * Text in both languages: side by side on large screens, stacked below. An empty side
 * says it falls back to the other language, as the website does.
 */
export function LocalizedField({
  name,
  label,
  labelHidden,
  help,
  multiline = false,
  required,
  layout,
  below,
}: LocalizedFieldProps) {
  const id = useId()
  const error = useFieldError(name)
  return (
    <Field
      label={label}
      labelHidden={labelHidden}
      htmlFor={`${id}-vi`}
      help={help}
      error={error}
      required={required}
      layout={layout}
    >
      <div data-field={name} className='grid gap-3 sm:grid-cols-2'>
        {SIDES.map((side) => (
          <Side
            key={side.lang}
            id={`${id}-${side.lang}`}
            name={name}
            label={label}
            side={side}
            multiline={multiline}
            invalid={error !== undefined}
          />
        ))}
      </div>
      {below}
    </Field>
  )
}
