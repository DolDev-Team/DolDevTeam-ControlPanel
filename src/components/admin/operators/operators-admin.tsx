'use client'

import { AlertTriangle, MoreHorizontal, Plus } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { initialOf } from '~/components/admin/shell/user-menu'
import {
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  focusMainAfterDialog,
  IconButton,
  Menu,
  PageHeader,
  RelativeTime,
  TabPanel,
  Tabs,
  useDialogState,
  useTabParam,
} from '~/components/admin/ui'
import type { DataTableColumn, MenuEntry } from '~/components/admin/ui'
import { SYSTEM_ROLES, customRoleKey } from '~/lib/permissions'
import type { PermissionGroup } from '~/lib/permissions'
import { OneTimePasswordDialog } from './one-time-password-dialog'
import {
  AddOperatorDialog,
  DeleteOperatorDialog,
  EditOperatorDialog,
  ResetPasswordDialog,
  SelfChangeDialog,
  ToggleActiveDialog,
} from './operator-dialogs'
import type { IssuedPassword } from './operator-dialogs'
import {
  describeAssignment,
  isSoleOwner,
  personStatus,
  roleOptions,
} from './people'
import type { OperatorRow, ProjectOption, RoleOption, RoleView } from './people'
import { RoleEditor } from './role-editor'
import type { RoleEditorProps } from './role-editor'
import { DeleteRoleDialog, RolesPanel } from './roles-panel'
import type { RoleCard } from './roles-panel'

const TABS = ['people', 'roles'] as const

/** A stored row the schema refuses, named by id without its values */
export interface InvalidOperatorView {
  id: string
  issues: string[]
}

export interface OperatorsAdminProps {
  me: { id: string; email: string }
  operators: OperatorRow[]
  invalid: InvalidOperatorView[]
  roles: RoleView[]
  projects: ProjectOption[]
  permissionGroups: PermissionGroup[]
  /** What each built-in role comes down to today, by its key */
  systemPermissions: Record<string, string[]>
}

type Action =
  | { kind: 'add'; isOwner: boolean }
  | { kind: 'self' }
  | { kind: 'edit' | 'reset' | 'toggle' | 'delete'; id: string }
  | { kind: 'role'; role?: RoleView; start?: RoleEditorProps['start'] }
  | { kind: 'delete-role'; role: RoleView }

interface Reveal extends IssuedPassword {
  title: string
}

/** Avatar, name and email: the column a row is known by */
function PersonCell({ user, isMe }: { user: OperatorRow; isMe: boolean }) {
  return (
    <span className='flex min-w-0 items-center gap-3'>
      <span aria-hidden className='adm-avatar shrink-0'>
        {initialOf(user.name)}
      </span>
      <span className='min-w-0 flex-1'>
        <span className='flex min-w-0 items-center gap-2'>
          <span
            title={user.name}
            className='truncate text-[14px] font-medium leading-5 text-foreground'
          >
            {user.name}
          </span>
          {isMe && <Badge>Bạn</Badge>}
        </span>
        <span
          title={user.email}
          className='block truncate text-[13px] font-normal leading-5 text-muted-foreground'
        >
          {user.email}
        </span>
      </span>
    </span>
  )
}

function AccessCell({
  user,
  roles,
  projects,
}: {
  user: OperatorRow
  roles: RoleOption[]
  projects: ProjectOption[]
}) {
  if (user.isOwner) return <Badge tone='brand'>Chủ sở hữu</Badge>
  if (user.assignments.length === 0) {
    return <Badge tone='warning'>Chưa có vai trò</Badge>
  }
  return (
    <span className='grid gap-0.5 py-2 text-[13px] leading-5'>
      {user.assignments.map((assignment) => {
        const text = describeAssignment(assignment, roles, projects)
        return <span key={text}>{text}</span>
      })}
    </span>
  )
}

/** Rows the list could not read, so they are not silently missing from it */
function InvalidOperators({ rows }: { rows: InvalidOperatorView[] }) {
  return (
    <Card>
      <div className='flex gap-3'>
        <AlertTriangle
          aria-hidden
          className='mt-0.5 h-4 w-4 shrink-0 text-[color:var(--warn)]'
          strokeWidth={1.75}
        />
        <div className='grid min-w-0 gap-1'>
          <h2 className='adm-section-title'>
            {rows.length} tài khoản không đọc được
          </h2>
          <p className='adm-help'>
            Dữ liệu không hợp lệ nên các tài khoản này không có trong danh sách
            và không đăng nhập được. Hãy xem bảng cp_operators trên Supabase.
          </p>
          <ul className='mt-2 grid gap-1'>
            {rows.map((row) => (
              <li
                key={row.id}
                className='break-all text-[13px] leading-5 text-muted-foreground'
              >
                <code>{row.id}</code>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Card>
  )
}

/** Người vận hành: who can sign in, what each may do, and the roles that say so */
export function OperatorsAdmin({
  me,
  operators,
  invalid,
  roles,
  projects,
  permissionGroups,
  systemPermissions,
}: OperatorsAdminProps) {
  const [rows, setRows] = useState(operators)
  const [seen, setSeen] = useState(operators)
  if (operators !== seen) {
    setSeen(operators)
    setRows(operators)
  }
  const [tab, setTab] = useTabParam(TABS)
  const action = useDialogState<Action>()
  const reveal = useDialogState<Reveal>()
  const closeAction = action.hide

  const options = useMemo(() => roleOptions(roles), [roles])
  const roleCards = useMemo((): RoleCard[] => {
    const holdersOf = (key: string) =>
      rows.filter(({ assignments }) =>
        assignments.some(({ role }) => role === key)
      ).length
    return [
      ...SYSTEM_ROLES.map(({ key, name, description }) => ({
        key,
        name,
        description,
        permissions: systemPermissions[key] ?? [],
        holders: holdersOf(key),
        custom: null,
      })),
      ...roles.map((role) => ({
        key: customRoleKey(role.id),
        name: role.name,
        description: role.description,
        permissions: role.permissions,
        holders: holdersOf(customRoleKey(role.id)),
        custom: role,
      })),
    ]
  }, [roles, rows, systemPermissions])

  const upsert = useCallback((user: OperatorRow) => {
    setRows((current) =>
      current.some((row) => row.id === user.id)
        ? current.map((row) => (row.id === user.id ? user : row))
        : [...current, user]
    )
  }, [])

  const issued =
    (titleFor: (name: string) => string) => (result: IssuedPassword) => {
      const known = rows.find(({ id }) => id === result.user.id)
      upsert({ ...result.user, assignments: known?.assignments ?? [] })
      closeAction()
      reveal.show({ ...result, title: titleFor(result.user.name) })
    }

  const saved = (user: OperatorRow) => {
    upsert(user)
    closeAction()
  }

  const menuFor = (user: OperatorRow): MenuEntry[] => {
    if (user.id === me.id) {
      return [
        { label: 'Sửa tên và mật khẩu', href: '/admin/account' },
        {
          label: 'Đổi quyền hoặc khoá tài khoản',
          onSelect: () => action.show({ kind: 'self' }),
        },
      ]
    }
    const open = (kind: 'edit' | 'reset' | 'toggle' | 'delete') => () =>
      action.show({ kind, id: user.id })
    return [
      { label: 'Sửa tên và quyền', onSelect: open('edit') },
      ...(user.isActive
        ? [{ label: 'Đặt lại mật khẩu', onSelect: open('reset') }]
        : []),
      'separator',
      {
        label: user.isActive ? 'Vô hiệu hoá' : 'Kích hoạt lại',
        onSelect: open('toggle'),
      },
      { label: 'Xoá tài khoản', tone: 'danger', onSelect: open('delete') },
    ]
  }

  const columns: DataTableColumn<OperatorRow>[] = [
    {
      key: 'person',
      header: 'Người vận hành',
      primary: true,
      cell: (user) => <PersonCell user={user} isMe={user.id === me.id} />,
    },
    {
      key: 'access',
      header: 'Quyền',
      cell: (user) => (
        <AccessCell user={user} roles={options} projects={projects} />
      ),
    },
    {
      key: 'status',
      header: 'Trạng thái',
      width: 144,
      cell: (user) => {
        const status = personStatus(user)
        return <Badge tone={status.tone}>{status.label}</Badge>
      },
    },
    {
      key: 'lastLogin',
      header: 'Đăng nhập',
      width: 140,
      cell: (user) =>
        user.lastLoginAt ? (
          <RelativeTime value={user.lastLoginAt} />
        ) : (
          <span className='text-muted-foreground'>Chưa đăng nhập</span>
        ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      width: 68,
      cell: (user) => (
        <Menu
          trigger={
            <IconButton label={`Thao tác với ${user.name}`}>
              <MoreHorizontal aria-hidden strokeWidth={1.75} />
            </IconButton>
          }
          items={menuFor(user)}
        />
      ),
    },
  ]

  const addPerson = (
    <Button
      variant='primary'
      onClick={() => action.show({ kind: 'add', isOwner: false })}
    >
      <Plus aria-hidden strokeWidth={1.75} />
      Thêm người vận hành
    </Button>
  )
  const addRole = (
    <Button variant='primary' onClick={() => action.show({ kind: 'role' })}>
      <Plus aria-hidden strokeWidth={1.75} />
      Thêm vai trò
    </Button>
  )

  const alone = rows.length === 1
  const current = action.state?.value
  const target =
    current && 'id' in current
      ? rows.find((row) => row.id === current.id)
      : undefined
  const key = `action-${action.state?.session}`
  const base = {
    open: action.state?.open ?? false,
    onClose: closeAction,
    actorEmail: me.email,
  }

  return (
    <>
      <PageHeader
        title='Người vận hành'
        description='Những người đăng nhập được vào trang quản trị, và việc mỗi người được làm. Mỗi thay đổi ở đây cần mật khẩu của bạn.'
        actions={tab === 'roles' ? addRole : alone ? undefined : addPerson}
      />
      <Tabs
        value={tab}
        onValueChange={setTab}
        aria-label='Người vận hành và vai trò'
        items={[
          { value: 'people', label: 'Người vận hành' },
          { value: 'roles', label: 'Vai trò' },
        ]}
      >
        <TabPanel value='people'>
          <div className='grid grid-cols-[minmax(0,1fr)] gap-6'>
            {invalid.length > 0 && <InvalidOperators rows={invalid} />}
            <DataTable
              rows={rows}
              getId={(user) => user.id}
              columns={columns}
              caption='Danh sách người vận hành'
            />
            {alone && (
              <Card padded={false}>
                <EmptyState
                  title='Hiện chỉ có mình bạn'
                  description='Thêm người để chia việc theo project và nền tảng. Họ nhận một mật khẩu tạm thời và tự đặt mật khẩu riêng ở lần đăng nhập đầu tiên.'
                  action={addPerson}
                />
              </Card>
            )}
          </div>
        </TabPanel>
        <TabPanel value='roles'>
          <RolesPanel
            roles={roleCards}
            groups={permissionGroups}
            onEdit={(role) => action.show({ kind: 'role', role })}
            onCopy={({ name, description, permissions }) =>
              action.show({
                kind: 'role',
                start: { name: `${name} (bản sao)`, description, permissions },
              })
            }
            onDelete={(role) => action.show({ kind: 'delete-role', role })}
          />
        </TabPanel>
      </Tabs>

      {current?.kind === 'add' && (
        <AddOperatorDialog
          key={key}
          {...base}
          isOwner={current.isOwner}
          roles={options}
          projects={projects}
          onCreated={issued((name) => `Đã tạo tài khoản cho ${name}`)}
        />
      )}
      {current?.kind === 'self' && (
        <SelfChangeDialog
          key={key}
          open={base.open}
          onClose={closeAction}
          soleOwner={isSoleOwner(rows, me.id)}
          onAddOwner={() => action.show({ kind: 'add', isOwner: true })}
        />
      )}
      {current?.kind === 'edit' && target && (
        <EditOperatorDialog
          key={key}
          {...base}
          user={target}
          roles={options}
          projects={projects}
          onSaved={saved}
        />
      )}
      {current?.kind === 'reset' && target && (
        <ResetPasswordDialog
          key={key}
          {...base}
          user={target}
          onIssued={issued((name) => `Mật khẩu tạm thời mới cho ${name}`)}
        />
      )}
      {current?.kind === 'toggle' && target && (
        <ToggleActiveDialog key={key} {...base} user={target} onSaved={saved} />
      )}
      {current?.kind === 'delete' && target && (
        <DeleteOperatorDialog
          key={key}
          {...base}
          user={target}
          onDeleted={(id) => {
            setRows((list) => list.filter((row) => row.id !== id))
            closeAction()
            focusMainAfterDialog()
          }}
        />
      )}
      {current?.kind === 'role' && (
        <RoleEditor
          key={key}
          {...base}
          groups={permissionGroups}
          role={current.role}
          start={current.start}
          onSaved={closeAction}
        />
      )}
      {current?.kind === 'delete-role' && (
        <DeleteRoleDialog
          key={key}
          {...base}
          role={current.role}
          onDeleted={() => {
            closeAction()
            focusMainAfterDialog()
          }}
        />
      )}

      {reveal.state && (
        <OneTimePasswordDialog
          key={`reveal-${reveal.state.session}`}
          open={reveal.state.open}
          onClose={() => {
            reveal.hide()
            focusMainAfterDialog()
          }}
          title={reveal.state.value.title}
          name={reveal.state.value.user.name}
          email={reveal.state.value.user.email}
          password={reveal.state.value.oneTimePassword}
        />
      )}
    </>
  )
}
