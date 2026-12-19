'use client'

import { ChevronDown } from 'lucide-react'
import { Badge } from '~/components/admin/ui/badge'
import { Menu } from '~/components/admin/ui/menu'
import { cn } from '~/lib/utils'
import type { AdminSession } from '~/server/auth/session'
import { ACCOUNT_HREF } from './nav'
import { useLogout } from './use-logout'

/** The name people go by: Vietnamese names end with the given name */
export function givenName(name: string): string {
  const words = name.trim().split(/\s+/)
  return words[words.length - 1] ?? ''
}

/** The letter people go by */
export function initialOf(name: string): string {
  return (givenName(name)[0] ?? '?').toLocaleUpperCase('vi')
}

/** The roles someone holds. With none they can sign in and see nothing */
export function RoleBadges({
  admin,
  className,
}: {
  admin: Pick<AdminSession, 'isOwner' | 'roleNames'>
  className?: string
}) {
  return (
    <div className={cn('flex flex-wrap gap-1', className)}>
      {admin.roleNames.length > 0 ? (
        admin.roleNames.map((name) => (
          <Badge key={name} tone={admin.isOwner ? 'brand' : 'neutral'}>
            {name}
          </Badge>
        ))
      ) : (
        <Badge tone='warning'>Chưa có vai trò</Badge>
      )}
    </div>
  )
}

/** Avatar in the topbar; holds Tài khoản, which is nowhere else, and Đăng xuất */
export function UserMenu({ admin }: { admin: AdminSession }) {
  const logout = useLogout()
  return (
    <Menu
      align='end'
      header={
        <div className='min-w-0'>
          <p className='truncate text-sm font-medium text-foreground'>
            {admin.name}
          </p>
          <p className='truncate text-[13px] leading-5 text-muted-foreground'>
            {admin.email}
          </p>
          <RoleBadges admin={admin} className='mt-2' />
        </div>
      }
      trigger={
        <button
          type='button'
          className='adm-user-trigger'
          aria-label={`Tài khoản của ${admin.name}`}
        >
          <span aria-hidden className='adm-avatar'>
            {initialOf(admin.name)}
          </span>
          <span className='adm-user-name'>{admin.name}</span>
          <span aria-hidden className='adm-user-name adm-user-name--short'>
            {givenName(admin.name)}
          </span>
          <ChevronDown
            aria-hidden
            className='adm-user-chevron h-[16px] w-[16px] shrink-0'
            strokeWidth={1.75}
          />
        </button>
      }
      items={[
        { label: 'Tài khoản', href: ACCOUNT_HREF },
        'separator',
        { label: 'Đăng xuất', onSelect: logout },
      ]}
    />
  )
}
