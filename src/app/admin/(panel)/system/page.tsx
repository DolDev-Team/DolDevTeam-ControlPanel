import { CopyBlock } from '~/components/admin/setup/copy-block'
import { RecheckButton } from '~/components/admin/setup/recheck-button'
import { SYSTEM_HREF } from '~/components/admin/shell/nav'
import { AccessTokenSection } from '~/components/admin/system/access-token-section'
import { MigrateButton } from '~/components/admin/system/migrate-button'
import { Badge } from '~/components/admin/ui/badge'
import { FormSection } from '~/components/admin/ui/field'
import { PageHeader } from '~/components/admin/ui/page-header'
import { RelativeTime } from '~/components/admin/ui/relative-time'
import { MODULES } from '~/modules/registry'
import { requireAdmin } from '~/server/auth/guard'
import { getDb, isDbError } from '~/server/db'
import { migrationSql } from '~/server/db/migrations'
import { getEnvChecklist, getServerEnv } from '~/server/env'
import {
  SETUP_STEPS,
  getPanelStatus,
  loadAccessTokenStatus,
  loadMigrateAccess,
} from '~/server/status'
import type { AccessTokenStatus } from '~/server/status'

export const metadata = { title: 'Hệ thống' }

/** What each variable is for. Names only: a value never reaches a page */
const ENV_HELP: Record<string, string> = {
  SUPABASE_URL: 'Địa chỉ project Supabase của trang quản trị.',
  SUPABASE_SECRET_KEY: 'Secret key của project đó.',
  SUPABASE_SERVICE_ROLE_KEY:
    'Tên cũ của Secret key. Không cần khi đã có SUPABASE_SECRET_KEY.',
  SUPABASE_ACCESS_TOKEN:
    'Không bắt buộc. Để trang quản trị tự chạy SQL và nối project mới. Có thể lưu ở ngay trang này thay cho biến.',
  APP_ENCRYPTION_KEY:
    'Mã hoá bí mật của các kết nối. Mất khoá này là phải nhập lại mọi bí mật.',
  ADMIN_EMAIL: 'Chỉ dùng để tạo chủ sở hữu đầu tiên.',
  ADMIN_PASSWORD:
    'Chỉ dùng để tạo chủ sở hữu đầu tiên. Nên xoá sau khi đã đăng nhập được.',
  ADMIN_SESSION_SECRET: 'Ký phiên đăng nhập. Bỏ trống thì tạo từ Secret key.',
  TRUST_PROXY: 'Chỉ đặt khi chạy sau một proxy của riêng bạn.',
  CRON_SECRET: 'Dành cho việc chạy theo lịch, chưa dùng ở giai đoạn này.',
}

/** null when it cannot be read: this page must open to say what is wrong */
async function readTokenStatus(): Promise<AccessTokenStatus | null> {
  try {
    return await loadAccessTokenStatus(await getDb())
  } catch (error) {
    if (!isDbError(error)) throw error
    return null
  }
}

/** The panel's own health, for owners */
export default async function SystemPage() {
  const admin = await requireAdmin({ path: SYSTEM_HREF, ownerOnly: true })
  const status = await getPanelStatus({ signedIn: true })
  const step = SETUP_STEPS[status.state]
  const healthy = status.state === 'ready'
  const schemaBehind = status.state === 'schema_behind'
  const [token, migrateAccess] = await Promise.all([
    readTokenStatus(),
    schemaBehind ? loadMigrateAccess(status) : null,
  ])
  const rows = [
    {
      label: 'Cấu trúc dữ liệu',
      value:
        status.schemaVersion === null
          ? 'Không đọc được'
          : `Phiên bản ${status.schemaVersion} / ${status.latestSchemaVersion}`,
    },
    {
      label: 'Thời gian phản hồi',
      value:
        status.latencyMs === null
          ? 'Không đo được'
          : `${Math.round(status.latencyMs)} ms`,
    },
    {
      label: 'Lưu bí mật',
      value: status.canStoreSecrets
        ? 'Sẵn sàng'
        : 'Chưa được, hãy đặt APP_ENCRYPTION_KEY',
    },
    {
      label: 'Module',
      value: MODULES.map(({ name }) => name).join(', '),
    },
  ]
  return (
    <>
      <PageHeader
        title='Hệ thống'
        description='Tình trạng của chính trang quản trị, không phải của các app.'
        status={
          <Badge tone={healthy ? 'success' : 'warning'}>{step.title}</Badge>
        }
        actions={<RecheckButton />}
      />
      <div>
        <FormSection title='Cơ sở dữ liệu'>
          {!healthy && !schemaBehind && (
            <p className='text-[14px] leading-6'>{step.action}</p>
          )}
          <dl className='grid gap-3 text-[14px] leading-5'>
            {rows.map(({ label, value }) => (
              <div
                key={label}
                className='grid gap-x-4 gap-y-1 sm:grid-cols-[200px_minmax(0,1fr)]'
              >
                <dt className='text-muted-foreground'>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
            <div className='grid gap-x-4 gap-y-1 sm:grid-cols-[200px_minmax(0,1fr)]'>
              <dt className='text-muted-foreground'>Kiểm tra lúc</dt>
              <dd>
                <RelativeTime value={status.checkedAt} />
              </dd>
            </div>
          </dl>
          {schemaBehind && (
            <div className='grid gap-4 border-t border-border pt-5'>
              {migrateAccess && (
                <div className='flex flex-wrap items-center justify-between gap-3'>
                  <p className='min-w-0 flex-1 basis-60 text-[14px] leading-6'>
                    Trang quản trị tự chạy được đoạn SQL dưới đây.
                  </p>
                  <MigrateButton access={migrateAccess} email={admin.email} />
                </div>
              )}
              <CopyBlock
                label='SQL cần chạy'
                text={migrationSql(status.schemaVersion ?? 0)}
                copyLabel='Sao chép SQL'
              >
                <p className='adm-help'>
                  {migrateAccess ? 'Hoặc tự làm: mở' : 'Mở'} SQL Editor của
                  Supabase, dán đoạn này, bấm Run rồi tải lại trang.
                </p>
              </CopyBlock>
            </div>
          )}
        </FormSection>

        {token && (
          <AccessTokenSection
            token={token}
            canSave={status.canStoreSecrets && !schemaBehind}
            email={admin.email}
          />
        )}

        <FormSection
          title='Biến môi trường'
          description='Trang này chỉ biết biến nào đã đặt, và không bao giờ hiện giá trị.'
        >
          <ul className='grid gap-4'>
            {getEnvChecklist(getServerEnv()).map(({ name, set }) => (
              <li
                key={name}
                className='flex flex-wrap items-start justify-between gap-x-4 gap-y-1'
              >
                <div className='min-w-0 flex-1 basis-60'>
                  <code className='text-[13px] font-medium'>{name}</code>
                  <p className='adm-help'>{ENV_HELP[name]}</p>
                </div>
                <Badge tone={set ? 'success' : 'neutral'}>
                  {set ? 'Đã đặt' : 'Chưa đặt'}
                </Badge>
              </li>
            ))}
          </ul>
        </FormSection>

        <FormSection
          title='SQL của cơ sở dữ liệu'
          description='Để dựng lại từ đầu ở một project Supabase khác. Chạy lại nhiều lần cũng không sao.'
        >
          <CopyBlock
            label='Toàn bộ cấu trúc'
            text={migrationSql()}
            copyLabel='Sao chép SQL'
          />
        </FormSection>
      </div>
    </>
  )
}
