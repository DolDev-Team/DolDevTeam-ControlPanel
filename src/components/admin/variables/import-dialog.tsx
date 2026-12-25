'use client'

import { useDeferredValue, useMemo } from 'react'
import { useWatch } from 'react-hook-form'
import {
  adminFetch,
  FormDialog,
  SwitchField,
  TextareaField,
  toast,
} from '~/components/admin/ui'
import { importVariablesSchema, parseEnvText } from '~/lib/variables'
import type { Environment } from '~/server/repositories/projects'
import type { ImportResult, Variable } from '~/server/repositories/variables'
import { EnvironmentChoice } from './environment-choice'

/** Problems listed before the rest is only counted */
const PROBLEMS_SHOWN = 5

/** What saving this text would do, by name: a value is never repeated here */
function ImportPreview({ stored }: { stored: Variable[] }) {
  const text: unknown = useWatch({ name: 'text' })
  const environmentId: unknown = useWatch({ name: 'environmentId' })
  const settled = useDeferredValue(typeof text === 'string' ? text : '')
  const { entries, problems } = useMemo(() => parseEnvText(settled), [settled])
  if (!settled.trim()) return null
  const known = new Set(
    stored
      .filter((row) => row.environmentId === environmentId)
      .map(({ name }) => name)
  )
  const filled = entries.filter(({ value }) => value)
  const groups = [
    {
      label: 'Thêm mới',
      names: filled.filter(({ name }) => !known.has(name)),
    },
    {
      label: 'Đã có, sẽ nhận giá trị trong đoạn này',
      names: filled.filter(({ name }) => known.has(name)),
    },
    {
      label: 'Bỏ qua vì để trống',
      names: entries.filter(({ value }) => !value),
    },
  ].filter(({ names }) => names.length > 0)
  return (
    <div role='status' className='grid gap-2 text-[13px] leading-5'>
      {problems.slice(0, PROBLEMS_SHOWN).map(({ line, message }) => (
        <p key={`${line} ${message}`} className='adm-error'>
          Dòng {line}: {message}
        </p>
      ))}
      {problems.length > PROBLEMS_SHOWN && (
        <p className='adm-error'>
          Và {problems.length - PROBLEMS_SHOWN} dòng khác chưa đọc được.
        </p>
      )}
      {groups.map(({ label, names }) => (
        <p key={label} className='[overflow-wrap:anywhere]'>
          {label} ({names.length}):{' '}
          <code>{names.map(({ name }) => name).join(', ')}</code>
        </p>
      ))}
    </div>
  )
}

/** The outcome in one line, leaving out what did not happen */
function resultWords(result: ImportResult): string {
  const parts: [string, string[]][] = [
    ['thêm', result.added],
    ['đổi giá trị', result.changed],
    ['giữ nguyên', result.unchanged],
    ['bỏ qua vì trống', result.skipped],
  ]
  return parts
    .filter(([, names]) => names.length > 0)
    .map(([word, names]) => `${names.length} ${word}`)
    .join(', ')
}

/** Saves a whole `.env` file at once */
export function ImportDialog({
  open,
  onClose,
  path,
  environment,
  stored,
  actorEmail,
}: {
  open: boolean
  onClose: () => void
  path: string
  environment: Environment
  stored: Variable[]
  actorEmail: string
}) {
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size='lg'
      title='Dán nội dung .env'
      description='Biến đã có nhận giá trị mới, biến không có trong đoạn này được giữ nguyên.'
      confirmLabel='Nhập biến'
      confirmAs={actorEmail}
      schema={importVariablesSchema}
      initial={{
        environmentId: null as string | null,
        text: '',
        isSecret: true,
        currentPassword: '',
      }}
      savedToast={null}
      run={(value) =>
        adminFetch<ImportResult>(`${path}/import`, {
          method: 'POST',
          body: value,
        })
      }
      onDone={(result) => {
        toast({
          title: 'Đã nhập biến',
          description: resultWords(result),
          tone: 'success',
        })
        onClose()
      }}
    >
      <EnvironmentChoice environment={environment} />
      <TextareaField
        name='text'
        label='Nội dung'
        placeholder={'EXPO_TOKEN=…\nKEYSTORE_PASSWORD=…'}
        rows={8}
        required
      />
      <ImportPreview stored={stored} />
      <SwitchField
        name='isSecret'
        label='Biến mới là bí mật'
        help='Biến đã có giữ nguyên lựa chọn cũ.'
      />
    </FormDialog>
  )
}
