'use client'

import { useController } from 'react-hook-form'
import {
  adminFetch,
  Checkbox,
  Field,
  FormDialog,
  isDeepEqual,
  TextField,
  useFieldError,
} from '~/components/admin/ui'
import { newRoleSchema } from '~/lib/auth-schema'
import { completePermissions } from '~/lib/permissions'
import type { PermissionGroup } from '~/lib/permissions'
import type { RoleView } from './people'

/**
 * Every permission there is, in groups. Choosing one that is useless alone brings what
 * it needs along, and taking that away takes the rest with it, so a role that looks
 * right here also works.
 */
function PermissionsField({ groups }: { groups: PermissionGroup[] }) {
  const { field } = useController({ name: 'permissions' })
  const error = useFieldError('permissions')
  const chosen = field.value as string[]
  const toggle = (id: string, on: boolean) => {
    field.onChange(
      on
        ? completePermissions([...chosen, id])
        : chosen.filter(
            (permission) => !completePermissions([permission]).includes(id)
          )
    )
  }
  return (
    <Field label='Quyền' error={error} required>
      <div data-field='permissions' className='grid gap-4'>
        {groups.map((group) => (
          <fieldset
            key={group.label}
            className='rounded-[10px] border border-border px-4 pb-4 pt-2'
          >
            <legend className='px-1 text-[13px] font-medium leading-5'>
              {group.label}
            </legend>
            <div className='grid gap-3 sm:grid-cols-2 sm:gap-x-6'>
              {group.permissions.map(({ id, label, help }) => (
                <Checkbox
                  key={id}
                  checked={chosen.includes(id)}
                  onCheckedChange={(on) => toggle(id, on)}
                  label={label}
                  help={help}
                />
              ))}
            </div>
          </fieldset>
        ))}
      </div>
    </Field>
  )
}

export interface RoleEditorProps {
  open: boolean
  onClose: () => void
  actorEmail: string
  groups: PermissionGroup[]
  /** Edits this role. Without one the dialog makes a new role */
  role?: RoleView
  /** What a new role starts from: nothing, or a copy of another */
  start?: { name: string; description: string | null; permissions: string[] }
  onSaved: (role: RoleView) => void
}

/** Makes or changes a role. Everyone holding it has the new permissions at once */
export function RoleEditor({
  open,
  onClose,
  actorEmail,
  groups,
  role,
  start,
  onSaved,
}: RoleEditorProps) {
  const from = role ?? start
  const initial = {
    name: from?.name ?? '',
    description: from?.description ?? '',
    permissions: from?.permissions ?? ['project.read'],
    currentPassword: '',
  }
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size='lg'
      title={role ? `Sửa vai trò ${role.name}` : 'Thêm vai trò'}
      description={
        role
          ? 'Mọi người đang giữ vai trò này có quyền mới ngay ở lần bấm tiếp theo.'
          : 'Project và nền tảng áp dụng được chọn khi gán vai trò cho từng người.'
      }
      confirmLabel={role ? 'Lưu vai trò' : 'Thêm vai trò'}
      confirmAs={actorEmail}
      schema={newRoleSchema}
      initial={initial}
      savedToast={role ? undefined : 'Đã thêm vai trò'}
      canConfirm={(values) =>
        !role || !isDeepEqual({ ...values, currentPassword: '' }, initial)
      }
      run={(value, expected) =>
        role
          ? adminFetch<RoleView>(`/roles/${role.id}`, {
              method: 'PATCH',
              body: { ...value, expectedUpdatedAt: expected ?? role.updatedAt },
            })
          : adminFetch<RoleView>('/roles', { method: 'POST', body: value })
      }
      onDone={onSaved}
    >
      <TextField name='name' label='Tên vai trò' required autoComplete='off' />
      <TextField
        name='description'
        label='Mô tả'
        autoComplete='off'
        help='Một câu để người gán vai trò biết khi nào nên dùng.'
      />
      <PermissionsField groups={groups} />
    </FormDialog>
  )
}
