import { Badge } from '~/components/admin/ui/badge'
import { isBanned } from '~/lib/app-users'
import type { AppUser } from '~/lib/app-users'

/** Where an account stands. Two things can be true at once */
export function UserBadges({ user }: { user: AppUser }) {
  const banned = isBanned(user)
  const unconfirmed =
    user.email !== null && user.emailConfirmedAt === null && !user.isAnonymous
  return (
    <span className='inline-flex flex-wrap items-center gap-1.5'>
      {banned && <Badge tone='danger'>Đang khoá</Badge>}
      {unconfirmed && <Badge tone='warning'>Chưa xác nhận email</Badge>}
      {user.isAnonymous && <Badge>Khách</Badge>}
      {!banned && !unconfirmed && !user.isAnonymous && (
        <Badge tone='success'>Hoạt động</Badge>
      )}
    </span>
  )
}
