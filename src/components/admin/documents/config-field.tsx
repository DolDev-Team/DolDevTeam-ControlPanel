'use client'

import { useSyncExternalStore } from 'react'
import { useController, useFormContext } from 'react-hook-form'
import {
  Button,
  Field,
  initialFieldValue,
  Input,
  Select,
  Textarea,
  useFieldError,
} from '~/components/admin/ui'
import type { FieldDef, FieldValue } from '~/lib/fields'
import { formatFieldValue, fromLocalInput, toLocalInput } from '~/lib/fields'

/** Select refuses an empty value, and null is what an unset field stores */
const UNSET = '~'

const NUMBER = /^-?\d+(?:[.,]\d+)?$/

/**
 * What a typed number means. A plain text box, not type='number': that one reports a
 * typo as an empty box, and here an empty box means "use the fallback".
 */
export function readNumber(text: unknown): number | null {
  if (typeof text === 'number') return text
  const clean = typeof text === 'string' ? text.trim() : ''
  if (clean === '') return null
  return NUMBER.test(clean) ? Number(clean.replace(',', '.')) : Number.NaN
}

function ChoiceInput({
  name,
  options,
  unset,
  disabled,
}: {
  name: string
  options: { value: string; label: string }[]
  unset: string
  disabled: boolean
}) {
  const { field } = useController({ name })
  return (
    <div data-field={name}>
      <Select
        value={typeof field.value === 'string' ? field.value : UNSET}
        onValueChange={(value) =>
          field.onChange(value === UNSET ? null : value)
        }
        options={[{ value: UNSET, label: unset }, ...options]}
        disabled={disabled}
      />
    </div>
  )
}

function BooleanInput({
  name,
  unset,
  disabled,
}: {
  name: string
  unset: string
  disabled: boolean
}) {
  const { field } = useController({ name })
  return (
    <div data-field={name}>
      <Select
        value={typeof field.value === 'boolean' ? String(field.value) : UNSET}
        onValueChange={(value) =>
          field.onChange(value === UNSET ? null : value === 'true')
        }
        options={[
          { value: UNSET, label: unset },
          { value: 'true', label: 'Bật' },
          { value: 'false', label: 'Tắt' },
        ]}
        disabled={disabled}
      />
    </div>
  )
}

/** Nothing to listen to: being in the browser never changes back */
function subscribeToNothing() {
  return () => undefined
}

/** The zone of this machine at a moment, as people write it: 'GMT+7' */
function zoneAt(value: unknown): string {
  const date = typeof value === 'string' ? new Date(value) : new Date()
  const minutes = -date.getTimezoneOffset()
  if (Number.isNaN(minutes)) return ''
  const hours = Math.floor(Math.abs(minutes) / 60)
  const rest = Math.abs(minutes) % 60
  return `GMT${minutes < 0 ? '-' : '+'}${hours}${rest ? `:${rest}` : ''}`
}

/**
 * A date and time typed in the zone of whoever is looking, while the form holds the
 * instant it means. Only the browser knows that zone, so the server draws it empty.
 */
export function DateTimeInput({
  name,
  empty,
  disabled = false,
}: {
  name: string
  /** What the form holds while nothing is chosen */
  empty: '' | null
  disabled?: boolean
}) {
  const {
    field: { ref, value, onChange, onBlur },
  } = useController({ name })
  const inBrowser = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false
  )
  const local = inBrowser ? toLocalInput(value) : ''
  return (
    <div className='flex flex-wrap items-center gap-x-3 gap-y-2'>
      <Input
        ref={ref}
        name={name}
        type='datetime-local'
        // Without it browsers take a year of six digits
        max='9999-12-31T23:59'
        className='max-w-[240px]'
        disabled={disabled || !inBrowser}
        value={local}
        onChange={(event) =>
          onChange(fromLocalInput(event.target.value) ?? empty)
        }
        onBlur={onBlur}
      />
      {inBrowser && (
        <span className='shrink-0 text-[13px] text-muted-foreground'>
          {zoneAt(value || undefined)}
        </span>
      )}
      {local !== '' && !disabled && (
        <Button
          type='button'
          size='sm'
          variant='ghost'
          onClick={() => onChange(empty)}
        >
          Xoá giờ
        </Button>
      )}
    </div>
  )
}

/**
 * One declared setting, drawn from its description. `inherited` is the common value a
 * platform falls back to; leave it out on the common value itself.
 */
export function ConfigField({
  name,
  field,
  inherited,
  disabled,
}: {
  name: string
  field: FieldDef
  inherited?: FieldValue | null
  disabled: boolean
}) {
  const { register, getValues } = useFormContext()
  const error = useFieldError(name)

  let unset = 'App dùng giá trị mặc định của nó'
  if (inherited !== undefined && inherited !== null) {
    unset = `Theo giá trị chung: ${formatFieldValue(field, inherited)}`
  } else if (inherited === null) {
    unset = 'Theo giá trị chung (đang để trống)'
  }

  const input = () => {
    switch (field.type) {
      case 'boolean':
        return <BooleanInput name={name} unset={unset} disabled={disabled} />
      case 'select':
        return (
          <ChoiceInput
            name={name}
            options={field.options}
            unset={unset}
            disabled={disabled}
          />
        )
      case 'datetime':
        return (
          <>
            <DateTimeInput name={name} empty={null} disabled={disabled} />
            {inherited !== undefined && (
              <p className='adm-help mt-1.5'>{unset}</p>
            )}
          </>
        )
      case 'integer':
      case 'number':
      case 'percentage': {
        const unit = field.type === 'percentage' ? '%' : field.unit
        return (
          <div className='flex items-center gap-3'>
            <Input
              inputMode={field.type === 'number' ? 'decimal' : 'numeric'}
              placeholder={unset}
              disabled={disabled}
              autoComplete='off'
              defaultValue={initialFieldValue(getValues(name))}
              {...register(name, { setValueAs: readNumber })}
            />
            {unit && (
              <span className='shrink-0 text-[13px] text-muted-foreground'>
                {unit}
              </span>
            )}
          </div>
        )
      }
      default: {
        const options = {
          setValueAs: (value: unknown) => (value === '' ? null : value),
        }
        if (field.type === 'text' && field.multiline) {
          return (
            <Textarea
              placeholder={
                inherited === undefined ? field.placeholder ?? unset : unset
              }
              disabled={disabled}
              defaultValue={initialFieldValue(getValues(name))}
              {...register(name, options)}
            />
          )
        }
        return (
          <Input
            type={field.type === 'url' ? 'url' : 'text'}
            placeholder={
              inherited === undefined ? field.placeholder ?? unset : unset
            }
            disabled={disabled}
            autoComplete='off'
            defaultValue={initialFieldValue(getValues(name))}
            {...register(name, options)}
          />
        )
      }
    }
  }

  return (
    <Field label={field.label} help={field.help} error={error} layout='row'>
      {input()}
    </Field>
  )
}
