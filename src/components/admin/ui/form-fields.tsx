'use client'

import type { ReactNode } from 'react'
import {
  get,
  useController,
  useFormContext,
  useFormState,
} from 'react-hook-form'
import { Field } from './field'
import { Input } from './input'
import { Select, type SelectOption } from './select'
import { Switch } from './switch'
import { Textarea } from './textarea'

/** Props shared by the bound fields */
interface BoundFieldProps {
  name: string
  label: ReactNode
  help?: ReactNode
  required?: boolean
  layout?: 'stacked' | 'row'
}

export interface TextFieldProps extends BoundFieldProps {
  type?: string
  placeholder?: string
  autoComplete?: string
  disabled?: boolean
  readOnly?: boolean
  /**
   * What an emptied field holds, for fields with no text. Use 'null' with a
   * `clearable` schema, so clearing a value returns the form to clean.
   */
  emptyAs?: 'null' | 'undefined'
}

export interface TextareaFieldProps extends BoundFieldProps {
  placeholder?: string
  disabled?: boolean
  rows?: number
  emptyAs?: 'null' | 'undefined'
}

export interface SelectFieldProps extends BoundFieldProps {
  options: SelectOption[]
  placeholder?: string
  disabled?: boolean
}

export interface SwitchFieldProps {
  name: string
  label: ReactNode
  help?: ReactNode
  layout?: 'stacked' | 'row'
  disabled?: boolean
}

/** The message of one field */
export function useFieldError(name: string): string | undefined {
  const { errors } = useFormState({ name })
  const error: unknown = get(errors, name)
  if (typeof error !== 'object' || error === null) return undefined
  const { message, root } = error as {
    message?: unknown
    root?: { message?: unknown }
  }
  if (typeof message === 'string') return message
  return typeof root?.message === 'string' ? root.message : undefined
}

/** register options that turn an empty input into null or undefined */
function emptyOption(
  emptyAs: 'null' | 'undefined' | undefined,
  asNumber = false
) {
  if (!emptyAs) return asNumber ? { valueAsNumber: true } : {}
  const empty = emptyAs === 'null' ? null : undefined
  return {
    setValueAs: (value: unknown) => {
      if (value === '' || value === null || value === undefined) return empty
      return asNumber ? Number(value) : value
    },
  }
}

/**
 * The stored value for the server's HTML. register only fills a field once hydrated,
 * so without it every form paints empty first and anything typed in that moment
 * ends up mixed with the value.
 */
export function initialFieldValue(value: unknown): string | number | undefined {
  const isText = typeof value === 'string'
  return isText || (typeof value === 'number' && !Number.isNaN(value))
    ? value
    : undefined
}

/** A text input bound to the surrounding form */
export function TextField({
  name,
  label,
  help,
  required,
  layout,
  type = 'text',
  placeholder,
  autoComplete,
  disabled,
  readOnly,
  emptyAs,
}: TextFieldProps) {
  const { register, getValues } = useFormContext()
  const error = useFieldError(name)
  return (
    <Field
      label={label}
      help={help}
      error={error}
      required={required}
      layout={layout}
    >
      <Input
        type={type}
        placeholder={placeholder}
        autoComplete={autoComplete}
        disabled={disabled}
        readOnly={readOnly}
        defaultValue={initialFieldValue(getValues(name))}
        {...register(name, emptyOption(emptyAs, type === 'number'))}
      />
    </Field>
  )
}

/** A growing multi-line input bound to the surrounding form */
export function TextareaField({
  name,
  label,
  help,
  required,
  layout,
  placeholder,
  disabled,
  rows,
  emptyAs,
}: TextareaFieldProps) {
  const { register, getValues } = useFormContext()
  const error = useFieldError(name)
  return (
    <Field
      label={label}
      help={help}
      error={error}
      required={required}
      layout={layout}
    >
      <Textarea
        placeholder={placeholder}
        disabled={disabled}
        rows={rows}
        defaultValue={initialFieldValue(getValues(name))}
        {...register(name, emptyOption(emptyAs))}
      />
    </Field>
  )
}

/** A dropdown bound to the surrounding form */
export function SelectField({
  name,
  label,
  help,
  required,
  layout,
  options,
  placeholder,
  disabled,
}: SelectFieldProps) {
  const { field } = useController({ name })
  const error = useFieldError(name)
  return (
    <Field
      label={label}
      help={help}
      error={error}
      required={required}
      layout={layout}
    >
      <div data-field={name}>
        <Select
          value={typeof field.value === 'string' ? field.value : undefined}
          onValueChange={field.onChange}
          options={options}
          placeholder={placeholder}
          disabled={disabled}
        />
      </div>
    </Field>
  )
}

/** An on/off switch bound to the surrounding form */
export function SwitchField({
  name,
  label,
  help,
  layout = 'row',
  disabled,
}: SwitchFieldProps) {
  const { field } = useController({ name })
  const error = useFieldError(name)
  return (
    <Field label={label} help={help} error={error} layout={layout}>
      <div data-field={name} className='min-h-9 flex items-center'>
        <Switch
          checked={field.value === true}
          onCheckedChange={field.onChange}
          disabled={disabled}
        />
      </div>
    </Field>
  )
}
