'use client'

import { useRef } from 'react'
import { useWatch } from 'react-hook-form'
import { CopyBlock } from '~/components/admin/setup/copy-block'
import {
  adminFetch,
  Button,
  FormDialog,
  SwitchField,
  TextareaField,
  TextField,
} from '~/components/admin/ui'
import {
  newVariableSchema,
  restoreFileCommand,
  variableFormSchema,
} from '~/lib/variables'
import type { Environment } from '~/server/repositories/projects'
import type { Variable } from '~/server/repositories/variables'
import { EnvironmentChoice } from './environment-choice'
import { useFileValue } from './use-file-value'

interface VariableDialogProps {
  open: boolean
  onClose: () => void
  /** Of the project's variables, for adminFetch */
  path: string
  environment: Environment
  actorEmail: string
}

/** The value, typed or read from a small file such as a keystore */
function ValueField({ help, required }: { help?: string; required?: boolean }) {
  const picker = useRef<HTMLInputElement>(null)
  const { fileName, problem, choose } = useFileValue()
  const name: unknown = useWatch({ name: 'name' })
  return (
    <div className='grid gap-3'>
      <TextareaField
        name='value'
        label='Giá trị'
        help={help}
        rows={3}
        required={required}
      />
      <div className='flex flex-wrap items-center gap-3'>
        <Button size='sm' onClick={() => picker.current?.click()}>
          Chọn tệp
        </Button>
        <span className='adm-help min-w-0 flex-1 basis-60'>
          Keystore, .p8, .p12 hoặc JSON, tối đa 14 KB. Tệp được lưu dạng base64.
        </span>
        <input
          ref={picker}
          type='file'
          hidden
          aria-label='Chọn tệp làm giá trị'
          onChange={(event) => void choose(event)}
        />
      </div>
      {problem && (
        <p role='alert' className='adm-error'>
          {problem}
        </p>
      )}
      {fileName && (
        <CopyBlock
          label='Lệnh ghi lại thành tệp trên máy dựng app'
          text={restoreFileCommand(String(name ?? ''), fileName)}
        />
      )}
    </div>
  )
}

/** The two fields adding and editing share after the value */
function Details() {
  return (
    <>
      <SwitchField
        name='isSecret'
        label='Bí mật'
        help='Không ai xem lại được giá trị từ trang này, chỉ thay được.'
      />
      <TextField
        name='note'
        label='Ghi chú'
        help='Dùng để làm gì, lấy ở đâu. Đừng ghi giá trị vào đây.'
        autoComplete='off'
        emptyAs='null'
      />
    </>
  )
}

export function AddVariableDialog({
  open,
  onClose,
  path,
  environment,
  actorEmail,
}: VariableDialogProps) {
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size='lg'
      title='Thêm biến'
      description='Giá trị được mã hoá trước khi lưu.'
      confirmLabel='Thêm biến'
      confirmAs={actorEmail}
      schema={newVariableSchema}
      initial={{
        name: '',
        environmentId: null as string | null,
        value: '',
        isSecret: true,
        note: null as string | null,
        currentPassword: '',
      }}
      savedToast='Đã thêm biến'
      run={(value) =>
        adminFetch<Variable>(path, { method: 'POST', body: value })
      }
      onDone={onClose}
    >
      <TextField
        name='name'
        label='Tên'
        placeholder='EXPO_TOKEN'
        autoComplete='off'
        required
      />
      <EnvironmentChoice environment={environment} />
      <ValueField required />
      <Details />
    </FormDialog>
  )
}

/** Says what is stored without showing it */
function storedWords({ isReadable, isSecret, hint }: Variable): string {
  if (!isReadable) return 'Giá trị cũ không đọc được nữa, hãy nhập lại.'
  if (!isSecret) return 'Để trống thì giữ giá trị đang lưu.'
  return `Đang lưu ${hint}. Để trống để giữ nguyên.`
}

export function EditVariableDialog({
  open,
  onClose,
  path,
  row,
  actorEmail,
}: Omit<VariableDialogProps, 'environment'> & { row: Variable }) {
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size='lg'
      title={`Sửa ${row.name}`}
      confirmLabel='Lưu biến'
      confirmAs={actorEmail}
      schema={variableFormSchema}
      initial={{
        name: row.name,
        value: row.value ?? '',
        isSecret: row.isSecret,
        note: row.note,
        currentPassword: '',
      }}
      savedToast='Đã lưu biến'
      run={(value, expected) =>
        adminFetch<Variable>(`${path}/${row.id}`, {
          method: 'PATCH',
          body: { ...value, expectedUpdatedAt: expected ?? row.updatedAt },
        })
      }
      onDone={onClose}
    >
      <TextField
        name='name'
        label='Tên'
        help='Đổi tên thì máy dựng app cũng phải đọc theo tên mới.'
        autoComplete='off'
        required
      />
      <ValueField help={storedWords(row)} />
      <Details />
    </FormDialog>
  )
}
