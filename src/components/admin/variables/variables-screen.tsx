'use client'

import { Plus } from 'lucide-react'
import {
  adminFetch,
  Button,
  focusMainAfterDialog,
  FormDialog,
  FormSection,
  PageHeader,
  useDialogState,
} from '~/components/admin/ui'
import { stepUpSchema } from '~/lib/auth-schema'
import type { Environment } from '~/server/repositories/projects'
import type { Variable } from '~/server/repositories/variables'
import { CiCommand } from './ci-command'
import { ImportDialog } from './import-dialog'
import { AddVariableDialog, EditVariableDialog } from './variable-dialog'
import { VariableTable } from './variable-table'

type Action =
  | { kind: 'add' | 'import' }
  | { kind: 'edit' | 'delete'; row: Variable }

export interface VariablesScreenProps {
  title: string
  description: string
  slug: string
  environment: Environment
  /** Shared ones and those of this environment */
  variables: Variable[]
  canEdit: boolean
  canStoreSecrets: boolean
  actorEmail: string
  keysHref: string
}

/** What a build for the environment on screen gets, and where each value comes from */
export function VariablesScreen({
  title,
  description,
  slug,
  environment,
  variables,
  canEdit,
  canStoreSecrets,
  actorEmail,
  keysHref,
}: VariablesScreenProps) {
  const action = useDialogState<Action>()
  const path = `/projects/${encodeURIComponent(slug)}/variables`
  const shared = variables.filter((row) => row.environmentId === null)
  const own = variables.filter((row) => row.environmentId === environment.id)
  const table = {
    canEdit,
    onEdit: (row: Variable) => action.show({ kind: 'edit', row }),
    onDelete: (row: Variable) => action.show({ kind: 'delete', row }),
  }

  const current = action.state?.value
  const key = action.state?.session
  const base = {
    open: action.state?.open ?? false,
    onClose: action.hide,
    path,
    actorEmail,
  }

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          canEdit && (
            <>
              <Button
                disabled={!canStoreSecrets}
                onClick={() => action.show({ kind: 'import' })}
              >
                Dán nội dung .env
              </Button>
              <Button
                variant='primary'
                disabled={!canStoreSecrets}
                onClick={() => action.show({ kind: 'add' })}
              >
                <Plus aria-hidden strokeWidth={1.75} />
                Thêm biến
              </Button>
            </>
          )
        }
      />
      {!canStoreSecrets && (
        <p className='adm-error mb-6'>
          Chưa lưu được biến nào: máy chủ chưa có biến APP_ENCRYPTION_KEY hợp
          lệ.
        </p>
      )}
      {!canEdit && (
        <p className='adm-help mb-6'>
          Bạn chỉ xem được. Sửa biến cần quyền “Sửa dữ liệu của app” ở module
          này, trên mọi nền tảng.
        </p>
      )}
      <FormSection
        title='Dùng chung'
        description='Mọi môi trường của project đều nhận.'
      >
        <VariableTable
          {...table}
          rows={shared}
          caption='Biến dùng chung'
          empty='Chưa có biến dùng chung nào.'
          overridden={new Set(own.map(({ name }) => name))}
        />
      </FormSection>
      <FormSection
        title={environment.name}
        description='Chỉ môi trường này nhận. Trùng tên thì thắng giá trị dùng chung.'
      >
        <VariableTable
          {...table}
          rows={own}
          caption={`Biến riêng của ${environment.name}`}
          empty='Môi trường này chưa có biến riêng.'
        />
      </FormSection>
      <CiCommand environmentName={environment.name} keysHref={keysHref} />

      {current?.kind === 'add' && (
        <AddVariableDialog key={key} {...base} environment={environment} />
      )}
      {current?.kind === 'import' && (
        <ImportDialog
          key={key}
          {...base}
          environment={environment}
          stored={variables}
        />
      )}
      {current?.kind === 'edit' && (
        <EditVariableDialog key={key} {...base} row={current.row} />
      )}
      {current?.kind === 'delete' && (
        <FormDialog
          key={key}
          open={base.open}
          onClose={action.hide}
          title={`Xoá ${current.row.name}?`}
          description='Không thể hoàn tác. Giá trị mất hẳn, và lần dựng app sau không nhận được biến này nữa.'
          confirmLabel='Xoá biến'
          tone='danger'
          confirmAs={actorEmail}
          schema={stepUpSchema}
          initial={{ currentPassword: '' }}
          savedToast='Đã xoá biến'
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
