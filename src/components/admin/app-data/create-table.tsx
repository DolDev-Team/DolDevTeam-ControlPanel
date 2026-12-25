'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { useRouter } from 'next/navigation'
import { useMemo } from 'react'
import { FormProvider, useForm, useWatch } from 'react-hook-form'
import type { Resolver } from 'react-hook-form'
import { CopyBlock } from '~/components/admin/setup/copy-block'
import {
  adminFetch,
  Button,
  FormDialog,
  FormSection,
  RepeatableField,
  SelectField,
  TextField,
  toast,
  useDialogState,
} from '~/components/admin/ui'
import { stepUpSchema } from '~/lib/auth-schema'
import { viErrorMap } from '~/lib/schema'
import {
  MAX_COLUMNS,
  TABLE_ACCESS,
  TABLE_ACCESS_LABELS,
  buildCreateTableSql,
  emptyColumn,
  emptyTable,
  newTableSchema,
} from '~/lib/table-builder'
import type { NewTable, NewTableForm } from '~/lib/table-builder'
import { ColumnFields } from './create-table-column'

interface CreatedTable {
  name: string
  declared: boolean
  keptDraft: boolean
}

const ACCESS_OPTIONS = TABLE_ACCESS.map((value) => ({
  value,
  label: TABLE_ACCESS_LABELS[value],
}))

/** What each choice lets the app do with the public key it ships with */
const ACCESS_HELP: Record<string, string> = {
  admin: 'App không đọc được bảng này. Chỉ Secret key mở được.',
  read: 'Ai có app cũng đọc được mọi dòng, kể cả khi chưa đăng nhập. App không ghi được.',
  own: 'Người đã đăng nhập đọc được dòng có ID của mình. App không ghi được.',
  own_write:
    'Người đã đăng nhập đọc, thêm, sửa và xoá được dòng có ID của mình. Dòng của người khác thì không.',
}

/** Says how it went, where that is more than "done" */
function announce({ name, declared, keptDraft }: CreatedTable) {
  if (!declared) {
    toast({
      tone: 'danger',
      title: `Đã tạo bảng ${name}, nhưng chưa khai báo được`,
      description:
        'Hãy thêm bảng ở Khai báo bảng: chọn Đọc từ Supabase của app.',
    })
    return
  }
  toast(
    keptDraft
      ? { tone: 'success', title: `Đã tạo bảng ${name}` }
      : {
          tone: 'danger',
          title: `Đã tạo bảng ${name}, nhưng mất bản nháp của Khai báo bảng`,
          description:
            'Các thay đổi chưa xuất bản ở đó không giữ lại được, hãy xem lại.',
        }
  )
}

/**
 * A new table for the app's database. The SQL on the page is what the server builds
 * from the same form; only the form is sent.
 */
export function CreateTable({
  path,
  actorEmail,
  problem,
  rowsHref,
  declareHref,
}: {
  /** `…/app-data/tables`, for adminFetch */
  path: string
  actorEmail: string
  /** Why the panel cannot run SQL in this app, or null */
  problem: string | null
  /** The page of a table's rows, with `:name` for its name */
  rowsHref: string
  declareHref: string
}) {
  const router = useRouter()
  const dialog = useDialogState<NewTable>()
  const form = useForm<NewTableForm, unknown, NewTable>({
    resolver: zodResolver(newTableSchema, {
      errorMap: viErrorMap,
    }) as unknown as Resolver<NewTableForm, unknown, NewTable>,
    defaultValues: emptyTable(),
  })
  const values = useWatch({ control: form.control })
  const sql = useMemo(() => {
    const parsed = newTableSchema.safeParse(values)
    return parsed.success ? buildCreateTableSql(parsed.data) : null
  }, [values])

  return (
    <FormProvider {...form}>
      <form
        noValidate
        onSubmit={(event) =>
          void form.handleSubmit((table) => {
            if (!problem) dialog.show(table)
          })(event)
        }
      >
        <FormSection
          title='Bảng'
          description='Mỗi bảng tự có thêm ba cột: id, created_at và updated_at.'
        >
          <div className='grid items-start gap-5 sm:grid-cols-2'>
            <TextField
              name='name'
              label='Tên bảng'
              required
              autoComplete='off'
              placeholder='orders'
              help='Chữ thường không dấu, số và dấu gạch dưới.'
            />
            <TextField
              name='label'
              label='Tên hiển thị'
              autoComplete='off'
              placeholder='Đơn hàng'
              help='Để trống thì dùng tên bảng.'
            />
          </div>
          <TextField
            name='description'
            label='Bảng này chứa gì'
            autoComplete='off'
          />
          <SelectField
            name='access'
            label='Ai xem được từ app'
            options={ACCESS_OPTIONS}
            help={ACCESS_HELP[values.access ?? 'admin']}
          />
        </FormSection>
        <FormSection title='Cột'>
          <RepeatableField
            name='columns'
            label='Các cột'
            labelHidden
            itemLabel='Cột'
            addLabel='Thêm cột'
            newItem={emptyColumn}
            min={1}
            max={MAX_COLUMNS}
            renderItem={(index) => <ColumnFields index={index} />}
          />
        </FormSection>
        <FormSection
          title='SQL sẽ chạy'
          description='Chỉ tạo mới. Trùng tên với bảng đã có thì không có gì thay đổi.'
        >
          {sql ? (
            <CopyBlock label='SQL tạo bảng' text={sql} />
          ) : (
            <p className='adm-help'>
              SQL hiện ở đây khi tên bảng và các cột đã hợp lệ.
            </p>
          )}
          {problem && (
            <p className='adm-help'>
              {problem} Hãy sao chép SQL rồi chạy trong SQL Editor của app, sau
              đó mở Khai báo bảng và chọn Đọc từ Supabase của app.
            </p>
          )}
        </FormSection>
        <div className='mt-6 flex justify-end'>
          <Button type='submit' variant='primary'>
            {problem ? 'Kiểm tra' : 'Tạo bảng'}
          </Button>
        </div>
      </form>
      {dialog.state && (
        <FormDialog
          key={dialog.state.session}
          open={dialog.state.open}
          onClose={dialog.hide}
          title={`Tạo bảng ${dialog.state.value.name}`}
          description='Bảng được tạo ngay trong Supabase của app và thêm vào Khai báo bảng, cho phép thêm, sửa và xoá dòng.'
          confirmLabel='Tạo bảng'
          confirmAs={actorEmail}
          schema={stepUpSchema}
          initial={{ currentPassword: '' }}
          savedToast={null}
          run={({ currentPassword }) =>
            adminFetch<CreatedTable>(path, {
              method: 'POST',
              body: { currentPassword, table: dialog.state?.value },
            })
          }
          onDone={(created) => {
            dialog.hide()
            announce(created)
            router.push(
              created.declared && created.keptDraft
                ? rowsHref.replace(':name', created.name)
                : declareHref
            )
          }}
        />
      )}
    </FormProvider>
  )
}
