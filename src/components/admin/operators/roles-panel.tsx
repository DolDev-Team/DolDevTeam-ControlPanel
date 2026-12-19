'use client'

import { MoreHorizontal } from 'lucide-react'
import {
  adminFetch,
  Badge,
  Card,
  FormDialog,
  IconButton,
  Menu,
} from '~/components/admin/ui'
import type { MenuEntry } from '~/components/admin/ui'
import { stepUpSchema } from '~/lib/auth-schema'
import type { PermissionGroup } from '~/lib/permissions'
import type { RoleView } from './people'

export interface RoleCard {
  key: string
  name: string
  description: string | null
  /** Spelled out, also for the built-in roles */
  permissions: string[]
  holders: number
  /** null on a built-in role, which can be copied but not changed */
  custom: RoleView | null
}

/** 'Project: Xem project, Sửa project', one line per group the role touches */
function permissionLines(
  permissions: string[],
  groups: PermissionGroup[]
): { label: string; names: string }[] {
  return groups.flatMap((group) => {
    const held = group.permissions.filter(({ id }) => permissions.includes(id))
    if (held.length === 0) return []
    return [
      {
        label: group.label,
        names:
          held.length === group.permissions.length
            ? 'Tất cả'
            : held.map(({ label }) => label).join(', '),
      },
    ]
  })
}

export interface RolesPanelProps {
  roles: RoleCard[]
  groups: PermissionGroup[]
  onEdit: (role: RoleView) => void
  onCopy: (role: RoleCard) => void
  onDelete: (role: RoleView) => void
}

/** What each role allows, the built-in ones first */
export function RolesPanel({
  roles,
  groups,
  onEdit,
  onCopy,
  onDelete,
}: RolesPanelProps) {
  const menuFor = (role: RoleCard): MenuEntry[] => {
    const copy = { label: 'Tạo bản sao', onSelect: () => onCopy(role) }
    const { custom } = role
    if (!custom) return [copy]
    return [
      { label: 'Sửa vai trò', onSelect: () => onEdit(custom) },
      copy,
      'separator',
      {
        label: 'Xoá vai trò',
        tone: 'danger',
        onSelect: () => onDelete(custom),
      },
    ]
  }
  return (
    <ul className='grid gap-4'>
      {roles.map((role) => (
        <li key={role.key}>
          <Card>
            <div className='flex items-start justify-between gap-3'>
              <div className='min-w-0'>
                <div className='flex flex-wrap items-center gap-2'>
                  <h2 className='adm-section-title'>{role.name}</h2>
                  {!role.custom && <Badge>Có sẵn</Badge>}
                  <span className='adm-help'>
                    {role.holders > 0
                      ? `${role.holders} người đang giữ`
                      : 'Chưa gán cho ai'}
                  </span>
                </div>
                {role.description && (
                  <p className='adm-help mt-1'>{role.description}</p>
                )}
              </div>
              <Menu
                trigger={
                  <IconButton label={`Thao tác với vai trò ${role.name}`}>
                    <MoreHorizontal aria-hidden strokeWidth={1.75} />
                  </IconButton>
                }
                items={menuFor(role)}
              />
            </div>
            <dl className='mt-4 grid gap-2 text-[13px] leading-5'>
              {permissionLines(role.permissions, groups).map((line) => (
                <div
                  key={line.label}
                  className='grid gap-x-4 sm:grid-cols-[160px_minmax(0,1fr)]'
                >
                  <dt className='text-muted-foreground'>{line.label}</dt>
                  <dd>{line.names}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </li>
      ))}
    </ul>
  )
}

/** Removes a role. The server refuses while anyone still holds it */
export function DeleteRoleDialog({
  open,
  onClose,
  actorEmail,
  role,
  onDeleted,
}: {
  open: boolean
  onClose: () => void
  actorEmail: string
  role: RoleView
  onDeleted: (id: string) => void
}) {
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title={`Xoá vai trò ${role.name}?`}
      description='Không thể hoàn tác. Vai trò đang được gán cho ai đó thì phải gỡ ra trước.'
      confirmLabel='Xoá vai trò'
      tone='danger'
      confirmAs={actorEmail}
      schema={stepUpSchema}
      initial={{ currentPassword: '' }}
      savedToast='Đã xoá vai trò'
      run={(value) =>
        adminFetch(`/roles/${role.id}`, { method: 'DELETE', body: value })
      }
      onDone={() => onDeleted(role.id)}
    />
  )
}
