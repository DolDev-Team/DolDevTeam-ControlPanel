'use client'

import { MoreHorizontal, Plus } from 'lucide-react'
import { z } from 'zod'
import {
  adminFetch,
  Badge,
  Button,
  DataTable,
  focusMainAfterDialog,
  FormDialog,
  FormSection,
  IconButton,
  Menu,
  SwitchField,
  TextField,
  useDialogState,
} from '~/components/admin/ui'
import type { MenuEntry } from '~/components/admin/ui'
import { MisplacedVariablesNotice } from '~/components/admin/variables/misplaced-notice'
import { stepUpSchema } from '~/lib/auth-schema'
import { environmentInput, newEnvironmentSchema } from '~/lib/project-schema'
import type { Environment } from '~/server/repositories/projects'
import { SlugField } from '../slug-field'

type Action =
  | { kind: 'add' }
  | { kind: 'rename' | 'protect' | 'unprotect' | 'delete'; row: Environment }

const renameSchema = z.object({ name: environmentInput.shape.name })
const emptySchema = z.object({})

/** Staging, Production and whatever else this project needs to keep apart */
export function EnvironmentsTab({
  slug,
  environments,
  canManage,
  actorEmail,
}: {
  slug: string
  environments: Environment[]
  canManage: boolean
  actorEmail: string
}) {
  const action = useDialogState<Action>()
  const path = `/projects/${slug}/environments`

  const menuFor = (row: Environment): MenuEntry[] => [
    {
      label: 'Đổi tên',
      onSelect: () => action.show({ kind: 'rename', row }),
    },
    row.isProtected
      ? {
          label: 'Tắt bảo vệ',
          onSelect: () => action.show({ kind: 'unprotect', row }),
        }
      : {
          label: 'Bật bảo vệ',
          onSelect: () => action.show({ kind: 'protect', row }),
        },
    'separator',
    {
      label: 'Xoá môi trường',
      tone: 'danger',
      disabled: row.isProtected || environments.length === 1,
      onSelect: () => action.show({ kind: 'delete', row }),
    },
  ]

  const current = action.state?.value
  const base = {
    open: action.state?.open ?? false,
    onClose: action.hide,
    onDone: action.hide,
  }
  const key = action.state?.session

  /** Every change of a row carries the stamp it was read with */
  const patch = (row: Environment, changes: object, expected: string | null) =>
    adminFetch<Environment>(`${path}/${row.id}`, {
      method: 'PATCH',
      body: { ...changes, expectedUpdatedAt: expected ?? row.updatedAt },
    })

  return (
    <>
      <MisplacedVariablesNotice
        slug={slug}
        environments={environments}
        canManage={canManage}
      />
      <FormSection
        title='Môi trường'
        description='Mỗi môi trường có cấu hình và khoá riêng. Môi trường được bảo vệ hỏi lại mật khẩu khi xuất bản.'
        aside={
          canManage && (
            <Button size='sm' onClick={() => action.show({ kind: 'add' })}>
              <Plus aria-hidden strokeWidth={1.75} />
              Thêm môi trường
            </Button>
          )
        }
      >
        <DataTable
          rows={environments}
          getId={({ id }) => id}
          caption='Môi trường của project'
          columns={[
            {
              key: 'name',
              header: 'Tên',
              primary: true,
              cell: ({ name }) => name,
            },
            {
              key: 'key',
              header: 'Mã',
              cell: (row) => <code className='text-[13px]'>{row.key}</code>,
            },
            {
              key: 'protected',
              header: 'Bảo vệ',
              cell: ({ isProtected }) =>
                isProtected ? (
                  <Badge tone='warning'>Được bảo vệ</Badge>
                ) : (
                  <span className='text-muted-foreground'>Không</span>
                ),
            },
            ...(canManage
              ? [
                  {
                    key: 'actions',
                    header: '',
                    align: 'right' as const,
                    cell: (row: Environment) => (
                      <Menu
                        trigger={
                          <IconButton label={`Thao tác với ${row.name}`}>
                            <MoreHorizontal aria-hidden strokeWidth={1.75} />
                          </IconButton>
                        }
                        items={menuFor(row)}
                      />
                    ),
                  },
                ]
              : []),
          ]}
        />
      </FormSection>

      {current?.kind === 'add' && (
        <FormDialog
          key={key}
          {...base}
          title='Thêm môi trường'
          description='Môi trường mới bắt đầu trống, và có sẵn một khoá công khai.'
          confirmLabel='Thêm môi trường'
          schema={newEnvironmentSchema}
          initial={{ name: '', key: '', isProtected: false }}
          savedToast='Đã thêm môi trường'
          run={(value) =>
            adminFetch<Environment>(path, { method: 'POST', body: value })
          }
        >
          <TextField
            name='name'
            label='Tên'
            placeholder='Beta'
            autoComplete='off'
            required
          />
          <SlugField
            name='key'
            from='name'
            label='Mã'
            placeholder='beta'
            help='Không đổi được sau khi tạo.'
            autoComplete='off'
            required
          />
          <SwitchField
            name='isProtected'
            label='Bảo vệ'
            help='Xuất bản ở đây phải nhập lại mật khẩu.'
          />
        </FormDialog>
      )}
      {current?.kind === 'rename' && (
        <FormDialog
          key={key}
          {...base}
          title={`Đổi tên ${current.row.name}`}
          confirmLabel='Lưu'
          schema={renameSchema}
          initial={{ name: current.row.name }}
          canConfirm={({ name }) => name !== current.row.name}
          run={(value, expected) => patch(current.row, value, expected)}
        >
          <TextField name='name' label='Tên' autoComplete='off' required />
        </FormDialog>
      )}
      {current?.kind === 'protect' && (
        <FormDialog
          key={key}
          {...base}
          title={`Bảo vệ ${current.row.name}?`}
          description='Từ giờ xuất bản và khôi phục ở môi trường này phải nhập lại mật khẩu.'
          confirmLabel='Bật bảo vệ'
          schema={emptySchema}
          initial={{}}
          savedToast='Đã bật bảo vệ'
          run={(_, expected) =>
            patch(current.row, { isProtected: true }, expected)
          }
        />
      )}
      {current?.kind === 'unprotect' && (
        <FormDialog
          key={key}
          {...base}
          title={`Tắt bảo vệ ${current.row.name}?`}
          description='Ai có quyền xuất bản sẽ đổi được cấu hình ở đây mà không phải nhập lại mật khẩu, và môi trường này xoá được.'
          confirmLabel='Tắt bảo vệ'
          tone='danger'
          confirmAs={actorEmail}
          schema={stepUpSchema}
          initial={{ currentPassword: '' }}
          savedToast='Đã tắt bảo vệ'
          run={(value, expected) =>
            patch(current.row, { ...value, isProtected: false }, expected)
          }
        />
      )}
      {current?.kind === 'delete' && (
        <FormDialog
          key={key}
          {...base}
          title={`Xoá môi trường ${current.row.name}?`}
          description='Không thể hoàn tác. Cấu hình, lịch sử, khoá và kết nối riêng của môi trường này đều mất, và app dùng khoá của nó không nhận được cấu hình nữa.'
          confirmLabel='Xoá môi trường'
          tone='danger'
          confirmAs={actorEmail}
          schema={stepUpSchema}
          initial={{ currentPassword: '' }}
          savedToast='Đã xoá môi trường'
          run={(value) =>
            adminFetch(`${path}/${current.row.id}`, {
              method: 'DELETE',
              body: value,
            })
          }
          onDone={() => {
            action.hide()
            focusMainAfterDialog()
          }}
        />
      )}
    </>
  )
}
