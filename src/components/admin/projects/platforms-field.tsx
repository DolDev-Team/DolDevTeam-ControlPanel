'use client'

import { useController } from 'react-hook-form'
import { Checkbox, Field, Input, useFieldError } from '~/components/admin/ui'
import {
  IDENTIFIER_EXAMPLES,
  IDENTIFIER_LABELS,
  PLATFORMS,
  PLATFORM_LABELS,
  sortPlatforms,
} from '~/lib/platforms'
import type { Platform } from '~/lib/platforms'
import type { PlatformInput } from '~/lib/project-schema'

/** The two boxes of one chosen platform. `index` is its place in the stored list */
function PlatformDetails({
  row,
  index,
  disabled,
  onChange,
}: {
  row: PlatformInput
  index: number
  disabled?: boolean
  onChange: (patch: Partial<PlatformInput>) => void
}) {
  const { platform } = row
  const path = `platforms.${index}`
  const identifierError = useFieldError(`${path}.identifier`)
  const storeError = useFieldError(`${path}.storeUrl`)
  return (
    <div className='mt-3 grid gap-4 pl-7 sm:grid-cols-2'>
      <Field label={IDENTIFIER_LABELS[platform]} error={identifierError}>
        <Input
          name={`${path}.identifier`}
          value={row.identifier ?? ''}
          placeholder={IDENTIFIER_EXAMPLES[platform]}
          disabled={disabled}
          autoComplete='off'
          autoCapitalize='none'
          spellCheck={false}
          onChange={(event) =>
            onChange({ identifier: event.target.value || null })
          }
        />
      </Field>
      <Field
        label={platform === 'web' ? 'Địa chỉ website' : 'Trang tải app'}
        error={storeError}
      >
        <Input
          name={`${path}.storeUrl`}
          type='url'
          value={row.storeUrl ?? ''}
          placeholder='https://'
          disabled={disabled}
          autoComplete='off'
          onChange={(event) =>
            onChange({ storeUrl: event.target.value || null })
          }
        />
      </Field>
    </div>
  )
}

/**
 * Which systems the app ships on. The form holds only the chosen ones, in a fixed
 * order, so ticking a box in the middle shifts nobody's text into another's box.
 */
export function PlatformsField({ disabled }: { disabled?: boolean }) {
  const { field } = useController({ name: 'platforms' })
  const error = useFieldError('platforms')
  const rows = field.value as PlatformInput[]

  const toggle = (platform: Platform, on: boolean) =>
    field.onChange(
      on
        ? sortPlatforms([
            ...rows,
            { platform, identifier: null, storeUrl: null },
          ])
        : rows.filter((row) => row.platform !== platform)
    )

  return (
    <Field
      label='Nền tảng'
      help='Mỗi nền tảng có tab cấu hình riêng, và không cần điền đủ ngay bây giờ.'
      error={error}
      required
    >
      <div data-field='platforms' className='grid gap-3'>
        {PLATFORMS.map((platform) => {
          const index = rows.findIndex((row) => row.platform === platform)
          return (
            <div
              key={platform}
              className='rounded-[10px] border border-border p-4'
            >
              <Checkbox
                checked={index >= 0}
                onCheckedChange={(on) => toggle(platform, on)}
                label={
                  <span className='font-medium'>
                    {PLATFORM_LABELS[platform]}
                  </span>
                }
                disabled={disabled}
              />
              {index >= 0 && (
                <PlatformDetails
                  row={rows[index]}
                  index={index}
                  disabled={disabled}
                  onChange={(patch) =>
                    field.onChange(
                      rows.map((row, position) =>
                        position === index ? { ...row, ...patch } : row
                      )
                    )
                  }
                />
              )}
            </div>
          )
        })}
      </div>
    </Field>
  )
}
