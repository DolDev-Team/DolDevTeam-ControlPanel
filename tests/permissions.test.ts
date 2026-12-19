import { describe, expect, test } from 'bun:test'
import type { Access, Grant } from '~/lib/permissions'
import { can, completePermissions, permissionMatches } from '~/lib/permissions'
import {
  PERMISSION_GROUPS,
  checkedPermissions,
  systemRolePermissions,
} from '~/modules/registry'

const grant = (value: Partial<Grant>): Access => ({
  isOwner: false,
  grants: [{ projectId: 'p1', platforms: 'all', permissions: ['*'], ...value }],
})

describe('patterns', () => {
  test.each([
    ['*', 'keys.manage', true],
    ['*.read', 'remote-config.read', true],
    ['*.read', 'remote-config.write', false],
    ['keys.*', 'keys.manage', true],
    ['keys.*', 'connectors.manage', false],
    ['keys.manage', 'keys.manage', true],
    ['keys', 'keys.manage', false],
  ])('%s against %s is %p', (pattern, permission, expected) => {
    expect(permissionMatches(pattern, permission)).toBe(expected)
  })
})

describe('can', () => {
  test('nobody may do anything without a grant, an owner everything', () => {
    const target = { projectId: 'p1' }
    expect(can({ isOwner: false, grants: [] }, 'project.read', target)).toBe(
      false
    )
    expect(can({ isOwner: true, grants: [] }, 'keys.manage', target)).toBe(true)
  })

  test('a grant reaches its own project, and null reaches all', () => {
    expect(can(grant({}), 'project.read', { projectId: 'p1' })).toBe(true)
    expect(can(grant({}), 'project.read', { projectId: 'p2' })).toBe(false)
    expect(can(grant({}), 'project.create', { projectId: null })).toBe(false)
    const everywhere = grant({ projectId: null })
    expect(can(everywhere, 'project.read', { projectId: 'p2' })).toBe(true)
    expect(can(everywhere, 'project.create', { projectId: null })).toBe(true)
  })

  test('a Mobile role covers iOS and Android, not Desktop nor the common value', () => {
    const mobile = grant({ platforms: 'mobile' })
    const at = (layer: 'ios' | 'android' | 'windows' | 'web' | 'base') =>
      can(mobile, 'remote-config.write', { projectId: 'p1', layer })
    expect(at('ios')).toBe(true)
    expect(at('android')).toBe(true)
    expect(at('windows')).toBe(false)
    expect(at('web')).toBe(false)
    expect(at('base')).toBe(false)
  })

  test('a Mobile role cannot change what every platform shares', () => {
    const mobile = grant({ platforms: 'mobile' })
    const target = { projectId: 'p1' }
    expect(can(mobile, 'project.read', target)).toBe(true)
    expect(can(mobile, 'project.manage', target)).toBe(false)
    expect(can(mobile, 'keys.manage', target)).toBe(false)
    expect(can(mobile, 'connectors.manage', target)).toBe(false)
  })
})

describe('roles', () => {
  test('a custom role always sees the project and what it changes', () => {
    expect(completePermissions(['remote-config.publish'])).toEqual([
      'project.read',
      'remote-config.publish',
      'remote-config.read',
    ])
  })

  test('a custom role cannot hold a pattern or a made-up permission', () => {
    expect(checkedPermissions(['*', '*.write', 'x.manage'])).toEqual([
      'project.read',
    ])
  })

  test('built-in roles come down to what their names say', () => {
    const all = PERMISSION_GROUPS.flatMap((group) =>
      group.permissions.map(({ id }) => id)
    )
    expect(systemRolePermissions('admin')).toEqual(all)
    expect(
      systemRolePermissions('viewer').every((id) => id.endsWith('.read'))
    ).toBe(true)
    expect(systemRolePermissions('developer')).not.toContain('keys.manage')
    expect(systemRolePermissions('developer')).toContain(
      'remote-config.publish'
    )
  })
})
