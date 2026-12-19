import { z } from 'zod'
import { ChangeList } from '~/components/admin/documents/change-list'
import { isPlainObject } from '~/lib/objects'
import { PLATFORMS } from '~/lib/platforms'

const documentChanges = z.array(
  z.object({
    layer: z.enum(['base', ...PLATFORMS]),
    label: z.string(),
    before: z.string(),
    after: z.string(),
  })
)

/** Names for what the log stores under a technical key. Others show as they are */
const KEY_LABELS: Record<string, string> = {
  name: 'Tên',
  description: 'Mô tả',
  iconUrl: 'Icon',
  modules: 'Module',
  isArchived: 'Lưu trữ',
  isProtected: 'Bảo vệ',
  isOwner: 'Chủ sở hữu',
  isActive: 'Đang hoạt động',
  assignments: 'Vai trò',
  permissions: 'Quyền',
  platforms: 'Nền tảng',
  environmentId: 'Môi trường',
  config: 'Thông tin kết nối',
  expiresAt: 'Ngày hết hạn',
  secretReplaced: 'Thay bí mật',
  number: 'Bản số',
  restoredFrom: 'Khôi phục từ bản',
  note: 'Ghi chú',
  kind: 'Loại',
  hint: 'Đuôi khoá',
  key: 'Mã',
  slug: 'Mã project',
  email: 'Email',
  phone: 'Số điện thoại',
  emailConfirmed: 'Email đã xác nhận',
  passwordChanged: 'Đổi mật khẩu',
  bannedUntil: 'Khoá đến',
  sessionsEnded: 'Số phiên đã kết thúc',
  version: 'Phiên bản',
}

function asText(value: unknown): string {
  if (value === undefined || value === null || value === '') return 'Để trống'
  if (typeof value === 'boolean') return value ? 'Có' : 'Không'
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

/** Every key the two sides have, with what it was and what it became */
function keyRows(before: unknown, after: unknown) {
  const old = isPlainObject(before) ? before : {}
  const next = isPlainObject(after) ? after : {}
  return [...new Set([...Object.keys(old), ...Object.keys(next)])]
    .filter((key) => key !== 'changes')
    .map((key) => ({
      key,
      label: KEY_LABELS[key] ?? key,
      before: key in old ? asText(old[key]) : null,
      after: key in next ? asText(next[key]) : null,
    }))
}

/** Whether an entry has more to show than its own line */
export function hasAuditDetail(before: unknown, after: unknown): boolean {
  return (
    keyRows(before, after).length > 0 ||
    (Array.isArray(after) && after.length > 0) ||
    (isPlainObject(after) &&
      Array.isArray(after.changes) &&
      after.changes.length > 0)
  )
}

/** What an entry of the log changed, as far as it was recorded */
export function AuditDetail({
  before,
  after,
}: {
  before: unknown
  after: unknown
}) {
  const changes = documentChanges.safeParse(
    isPlainObject(after) ? after.changes : after
  )
  const rows = keyRows(before, after)
  return (
    <div className='grid gap-4'>
      {rows.length > 0 && (
        <dl className='grid gap-1.5 text-[13px] leading-5'>
          {rows.map((row) => (
            <div
              key={row.key}
              className='grid gap-x-4 sm:grid-cols-[160px_minmax(0,1fr)]'
            >
              <dt className='text-muted-foreground'>{row.label}</dt>
              <dd className='[overflow-wrap:anywhere]'>
                {row.before !== null && row.after !== null
                  ? `${row.before} → ${row.after}`
                  : row.after ?? row.before}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {changes.success && changes.data.length > 0 && (
        <ChangeList changes={changes.data} />
      )}
    </div>
  )
}
