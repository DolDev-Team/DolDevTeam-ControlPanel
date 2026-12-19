import type { Layer, PlatformScope } from './platforms'
import { PLATFORMS, scopeCovers } from './platforms'

/**
 * Who may do what. A permission is `<area>.<action>`, such as `keys.manage` or
 * `remote-config.publish`. Pure, so the server decides with the same function the
 * screens hide buttons with. The server's answer is the one that counts.
 */

export interface PermissionInfo {
  id: string
  label: string
  help?: string
}

export interface PermissionGroup {
  label: string
  permissions: PermissionInfo[]
}

/** What exists with no module at all. Each module adds its own in its manifest */
export const CORE_PERMISSIONS: PermissionGroup = {
  label: 'Project',
  permissions: [
    {
      id: 'project.read',
      label: 'Xem project',
      help: 'Thông tin, nền tảng, môi trường, khoá công khai và tên kết nối.',
    },
    {
      id: 'project.manage',
      label: 'Sửa project',
      help: 'Thông tin, nền tảng, môi trường và module đang bật.',
    },
    {
      id: 'project.create',
      label: 'Thêm project mới',
      help: 'Chỉ có tác dụng khi vai trò được gán cho mọi project.',
    },
    { id: 'keys.manage', label: 'Tạo và thu hồi khoá' },
    {
      id: 'connectors.manage',
      label: 'Sửa kết nối',
      help: 'Gồm cả việc nhập bí mật. Không ai xem lại được bí mật đã lưu.',
    },
    {
      id: 'media.manage',
      label: 'Tải lên và xoá ảnh',
      help: 'Cần cho người sửa nội dung có hình.',
    },
    { id: 'audit.read', label: 'Xem nhật ký của project' },
  ],
}

export type ModuleAction = 'read' | 'write' | 'publish' | 'support' | 'data'

export const MODULE_ACTION_LABELS: Record<ModuleAction, string> = {
  read: 'Xem',
  write: 'Sửa bản nháp',
  publish: 'Xuất bản và khôi phục',
  support: 'Hỗ trợ người dùng',
  data: 'Sửa dữ liệu của app',
}

export interface SystemRole {
  key: string
  name: string
  description: string
  permissions: string[]
}

/** Built in, so they are the same everywhere and cannot be edited by accident */
export const SYSTEM_ROLES: SystemRole[] = [
  {
    key: 'admin',
    name: 'Admin',
    description:
      'Làm mọi việc trong phạm vi được gán, kể cả khoá và kết nối. Không quản lý người vận hành.',
    permissions: ['*'],
  },
  {
    key: 'developer',
    name: 'Developer',
    description:
      'Xem tất cả, tải ảnh, sửa và xuất bản cấu hình của các module.',
    permissions: ['*.read', '*.write', '*.publish', 'media.manage'],
  },
  {
    key: 'support',
    name: 'Support',
    description: 'Xem tất cả và hỗ trợ người dùng của app.',
    permissions: ['*.read', '*.support'],
  },
  {
    key: 'viewer',
    name: 'Viewer',
    description: 'Chỉ xem.',
    permissions: ['*.read'],
  },
]

const CUSTOM_ROLE_PREFIX = 'custom:'

/** How an assignment refers to a role someone made here */
export function customRoleKey(id: string): string {
  return `${CUSTOM_ROLE_PREFIX}${id}`
}

export function isCustomRoleKey(key: string): boolean {
  return key.startsWith(CUSTOM_ROLE_PREFIX)
}

export interface Grant {
  /** null reaches every project, also ones added later */
  projectId: string | null
  platforms: PlatformScope
  permissions: string[]
}

export interface Access {
  isOwner: boolean
  grants: Grant[]
}

/** `*`, `*.read`, `keys.*` or the permission itself */
export function permissionMatches(
  pattern: string,
  permission: string
): boolean {
  if (pattern === '*' || pattern === permission) return true
  const [area, action] = pattern.split('.')
  const [wantedArea, wantedAction] = permission.split('.')
  if (area === '*') return action === wantedAction
  return action === '*' && area === wantedArea
}

/**
 * Permissions over things every platform shares. A role held for Mobile only cannot
 * use them: renaming the project or revoking a key reaches Desktop as well.
 */
const WHOLE_PROJECT = [
  'project.manage',
  'project.create',
  'keys.manage',
  'connectors.manage',
]

/**
 * What a chosen set really needs to be usable: seeing the project, and seeing a
 * module before changing it.
 */
export function completePermissions(permissions: string[]): string[] {
  const complete = new Set(['project.read', ...permissions])
  for (const permission of permissions) {
    const [area, action] = permission.split('.')
    if (['write', 'publish', 'support', 'data'].includes(action)) {
      complete.add(`${area}.read`)
    }
  }
  return [...complete].sort()
}

export interface PermissionTarget {
  /** null asks about every project at once, as adding one does */
  projectId: string | null
  /** Left out, any platform will do: the caller checks layers itself */
  layer?: Layer
}

export function can(
  access: Access,
  permission: string,
  {
    projectId,
    layer = WHOLE_PROJECT.includes(permission) ? 'base' : undefined,
  }: PermissionTarget
): boolean {
  if (access.isOwner) return true
  return access.grants.some(
    (grant) =>
      (grant.projectId === null || grant.projectId === projectId) &&
      (layer === undefined || scopeCovers(grant.platforms, layer)) &&
      grant.permissions.some((pattern) =>
        permissionMatches(pattern, permission)
      )
  )
}

/** The layers someone may touch with a permission, to switch off the rest of a form */
export function coveredLayers(
  access: Access,
  permission: string,
  projectId: string
): Layer[] {
  return (['base', ...PLATFORMS] as Layer[]).filter((layer) =>
    can(access, permission, { projectId, layer })
  )
}
