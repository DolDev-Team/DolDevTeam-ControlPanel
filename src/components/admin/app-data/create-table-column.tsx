'use client'

import { useController, useFormContext, useWatch } from 'react-hook-form'
import {
  Field,
  Select,
  SelectField,
  SwitchField,
  TextField,
  useFieldError,
} from '~/components/admin/ui'
import {
  NEW_COLUMN_KINDS,
  NEW_COLUMN_KIND_LABELS,
  fillsOf,
} from '~/lib/table-builder'
import type { ColumnFill, NewColumnKind } from '~/lib/table-builder'

const KIND_OPTIONS = NEW_COLUMN_KINDS.map((value) => ({
  value,
  label: NEW_COLUMN_KIND_LABELS[value],
}))

const FILL_LABELS: Record<ColumnFill, string> = {
  none: 'Không có',
  value: 'Một giá trị',
  now: 'Thời điểm thêm dòng',
  random: 'ID ngẫu nhiên',
}

const VALUE_HELP: Partial<Record<NewColumnKind, string>> = {
  boolean: 'true hoặc false.',
  date: 'Dạng 2026-12-31.',
  timestamp: 'Dạng 2026-12-31T08:00:00Z.',
  json: 'Ví dụ {} hoặc [].',
}

/** The kind of a column. A default the new kind cannot have goes away with the old one */
function KindField({ path }: { path: string }) {
  const { getValues, setValue } = useFormContext()
  const { field } = useController({ name: `${path}.kind` })
  const error = useFieldError(`${path}.kind`)
  return (
    <Field label='Kiểu' error={error}>
      <div data-field={`${path}.kind`}>
        <Select
          value={String(field.value)}
          options={KIND_OPTIONS}
          onValueChange={(next) => {
            field.onChange(next)
            const fill = getValues(`${path}.fill`) as ColumnFill
            if (!fillsOf(next as NewColumnKind).includes(fill)) {
              setValue(`${path}.fill`, 'none', { shouldDirty: true })
            }
          }}
        />
      </div>
    </Field>
  )
}

/** The boxes of one column of a new table */
export function ColumnFields({ index }: { index: number }) {
  const path = `columns.${index}`
  const [kind, fill] = useWatch({
    name: [`${path}.kind`, `${path}.fill`],
  }) as [NewColumnKind, ColumnFill]
  return (
    <div className='grid items-start gap-4 sm:grid-cols-2'>
      <TextField
        name={`${path}.name`}
        label='Tên cột'
        required
        autoComplete='off'
        placeholder='title'
      />
      <TextField
        name={`${path}.label`}
        label='Tên hiển thị'
        autoComplete='off'
        placeholder='Tiêu đề'
      />
      <KindField path={path} />
      <SelectField
        name={`${path}.fill`}
        label='Giá trị mặc định'
        disabled={kind === 'user'}
        options={fillsOf(kind).map((value) => ({
          value,
          label: FILL_LABELS[value],
        }))}
      />
      {fill === 'value' && (
        <TextField
          name={`${path}.value`}
          label='Giá trị'
          autoComplete='off'
          help={VALUE_HELP[kind]}
        />
      )}
      <SwitchField
        name={`${path}.nullable`}
        label='Được để trống'
        layout='stacked'
      />
      <SwitchField
        name={`${path}.unique`}
        label='Không được trùng'
        layout='stacked'
        help={
          kind === 'user' ? 'Bật lên thì mỗi người có tối đa một dòng.' : null
        }
      />
    </div>
  )
}
