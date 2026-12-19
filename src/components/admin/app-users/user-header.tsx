'use client'

import { MoreHorizontal } from 'lucide-react'
import { Button, IconButton, Menu, PageHeader } from '~/components/admin/ui'
import { userTitle } from '~/lib/app-users'
import type { AppUser } from '~/lib/app-users'
import { useUserActions } from './user-actions'
import type { UserActionsOptions } from './user-actions'
import { UserBadges } from './user-badges'

/** The top of one account's page, with everything that can be done to it */
export function UserHeader({
  user,
  canEdit,
  actions,
}: {
  user: AppUser
  canEdit: boolean
  actions: UserActionsOptions
}) {
  const { show, menuFor, dialog } = useUserActions(actions)
  const title = userTitle(user)
  return (
    <>
      <PageHeader
        title={title}
        description={user.email !== title ? user.email : undefined}
        status={<UserBadges user={user} />}
        actions={
          canEdit && (
            <>
              <Button onClick={() => show({ kind: 'edit', user })}>
                Sửa tài khoản
              </Button>
              <Menu
                trigger={
                  <IconButton label='Thao tác khác với tài khoản này'>
                    <MoreHorizontal aria-hidden strokeWidth={1.75} />
                  </IconButton>
                }
                // Editing has a button of its own here
                items={menuFor(user).slice(1)}
              />
            </>
          )
        }
      />
      {dialog}
    </>
  )
}
