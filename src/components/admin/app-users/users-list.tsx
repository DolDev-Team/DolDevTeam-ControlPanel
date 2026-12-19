'use client'

import { MoreHorizontal, Plus } from 'lucide-react'
import Link from 'next/link'
import { AppValueText } from '~/components/admin/app-data/app-value'
import {
  Button,
  DataTable,
  EmptyState,
  IconButton,
  Menu,
  PageHeader,
  RelativeTime,
  SearchForm,
} from '~/components/admin/ui'
import type { DataTableColumn, SearchFormProps } from '~/components/admin/ui'
import type { AppColumn, AppValue } from '~/lib/app-tables'
import { providerLabel, userTitle } from '~/lib/app-users'
import type { AppUser } from '~/lib/app-users'
import { useUserActions } from './user-actions'
import type { UserActionsOptions } from './user-actions'
import { UserBadges } from './user-badges'

/** A column of one of the app's tables, shown next to the people it is about */
export interface UserExtra {
  key: string
  column: AppColumn
  /** By account id. Someone with no row has none */
  values: Record<string, AppValue>
}

export interface UsersListProps {
  title: string
  description: string
  actions: UserActionsOptions
  canEdit: boolean
  users: AppUser[]
  /** Already said in words: how many, and what was searched */
  summary: string
  /** A page after the last one, as when the people on it are gone */
  isPastEnd: boolean
  search: SearchFormProps
  extras: UserExtra[]
  /** The address of one account, with `:id` where its id goes */
  userHref: string
}

/** Everyone with an account in the app, a page at a time */
export function UsersList({
  title,
  description,
  actions,
  canEdit,
  users,
  summary,
  isPastEnd,
  search,
  extras,
  userHref,
}: UsersListProps) {
  const { show, menuFor, dialog } = useUserActions(actions)

  const columns: DataTableColumn<AppUser>[] = [
    {
      key: 'person',
      header: 'Người dùng',
      primary: true,
      cell: (user) => {
        const label = userTitle(user)
        const contact = user.email ?? user.phone
        return (
          <span className='block min-w-0'>
            <Link
              href={userHref.replace(':id', user.id)}
              className='block truncate text-[14px] font-medium leading-5 hover:underline'
            >
              {label}
            </Link>
            {contact && contact !== label && (
              <span className='block truncate text-[13px] font-normal leading-5 text-muted-foreground'>
                {contact}
              </span>
            )}
          </span>
        )
      },
    },
    ...extras.map(
      ({ key, column, values }): DataTableColumn<AppUser> => ({
        key,
        header: column.label,
        width: 130,
        cell: ({ id }) =>
          Object.hasOwn(values, id) ? (
            <AppValueText column={column} value={values[id]} />
          ) : (
            <span className='text-muted-foreground'>Chưa có</span>
          ),
      })
    ),
    {
      key: 'status',
      header: 'Trạng thái',
      width: 180,
      cell: (user) => <UserBadges user={user} />,
    },
    {
      key: 'providers',
      header: 'Đăng nhập bằng',
      width: 150,
      hideOnMobile: true,
      cell: ({ providers }) =>
        providers.map(providerLabel).join(', ') || 'Không rõ',
    },
    {
      key: 'lastSignIn',
      header: 'Lần cuối',
      width: 140,
      cell: ({ lastSignInAt }) =>
        lastSignInAt ? (
          <RelativeTime value={lastSignInAt} />
        ) : (
          <span className='text-muted-foreground'>Chưa đăng nhập</span>
        ),
    },
    ...(canEdit
      ? [
          {
            key: 'actions',
            header: '',
            align: 'right' as const,
            width: 68,
            cell: (user: AppUser) => (
              <Menu
                trigger={
                  <IconButton label={`Thao tác với ${userTitle(user)}`}>
                    <MoreHorizontal aria-hidden strokeWidth={1.75} />
                  </IconButton>
                }
                items={menuFor(user)}
              />
            ),
          },
        ]
      : []),
  ]

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          canEdit && (
            <Button variant='primary' onClick={() => show({ kind: 'create' })}>
              <Plus aria-hidden strokeWidth={1.75} />
              Thêm người dùng
            </Button>
          )
        }
      />
      <div className='mb-3 flex flex-wrap items-center gap-2'>
        <SearchForm {...search} />
      </div>
      <p role='status' className='adm-help mb-3'>
        {summary}
      </p>
      <DataTable
        rows={users}
        getId={({ id }) => id}
        columns={columns}
        caption={title}
        empty={
          isPastEnd ? (
            <EmptyState
              title='Trang này không có ai'
              description='Hãy về trang trước.'
            />
          ) : (
            <EmptyState
              title={search.value ? 'Không tìm thấy ai' : 'Chưa có người dùng'}
              description={
                search.value
                  ? 'Thử một phần email, tên, hoặc dán ID người dùng.'
                  : 'Người đăng ký trong app sẽ hiện ở đây.'
              }
            />
          )
        }
      />
      {dialog}
    </>
  )
}
