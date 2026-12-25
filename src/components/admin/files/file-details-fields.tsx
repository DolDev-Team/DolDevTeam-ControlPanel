'use client'

import { useController } from 'react-hook-form'
import {
  Field,
  Select,
  TextareaField,
  TextField,
  useFieldError,
} from '~/components/admin/ui'
import { platformName } from '~/lib/files'
import type { Layer, Platform } from '~/lib/platforms'

/** Select holds text only, and null is what a file for every platform stores */
const EVERY_PLATFORM = '*'

/** Whom this person may add a file for: the project's platforms their role covers */
export function platformChoices(
  platforms: Platform[],
  layers: Layer[]
): (Platform | null)[] {
  return [
    ...(layers.includes('base') ? [null] : []),
    ...platforms.filter((platform) => layers.includes(platform)),
  ]
}

function PlatformField({
  choices,
  disabled,
}: {
  choices: (Platform | null)[]
  disabled?: boolean
}) {
  const { field } = useController({ name: 'platform' })
  const error = useFieldError('platform')
  return (
    <Field label='Nền tảng' error={error}>
      <div data-field='platform'>
        <Select
          value={field.value ?? EVERY_PLATFORM}
          onValueChange={(value) =>
            field.onChange(value === EVERY_PLATFORM ? null : value)
          }
          options={choices.map((platform) => ({
            value: platform ?? EVERY_PLATFORM,
            label: platformName(platform),
          }))}
          disabled={disabled}
        />
      </div>
    </Field>
  )
}

/** What people write about a file, the same when adding one and when changing it */
export function FileDetailsFields({
  choices,
  disabled,
}: {
  choices: (Platform | null)[]
  disabled?: boolean
}) {
  return (
    <>
      <PlatformField choices={choices} disabled={disabled} />
      <TextField
        name='version'
        label='Phiên bản'
        placeholder='1.2.0'
        emptyAs='null'
        disabled={disabled}
      />
      <TextareaField
        name='note'
        label='Ghi chú'
        help='Chỉ hiện ở đây, không nằm trong tệp.'
        rows={2}
        emptyAs='null'
        disabled={disabled}
      />
    </>
  )
}
