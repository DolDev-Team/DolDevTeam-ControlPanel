'use client'

import { useController } from 'react-hook-form'
import { Field, Select, useFieldError } from '~/components/admin/ui'
import type { Environment } from '~/server/repositories/projects'

/** Select holds text only, and null is what a shared variable stores */
const SHARED = '*'

/** Where a variable belongs: every environment, or the one on screen */
export function EnvironmentChoice({
  environment,
}: {
  environment: Environment
}) {
  const { field } = useController({ name: 'environmentId' })
  const error = useFieldError('environmentId')
  return (
    <Field
      label='Dùng ở đâu'
      help='Cùng một tên thì giá trị riêng của môi trường thắng giá trị dùng chung.'
      error={error}
    >
      <div data-field='environmentId'>
        <Select
          value={field.value ?? SHARED}
          onValueChange={(value) =>
            field.onChange(value === SHARED ? null : value)
          }
          options={[
            { value: SHARED, label: 'Dùng chung cho mọi môi trường' },
            { value: environment.id, label: `Chỉ ${environment.name}` },
          ]}
        />
      </div>
    </Field>
  )
}
