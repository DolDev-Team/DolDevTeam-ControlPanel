'use client'

import { format } from 'date-fns'
import { MoreHorizontal, Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useController, useWatch } from 'react-hook-form'
import {
  adminFetch,
  Badge,
  Button,
  errorMessage,
  Field,
  focusMainAfterDialog,
  FormDialog,
  FormSection,
  IconButton,
  Input,
  Menu,
  RelativeTime,
  Select,
  TextareaField,
  TextField,
  toast,
  useDialogState,
  useFieldError,
} from '~/components/admin/ui'
import { stepUpSchema } from '~/lib/auth-schema'
import {
  CONNECTOR_TYPES,
  connectorType,
  newConnectorSchema,
} from '~/lib/connectors'
import type { ConnectorForm } from '~/lib/connectors'
import type { Connector } from '~/server/repositories/connectors'
import type { Environment } from '~/server/repositories/projects'
import { ConnectSupabaseDialog } from '../connect-supabase'
import { ExpiryBadge } from '../expiry-badge'

/** Select holds text only, and null is what a connection stores for every environment */
const EVERY_ENVIRONMENT = '*'

type Action =
  | { kind: 'edit'; row: Connector | null }
  | { kind: 'supabase' }
  | { kind: 'delete'; row: Connector }

function emptyConfig(typeId: string): Record<string, string | null> {
  return Object.fromEntries(
    (connectorType(typeId)?.fields ?? []).map(({ key }) => [key, null])
  )
}

function TypeField() {
  const { field } = useController({ name: 'type' })
  const config = useController({ name: 'config' })
  return (
    <Field label='Loại kết nối' help={connectorType(field.value)?.description}>
      <div data-field='type'>
        <Select
          value={field.value}
          onValueChange={(value) => {
            field.onChange(value)
            config.field.onChange(emptyConfig(value))
          }}
          options={CONNECTOR_TYPES.map(({ id, label }) => ({
            value: id,
            label,
          }))}
        />
      </div>
    </Field>
  )
}

function NameField() {
  const typeId: unknown = useWatch({ name: 'type' })
  return (
    <TextField
      name='name'
      label='Tên'
      placeholder={connectorType(String(typeId))?.nameExample}
      autoComplete='off'
      required
    />
  )
}

function EnvironmentField({ environments }: { environments: Environment[] }) {
  const { field } = useController({ name: 'environmentId' })
  return (
    <Field label='Môi trường'>
      <div data-field='environmentId'>
        <Select
          value={field.value ?? EVERY_ENVIRONMENT}
          onValueChange={(value) =>
            field.onChange(value === EVERY_ENVIRONMENT ? null : value)
          }
          options={[
            { value: EVERY_ENVIRONMENT, label: 'Mọi môi trường' },
            ...environments.map(({ id, name }) => ({ value: id, label: name })),
          ]}
        />
      </div>
    </Field>
  )
}

/** A day, stored as its last second where the person is: a key works all of that day */
function ExpiryField() {
  const { field } = useController({ name: 'expiresAt' })
  const error = useFieldError('expiresAt')
  const typeId: unknown = useWatch({ name: 'type' })
  const lifetime = connectorType(String(typeId))?.lifetime
  return (
    <Field
      label='Ngày hết hạn'
      help={`Trang quản trị nhắc trước 30 ngày. ${
        lifetime
          ? `Không quá ${lifetime.maxDays} ngày sau ngày tạo.`
          : 'Để trống nếu không hết hạn.'
      }`}
      error={error}
    >
      <Input
        type='date'
        name='expiresAt'
        max='2100-12-31'
        defaultValue={
          field.value ? format(new Date(field.value), 'yyyy-MM-dd') : ''
        }
        onChange={(event) => {
          const end = new Date(`${event.target.value}T23:59:59`)
          field.onChange(Number.isNaN(end.getTime()) ? null : end.toISOString())
        }}
      />
    </Field>
  )
}

function secretWords(hint: string | null): string {
  if (hint === null) return 'Chưa có bí mật'
  return hint ? `Bí mật đã lưu (…${hint})` : 'Bí mật đã lưu'
}

/** The boxes of the chosen type, and its secret */
function TypeFields({ stored }: { stored: string | null }) {
  const typeId: unknown = useWatch({ name: 'type' })
  const type = connectorType(String(typeId))
  if (!type) return null
  const secret = type.secret && {
    name: 'secret',
    label: type.secret.label,
    help:
      stored === null
        ? type.secret.help
        : `Đang lưu một giá trị${
            stored ? `, kết thúc bằng ${stored}` : ''
          }. Để trống để giữ nguyên.`,
  }
  return (
    <>
      {type.fields.map((field) => (
        <TextField
          key={`${type.id}.${field.key}`}
          name={`config.${field.key}`}
          label={field.label}
          help={field.help}
          placeholder={field.placeholder}
          type={field.type}
          autoComplete='off'
          emptyAs='null'
          required={field.required}
        />
      ))}
      {secret && type.secret?.multiline && (
        <TextareaField key='text' {...secret} rows={4} emptyAs='null' />
      )}
      {secret && !type.secret?.multiline && (
        <TextField
          key='line'
          {...secret}
          type='password'
          autoComplete='new-password'
          emptyAs='null'
        />
      )}
    </>
  )
}

function ConnectorDialog({
  open,
  onClose,
  path,
  row,
  environments,
}: {
  open: boolean
  onClose: () => void
  path: string
  row: Connector | null
  environments: Environment[]
}) {
  const typeId = row?.type ?? CONNECTOR_TYPES[0].id
  const initial: ConnectorForm = {
    type: typeId,
    name: row?.name ?? '',
    environmentId: row?.environmentId ?? null,
    config: { ...emptyConfig(typeId), ...row?.config },
    secret: null,
    expiresAt: row?.expiresAt ?? null,
  }
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size='lg'
      title={row ? `Sửa kết nối ${row.name}` : 'Thêm kết nối'}
      description='Bí mật được mã hoá trước khi lưu, và không ai xem lại được từ đây.'
      confirmLabel={row ? 'Lưu kết nối' : 'Thêm kết nối'}
      schema={newConnectorSchema}
      initial={initial}
      savedToast={row ? 'Đã lưu kết nối' : 'Đã thêm kết nối'}
      run={(value, expected) =>
        row
          ? adminFetch<Connector>(`${path}/${row.id}`, {
              method: 'PATCH',
              body: { ...value, expectedUpdatedAt: expected ?? row.updatedAt },
            })
          : adminFetch<Connector>(path, { method: 'POST', body: value })
      }
      onDone={onClose}
    >
      {!row && <TypeField />}
      <NameField />
      <EnvironmentField environments={environments} />
      <TypeFields stored={row ? row.secretHint : null} />
      <ExpiryField />
    </FormDialog>
  )
}

/** Outside services this project uses, each with a secret that only the server reads */
export function ConnectorsTab({
  slug,
  connectors,
  environments,
  canManage,
  canStoreSecrets,
  actorEmail,
}: {
  slug: string
  connectors: Connector[]
  environments: Environment[]
  canManage: boolean
  canStoreSecrets: boolean
  actorEmail: string
}) {
  const router = useRouter()
  const action = useDialogState<Action>()
  const [testing, setTesting] = useState<string | null>(null)
  /** Why the last test failed. Only the outcome is stored, so a reload forgets it */
  const [failure, setFailure] = useState<{
    id: string
    message: string
  } | null>(null)
  const path = `/projects/${slug}/connectors`

  const test = async (row: Connector) => {
    setTesting(row.id)
    setFailure(null)
    try {
      const { ok, message } = await adminFetch<{
        ok: boolean
        message: string
      }>(`${path}/${row.id}/test`, { method: 'POST' })
      if (ok) toast({ title: `${row.name} hoạt động`, tone: 'success' })
      else setFailure({ id: row.id, message })
      router.refresh()
    } catch (error) {
      toast({
        title: 'Chưa kiểm tra được',
        description: errorMessage(error),
        tone: 'danger',
      })
    } finally {
      setTesting(null)
    }
  }

  const add = canManage && (
    <div className='flex flex-wrap gap-2'>
      <Button
        size='sm'
        disabled={!canStoreSecrets || environments.length === 0}
        onClick={() => action.show({ kind: 'supabase' })}
      >
        Nối Supabase tự động
      </Button>
      <Button
        size='sm'
        onClick={() => action.show({ kind: 'edit', row: null })}
      >
        <Plus aria-hidden strokeWidth={1.75} />
        Thêm kết nối
      </Button>
    </div>
  )
  const current = action.state?.value
  const open = action.state?.open ?? false
  const key = action.state?.session

  return (
    <>
      <FormSection
        title='Kết nối'
        description='Dịch vụ bên ngoài mà project này dùng, và các khoá cần nhớ ngày hết hạn.'
        aside={add}
      >
        <div className='grid gap-4'>
          {!canStoreSecrets && (
            <p className='adm-error'>
              Chưa lưu được bí mật nào: máy chủ chưa có biến APP_ENCRYPTION_KEY
              hợp lệ.
            </p>
          )}
          {connectors.length === 0 && (
            <p className='adm-help'>Chưa có kết nối nào.</p>
          )}
          <ul className='grid gap-3'>
            {connectors.map((row) => {
              const type = connectorType(row.type)
              const environment = environments.find(
                ({ id }) => id === row.environmentId
              )
              return (
                <li
                  key={row.id}
                  className='flex flex-wrap items-start justify-between gap-3 rounded-[10px] border border-border p-4'
                >
                  <div className='min-w-0 flex-1 basis-60'>
                    <div className='flex flex-wrap items-center gap-2'>
                      <h3 className='text-[14px] font-medium leading-5'>
                        {row.name}
                      </h3>
                      {row.checkOk === true && (
                        <Badge tone='success'>Hoạt động</Badge>
                      )}
                      {row.checkOk === false && (
                        <Badge tone='danger'>Không hoạt động</Badge>
                      )}
                      <ExpiryBadge expiresAt={row.expiresAt} />
                    </div>
                    <p className='adm-help mt-1'>
                      {type?.label ?? row.type} ·{' '}
                      {[
                        environment?.name ?? 'Mọi môi trường',
                        ...(type?.secret === null
                          ? []
                          : [secretWords(row.secretHint)]),
                      ].join(' · ')}
                      {row.checkedAt && (
                        <>
                          {' '}
                          · Kiểm tra <RelativeTime value={row.checkedAt} />
                        </>
                      )}
                    </p>
                    <div role='alert'>
                      {failure?.id === row.id && (
                        <p className='adm-error mt-1'>{failure.message}</p>
                      )}
                    </div>
                    {type?.fields.map(({ key: name, label }) =>
                      row.config[name] ? (
                        <p
                          key={name}
                          className='mt-1 text-[13px] leading-5 [overflow-wrap:anywhere]'
                        >
                          {label}: {row.config[name]}
                        </p>
                      ) : null
                    )}
                  </div>
                  {canManage && (
                    <div className='flex items-center gap-2'>
                      {type?.canTest && (
                        <Button
                          size='sm'
                          loading={testing === row.id}
                          disabled={row.secretHint === null}
                          onClick={() => void test(row)}
                        >
                          Kiểm tra
                        </Button>
                      )}
                      <Menu
                        trigger={
                          <IconButton
                            size='sm'
                            label={`Thao tác với kết nối ${row.name}`}
                          >
                            <MoreHorizontal aria-hidden strokeWidth={1.75} />
                          </IconButton>
                        }
                        items={[
                          {
                            label: 'Sửa kết nối',
                            onSelect: () => action.show({ kind: 'edit', row }),
                          },
                          'separator',
                          {
                            label: 'Xoá kết nối',
                            tone: 'danger',
                            onSelect: () =>
                              action.show({ kind: 'delete', row }),
                          },
                        ]}
                      />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      </FormSection>

      {current?.kind === 'supabase' && (
        <ConnectSupabaseDialog
          key={key}
          open={open}
          onClose={action.hide}
          slug={slug}
          environments={environments}
          actorEmail={actorEmail}
        />
      )}
      {current?.kind === 'edit' && (
        <ConnectorDialog
          key={key}
          open={open}
          onClose={action.hide}
          path={path}
          row={current.row}
          environments={environments}
        />
      )}
      {current?.kind === 'delete' && (
        <FormDialog
          key={key}
          open={open}
          onClose={action.hide}
          title={`Xoá kết nối ${current.row.name}?`}
          description='Không thể hoàn tác. Bí mật đã lưu bị xoá, phần nào dùng kết nối này sẽ ngừng hoạt động.'
          confirmLabel='Xoá kết nối'
          tone='danger'
          confirmAs={actorEmail}
          schema={stepUpSchema}
          initial={{ currentPassword: '' }}
          savedToast='Đã xoá kết nối'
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
