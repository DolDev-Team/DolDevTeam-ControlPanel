import type { PermissionGroup } from '~/lib/permissions'
import {
  CORE_PERMISSIONS,
  MODULE_ACTION_LABELS,
  SYSTEM_ROLES,
  completePermissions,
  permissionMatches,
} from '~/lib/permissions'
import { announcements } from './announcements/manifest'
import { appControl } from './app-control/manifest'
import { appData } from './app-data/manifest'
import { appUsers } from './app-users/manifest'
import { customConfig } from './custom-config/manifest'
import { featureFlags } from './feature-flags/manifest'
import { files } from './files/manifest'
import { integration } from './integration/manifest'
import { remoteConfig } from './remote-config/manifest'
import { variables } from './variables/manifest'
import { website } from './website/manifest'
import type { DocumentDef, ModuleManifest } from './types'

/**
 * Every module there is. Adding one here gives it a place in the sidebar, a switch on
 * each project, its permissions in the role editor and the document API. Its pages
 * are in ./pages.tsx. See docs/add-a-module.md.
 */
export const MODULES: ModuleManifest[] = [
  appControl,
  featureFlags,
  announcements,
  remoteConfig,
  website,
  appUsers,
  appData,
  customConfig,
  variables,
  files,
  integration,
]

export function findModule(id: string): ModuleManifest | undefined {
  return MODULES.find((module) => module.id === id)
}

export function findDocument(
  moduleId: string,
  key: string
): DocumentDef | undefined {
  const documents = (findModule(moduleId)?.documents ?? []) as DocumentDef[]
  return documents.find((document) => document.key === key)
}

/** Every permission a role can hold, grouped the way the role editor shows them */
export const PERMISSION_GROUPS: PermissionGroup[] = [
  CORE_PERMISSIONS,
  ...MODULES.map((module) => ({
    label: module.name,
    permissions: module.actions.map((action) => ({
      id: `${module.id}.${action}`,
      label: MODULE_ACTION_LABELS[action],
    })),
  })),
]

const KNOWN_PERMISSIONS = new Set(
  PERMISSION_GROUPS.flatMap((group) => group.permissions.map(({ id }) => id))
)

/**
 * A custom role's permissions, ready to store. Roles spell permissions out; patterns
 * such as `*` belong to the built-in ones. A permission of a module that has since
 * been removed is dropped rather than refused, so an old role can still be edited.
 */
export function checkedPermissions(permissions: string[]): string[] {
  return completePermissions(
    permissions.filter((permission) => KNOWN_PERMISSIONS.has(permission))
  ).filter((permission) => KNOWN_PERMISSIONS.has(permission))
}

/** Module ids that exist, in the order of the registry */
export function checkedModules(ids: string[]): string[] {
  return MODULES.filter(({ id }) => ids.includes(id)).map(({ id }) => id)
}

/** The permissions a built-in role comes down to today */
export function systemRolePermissions(key: string): string[] {
  const patterns = SYSTEM_ROLES.find((role) => role.key === key)?.permissions
  return [...KNOWN_PERMISSIONS].filter((permission) =>
    patterns?.some((pattern) => permissionMatches(pattern, permission))
  )
}
