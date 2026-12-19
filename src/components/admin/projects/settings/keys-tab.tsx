'use client'

import { MoreHorizontal, Plus } from 'lucide-react'
import { CopyBlock } from '~/components/admin/setup/copy-block'
import {
  adminFetch,
  Badge,
  Button,
  DataTable,
  Dialog,
  FormDialog,
  FormSection,
  IconButton,
  Menu,
  RelativeTime,
  SelectField,
  TextField,
  useDialogState,
} from '~/components/admin/ui'
import type { DataTableColumn } from '~/components/admin/ui'
import { stepUpSchema } from '~/lib/auth-schema'
import { newClientKeySchema } from '~/lib/project-schema'
import type { ClientKeyKind } from '~/lib/project-schema'
import type { ClientKey } from '~/server/repositories/client-keys'
import type { Environment } from '~/server/repositories/projects'

const KIND_LABELS: Record<ClientKeyKind, string> = {
  public: 'Công khai',
  server: 'Máy chủ',
}

interface IssuedKey {
  key: ClientKey
  value: string
}

type Action =
  | { kind: 'add' }
  | { kind: 'show'; issued: IssuedKey }
  | { kind: 'revoke'; row: ClientKey }

/** Keys an app or its server presents to say which project and environment it is */
export function KeysTab({
  slug,
  keys,
  environments,
  canManage,
  actorEmail,
}: {
  slug: string
  keys: ClientKey[]
  environments: Environment[]
  canManage: boolean
  actorEmail: string
}) {
  const action = useDialogState<Action>()
  const path = `/projects/${slug}/keys`
  const environmentName = (id: string) =>
    environments.find((environment) => environment.id === id)?.name ?? ''
  const positionOf = ({ environmentId }: ClientKey) =>
    environments.findIndex(({ id }) => id === environmentId)
  // Grouped the way environments are listed everywhere else
  const rows = [...keys].sort((a, b) => positionOf(a) - positionOf(b))

  const columns: DataTableColumn<ClientKey>[] = [
    { key: 'name', header: 'Tên', primary: true, cell: ({ name }) => name },
    {
      key: 'environment',
      header: 'Môi trường',
      cell: ({ environmentId }) => environmentName(environmentId),
    },
    {
      key: 'kind',
      header: 'Loại',
      cell: ({ kind }) => KIND_LABELS[kind],
    },
    {
      key: 'value',
      header: 'Khoá',
      cell: ({ hint }) => <code className='text-[13px]'>…{hint}</code>,
    },
    {
      key: 'status',
      header: 'Trạng thái',
      cell: ({ revokedAt, createdAt }) =>
        revokedAt ? (
          <Badge>Đã thu hồi</Badge>
        ) : (
          <span className='text-[13px] text-muted-foreground'>
            Tạo <RelativeTime value={createdAt} />
          </span>
        ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      cell: (row) => {
        const { publicValue } = row
        const items = [
          ...(publicValue
            ? [
                {
                  label: 'Xem và sao chép',
                  onSelect: () =>
                    action.show({
                      kind: 'show',
                      issued: { key: row, value: publicValue },
                    }),
                },
              ]
            : []),
          ...(canManage && !row.revokedAt
            ? [
                {
                  label: 'Thu hồi',
                  tone: 'danger' as const,
                  onSelect: () => action.show({ kind: 'revoke', row }),
                },
              ]
            : []),
        ]
        return items.length > 0 ? (
          <Menu
            trigger={
              <IconButton
                label={`Thao tác với ${row.name}, ${environmentName(
                  row.environmentId
                )}`}
              >
                <MoreHorizontal aria-hidden strokeWidth={1.75} />
              </IconButton>
            }
            items={items}
          />
        ) : null
      },
    },
  ]

  const current = action.state?.value
  const base = { open: action.state?.open ?? false, onClose: action.hide }
  const key = action.state?.session

  return (
    <>
      <FormSection
        title='Khoá của app'
        description='App gửi khoá này để nhận đúng cấu hình của project và môi trường. Khoá công khai nằm được trong app; khoá máy chủ thì không bao giờ.'
        aside={
          canManage && (
            <Button size='sm' onClick={() => action.show({ kind: 'add' })}>
              <Plus aria-hidden strokeWidth={1.75} />
              Tạo khoá
            </Button>
          )
        }
      >
        <DataTable
          rows={rows}
          getId={({ id }) => id}
          columns={columns}
          caption='Khoá của project'
        />
      </FormSection>

      {current?.kind === 'add' && (
        <FormDialog
          key={key}
          {...base}
          title='Tạo khoá'
          confirmLabel='Tạo khoá'
          schema={newClientKeySchema}
          initial={{
            name: '',
            environmentId: environments[0]?.id ?? '',
            kind: 'public' as ClientKeyKind,
          }}
          savedToast={null}
          run={(value) =>
            adminFetch<IssuedKey>(path, { method: 'POST', body: value })
          }
          onDone={(issued) => action.show({ kind: 'show', issued })}
        >
          <TextField
            name='name'
            label='Tên'
            placeholder='App iOS'
            help='Để sau này biết khoá này đang dùng ở đâu.'
            autoComplete='off'
            required
          />
          <SelectField
            name='environmentId'
            label='Môi trường'
            options={environments.map(({ id, name }) => ({
              value: id,
              label: name,
            }))}
          />
          <SelectField
            name='kind'
            label='Loại'
            help='Khoá máy chủ chỉ hiện một lần ngay sau khi tạo.'
            options={[
              { value: 'public', label: 'Công khai: đặt trong app' },
              {
                value: 'server',
                label: 'Máy chủ: chỉ đặt trên server của bạn',
              },
            ]}
          />
        </FormDialog>
      )}
      {current?.kind === 'show' && (
        <Dialog
          key={key}
          open={base.open}
          onOpenChange={(next) => {
            if (!next) action.hide()
          }}
          title={`Khoá ${current.issued.key.name}`}
          description={
            current.issued.key.kind === 'server'
              ? 'Hãy sao chép và cất ngay. Khoá này không xem lại được sau khi đóng hộp thoại.'
              : 'Khoá công khai, xem lại được bất cứ lúc nào.'
          }
          footer={
            <Button variant='primary' onClick={action.hide}>
              Xong
            </Button>
          }
        >
          <CopyBlock label='Khoá' text={current.issued.value} />
        </Dialog>
      )}
      {current?.kind === 'revoke' && (
        <FormDialog
          key={key}
          {...base}
          title={`Thu hồi khoá ${current.row.name}?`}
          description='Không thể hoàn tác. Mọi bản app đang dùng khoá này ngừng nhận được cấu hình mới ngay lập tức.'
          confirmLabel='Thu hồi'
          tone='danger'
          confirmAs={actorEmail}
          schema={stepUpSchema}
          initial={{ currentPassword: '' }}
          savedToast='Đã thu hồi khoá'
          run={(value) =>
            adminFetch(`${path}/${current.row.id}`, {
              method: 'DELETE',
              body: value,
            })
          }
          onDone={action.hide}
        />
      )}
    </>
  )
}
