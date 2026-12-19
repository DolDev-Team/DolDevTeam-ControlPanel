import { Check, ChevronRight, ExternalLink } from 'lucide-react'
import { Badge } from '~/components/admin/ui/badge'
import { Button } from '~/components/admin/ui/button'
import { FormSection } from '~/components/admin/ui/field'
import type { SetupState, SetupStep } from '~/server/status'
import { CopyBlock } from './copy-block'
import { GeneratedSecrets } from './generated-secrets'
import { RecheckButton } from './recheck-button'
import { Code, RichText } from './rich-text'
import type { GeneratedName } from './secrets'

const SUPABASE_DASHBOARD = 'https://supabase.com/dashboard'

export interface SetupGuideProps {
  /** Production shows the same static page whatever is missing */
  production: boolean
  /** null in production */
  state: SetupState | null
  /** The state's title and next action; null in production */
  step: SetupStep | null
  missing: string[]
  envWarnings: string[]
  showVercelNote: boolean
  /** A fixed next step from the database layer, development only */
  advice: string | null
  staticSteps: string[]
  /** What to run in the SQL Editor; null when this state needs no SQL */
  sql: string | null
}

const STAGES = [
  {
    label: 'Tệp .env',
    states: [
      'env_file_unreadable',
      'not_configured',
      'missing_vars',
      'wrong_key_type',
      'bad_url',
    ],
  },
  { label: 'Kết nối', states: ['unreachable', 'auth'] },
  {
    label: 'Bảng dữ liệu',
    states: ['missing_schema', 'schema_behind', 'permission'],
  },
  { label: 'Chủ sở hữu', states: ['no_admin'] },
] satisfies { label: string; states: SetupState[] }[]

/** Where this state stands among the four stages, for the progress rail */
function stageIndexOf(state: SetupState): number {
  return STAGES.findIndex(({ states }) =>
    (states as SetupState[]).includes(state)
  )
}

/** Four stages with the current one named, so the guide reads as a short road */
function StageRail({ state }: { state: SetupState }) {
  const current = stageIndexOf(state)
  return (
    <ol className='mt-6 grid grid-cols-4 gap-2' aria-label='Tiến độ thiết lập'>
      {STAGES.map(({ label }, index) => {
        const done = index < current
        const active = index === current
        return (
          <li
            key={label}
            aria-current={active ? 'step' : undefined}
            className='min-w-0'
          >
            <span
              aria-hidden='true'
              className={
                done || active
                  ? 'block h-1 rounded-full bg-brand-deep'
                  : 'block h-1 rounded-full bg-border'
              }
            />
            <span
              className={
                active
                  ? 'mt-2 flex items-start gap-1 text-[13px] font-medium leading-[18px] text-foreground'
                  : 'mt-2 flex items-start gap-1 text-[13px] leading-[18px] text-muted-foreground'
              }
            >
              {done && (
                <Check
                  aria-label='Đã xong'
                  className='mt-px h-3.5 w-3.5 shrink-0'
                  strokeWidth={2}
                />
              )}
              <span className='min-w-0'>{label}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/** A plain link to a dashboard, opening beside the guide */
function DashboardLink() {
  return (
    <Button asChild>
      <a href={SUPABASE_DASHBOARD} target='_blank' rel='noopener'>
        Mở Supabase Dashboard
        <ExternalLink aria-hidden className='h-4 w-4' strokeWidth={1.75} />
        <span className='sr-only'> (mở tab mới)</span>
      </a>
    </Button>
  )
}

/** What to run in the SQL Editor */
function SqlSection({ sql }: { sql: string }) {
  return (
    <FormSection
      title='Đoạn SQL cần chạy'
      description='Mở SQL Editor trong dashboard, dán đoạn này rồi bấm Run. Chạy lại nhiều lần cũng không sao.'
    >
      <CopyBlock label='SQL' text={sql} copyLabel='Sao chép SQL' />
    </FormSection>
  )
}

/** The note every deployment on Vercel needs: variables only reach new builds */
function VercelNote() {
  return (
    <p className='adm-help'>
      <RichText text='Trên Vercel: đặt biến trong Project Settings > Environment Variables, sau đó bấm Redeploy. Biến mới chỉ có hiệu lực ở lần triển khai tiếp theo.' />
    </p>
  )
}

/** The same page for every problem: a stranger learns nothing about this panel */
function ProductionGuide({
  showVercelNote,
  staticSteps,
  sql,
}: Pick<SetupGuideProps, 'showVercelNote' | 'staticSteps' | 'sql'>) {
  return (
    <>
      <h1 className='adm-title'>Thiết lập trang quản trị</h1>
      <p className='adm-help mt-1'>
        Trang quản trị chưa sẵn sàng. Chủ sở hữu làm theo các bước dưới đây.
      </p>
      <div className='mt-8'>
        <FormSection title='Các bước thiết lập'>
          <ol className='grid gap-3'>
            {staticSteps.map((step, index) => (
              <li key={step} className='flex gap-3 text-sm leading-[22px]'>
                <span
                  aria-hidden='true'
                  className='flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-accent text-[12px] font-medium tabular-nums text-brand-deep'
                >
                  {index + 1}
                </span>
                <span className='min-w-0'>
                  <span className='sr-only'>Bước {index + 1}: </span>
                  <RichText text={step} />
                </span>
              </li>
            ))}
          </ol>
          {showVercelNote && <VercelNote />}
          <p className='adm-help'>
            Trạng thái chi tiết của từng bước xem bằng lệnh{' '}
            <Code>bun run db status</Code> trên máy có cấu hình.
          </p>
          <div className='flex flex-wrap gap-2'>
            <RecheckButton />
            <DashboardLink />
          </div>
        </FormSection>
        {sql && <SqlSection sql={sql} />}
      </div>
    </>
  )
}

/** Which values the browser may offer to generate in this state */
function generatedNames(state: SetupState): GeneratedName[] {
  if (state === 'not_configured')
    return ['APP_ENCRYPTION_KEY', 'ADMIN_PASSWORD']
  return state === 'no_admin' ? ['ADMIN_PASSWORD'] : []
}

/** Exact state and next action, for the person who owns this machine */
function DevelopmentGuide({
  state,
  step,
  missing,
  envWarnings,
  showVercelNote,
  advice,
  staticSteps,
  sql,
}: Omit<SetupGuideProps, 'production' | 'state' | 'step'> & {
  state: SetupState
  step: SetupStep
}) {
  const names = generatedNames(state)
  const usesDashboard = state !== 'env_file_unreadable' && state !== 'no_admin'
  return (
    <>
      <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
        <h1 className='adm-title'>Thiết lập trang quản trị</h1>
        <Badge tone='warning'>Chưa sẵn sàng</Badge>
      </div>
      <p className='adm-help mt-1'>
        Trên máy phát triển, trang này nêu đúng chỗ đang vướng. Bản chạy thật
        chỉ hiện các bước chung.
      </p>
      <StageRail state={state} />
      <div className='mt-8'>
        <FormSection title={step.title}>
          <p className='text-sm leading-[22px] text-muted-foreground'>
            <RichText text={step.action} />
          </p>
          {missing.length > 0 && (
            <div className='grid gap-2'>
              <p className='adm-label'>Các biến cần thêm</p>
              <ul className='flex flex-wrap gap-1.5'>
                {missing.map((name) => (
                  <li key={name}>
                    <Code>{name}</Code>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {envWarnings.length > 0 && (
            <div className='grid gap-2'>
              <p className='adm-label'>Các dòng bị đọc sai</p>
              <ul className='flex flex-wrap gap-1.5'>
                {envWarnings.map((name) => (
                  <li key={name}>
                    <Code>{name}</Code>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {advice && (
            <p className='text-sm leading-[22px] text-muted-foreground'>
              <RichText text={advice} />
            </p>
          )}
          {showVercelNote && <VercelNote />}
          <div className='flex flex-wrap gap-2'>
            <RecheckButton />
            {usesDashboard && <DashboardLink />}
          </div>
        </FormSection>
        {sql && <SqlSection sql={sql} />}
        {names.length > 0 && (
          <FormSection
            title={
              names.length > 1
                ? 'Tạo khoá và mật khẩu'
                : 'Tạo mật khẩu quản trị đầu tiên'
            }
            description='Tạo ngay trong trình duyệt này, không gửi đi đâu và không lưu lại.'
          >
            <GeneratedSecrets names={names} />
            {names.includes('ADMIN_PASSWORD') && (
              <p className='adm-help'>
                Điền email của bạn vào <Code>ADMIN_EMAIL</Code>. Sau lần đăng
                nhập đầu tiên, hãy xoá <Code>ADMIN_PASSWORD</Code> khỏi{' '}
                <Code>.env</Code>.
              </p>
            )}
          </FormSection>
        )}
        {staticSteps.length > 0 && (
          <details className='adm-section group'>
            <summary className='flex cursor-pointer select-none list-none items-center gap-2 rounded-[16px] px-4 py-4 text-[15px] font-semibold leading-[22px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:px-6 [&::-webkit-details-marker]:hidden'>
              <ChevronRight
                aria-hidden
                className='h-4 w-4 shrink-0 text-muted-foreground group-open:rotate-90'
                strokeWidth={1.75}
              />
              Xem toàn bộ các bước
            </summary>
            <ol className='list-decimal space-y-2 px-4 pb-5 pl-9 text-sm leading-[22px] text-muted-foreground sm:px-6 sm:pl-11'>
              {staticSteps.map((item) => (
                <li key={item}>
                  <RichText text={item} />
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
    </>
  )
}

/**
 * The setup screens as one sync view, so each state renders in a test. Development
 * shows the exact state and next action. Production shows static steps and SQL, with
 * nothing that differs between states. Neither ever shows a value or a raw error.
 */
export function SetupGuide({
  production,
  state,
  step,
  showVercelNote,
  staticSteps,
  sql,
  ...rest
}: SetupGuideProps) {
  if (production || !state || !step) {
    return (
      <ProductionGuide
        showVercelNote={showVercelNote}
        staticSteps={staticSteps}
        sql={sql}
      />
    )
  }
  return (
    <DevelopmentGuide
      state={state}
      step={step}
      showVercelNote={showVercelNote}
      staticSteps={staticSteps}
      sql={sql}
      {...rest}
    />
  )
}
