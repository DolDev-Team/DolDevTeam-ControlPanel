import type { BadgeProps } from '~/components/admin/ui'
import type { AssignmentInput } from '~/lib/auth-schema'
import { SYSTEM_ROLES, customRoleKey } from '~/lib/permissions'
import { PLATFORM_SCOPE_LABELS } from '~/lib/platforms'
import type { OperatorView } from '~/server/auth/session'

/** An account with the roles it holds */
export type OperatorRow = OperatorView & { assignments: AssignmentInput[] }

export interface RoleView {
  id: string
  name: string
  description: string | null
  permissions: string[]
  updatedAt: string
}

export interface ProjectOption {
  id: string
  name: string
}

export interface RoleOption {
  /** What an assignment stores */
  key: string
  name: string
  description: string | null
}

/** The built-in roles, then the ones made here */
export function roleOptions(roles: RoleView[]): RoleOption[] {
  return [
    ...SYSTEM_ROLES.map(({ key, name, description }) => ({
      key,
      name,
      description,
    })),
    ...roles.map(({ id, name, description }) => ({
      key: customRoleKey(id),
      name,
      description,
    })),
  ]
}

/** 'Developer · Dol Share · Mobile (iOS, Android)', leaving out what is everything */
export function describeAssignment(
  { role, projectId, platforms }: AssignmentInput,
  roles: RoleOption[],
  projects: ProjectOption[]
): string {
  const roleName =
    roles.find(({ key }) => key === role)?.name ?? 'Vai trò đã xoá'
  const project =
    projectId === null
      ? 'Mọi project'
      : projects.find(({ id }) => id === projectId)?.name ?? 'Project đã xoá'
  return [
    roleName,
    project,
    ...(platforms === 'all' ? [] : [PLATFORM_SCOPE_LABELS[platforms]]),
  ].join(' · ')
}

export interface PersonStatus {
  label: string
  tone: NonNullable<BadgeProps['tone']>
}

/** Whether a run of wrong passwords has this account locked right now */
export function isTemporarilyLocked(
  user: Pick<OperatorView, 'lockedUntil'>,
  now: number = Date.now()
): boolean {
  return user.lockedUntil !== null && Date.parse(user.lockedUntil) > now
}

/** One word for a row. The state that stops this person signing in comes first */
export function personStatus(
  user: Pick<OperatorView, 'isActive' | 'lockedUntil' | 'mustChangePassword'>,
  now: number = Date.now()
): PersonStatus {
  if (!user.isActive) return { label: 'Đã vô hiệu hoá', tone: 'neutral' }
  if (isTemporarilyLocked(user, now)) {
    return { label: 'Tạm khoá', tone: 'danger' }
  }
  if (user.mustChangePassword) {
    return { label: 'Chờ đổi mật khẩu', tone: 'warning' }
  }
  return { label: 'Đang hoạt động', tone: 'success' }
}

/** Whether this person is the only one who can still run the panel */
export function isSoleOwner(
  users: Pick<OperatorView, 'id' | 'isOwner' | 'isActive'>[],
  id: string
): boolean {
  const owners = users.filter((user) => user.isOwner && user.isActive)
  return owners.length === 1 && owners[0].id === id
}

/** The message to forward: where to sign in, with what */
export function credentialsText(
  origin: string,
  email: string,
  password: string
): string {
  return [
    `Trang đăng nhập: ${origin}/admin/login`,
    `Email: ${email}`,
    `Mật khẩu tạm thời: ${password}`,
  ].join('\n')
}
