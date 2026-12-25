'use client'

import { useCallback, useEffect, useState } from 'react'
import { useController, useWatch } from 'react-hook-form'
import { SYSTEM_HREF } from '~/components/admin/shell/nav'
import {
  adminFetch,
  Badge,
  Button,
  Checkbox,
  Dialog,
  errorMessage,
  Field,
  FormDialog,
  Select,
  TextField,
  useFieldError,
} from '~/components/admin/ui'
import { emptySupabase, provisionSchema } from '~/lib/project-schema'
import type {
  ProvisionForm,
  ProvisionRequest,
  SupabaseSource,
} from '~/lib/project-schema'
import type { ProvisionReport, SupabaseAccount } from '~/server/provision'
import { ChoiceCards } from './new-project-choices'
import type { Choice } from './new-project-choices'

/** An environment as the picker needs it; in the wizard it does not exist yet */
export interface EnvironmentChoice {
  key: string
  name: string
}

const SOURCES: Choice<SupabaseSource>[] = [
  {
    value: 'account',
    label: 'Chọn từ tài khoản Supabase',
    help: 'Trang quản trị tự lấy khoá, không phải sao chép gì.',
  },
  {
    value: 'paste',
    label: 'Dán Project URL và Secret key',
    help: 'Dùng được với mọi tài khoản Supabase.',
  },
  {
    value: 'later',
    label: 'Để sau',
    help: 'Nối bất cứ lúc nào ở Cài đặt project > Kết nối.',
  },
]

type AccountState =
  | { state: 'loading' }
  | { state: 'failed'; message: string }
  | SupabaseAccount

/** The projects of the account, asked for only once somebody wants to pick one */
function useSupabaseAccount(): { account: AccountState; retry: () => void } {
  const [account, setAccount] = useState<AccountState>({ state: 'loading' })
  const [round, setRound] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    adminFetch<SupabaseAccount>('/supabase/projects', {
      signal: controller.signal,
    }).then(setAccount, (error: unknown) => {
      if (controller.signal.aborted) return
      setAccount({ state: 'failed', message: errorMessage(error) })
    })
    return () => controller.abort()
  }, [round])
  const retry = useCallback(() => {
    setAccount({ state: 'loading' })
    setRound((value) => value + 1)
  }, [])
  return { account, retry }
}

/** The projects to pick from, or why there are none */
function AccountPicker() {
  const { account, retry } = useSupabaseAccount()
  const { field } = useController({ name: 'supabase.ref' })
  const error = useFieldError('supabase.ref')
  if (account.state === 'loading') {
    return (
      <p role='status' className='adm-help'>
        Đang lấy danh sách project từ Supabase…
      </p>
    )
  }
  if (account.state === 'failed') {
    return (
      <div role='alert' className='grid justify-items-start gap-3'>
        <p className='adm-error'>{account.message}</p>
        <Button size='sm' onClick={retry}>
          Thử lại
        </Button>
      </div>
    )
  }
  // The panel's own database is refused by the server: it is not an app's
  const choices = account.projects.filter(({ isPanel }) => !isPanel)
  if (account.state !== 'ready' || choices.length === 0) {
    return (
      <p role='status' className='adm-help' data-field='supabase.ref'>
        {account.state === 'no_token' ? (
          <>
            Chưa có access token Supabase. Chủ sở hữu thêm ở{' '}
            <a href={SYSTEM_HREF} target='_blank' className='underline'>
              trang Hệ thống
            </a>
            , hoặc bạn dán Project URL và Secret key.
          </>
        ) : account.state === 'not_allowed' ? (
          'Chỉ người quản lý kết nối của mọi project chọn được từ tài khoản. Hãy dán Project URL và Secret key.'
        ) : (
          'Tài khoản này chưa có project Supabase nào cho app.'
        )}
      </p>
    )
  }
  return (
    <Field label='Project Supabase' error={error} required>
      <div data-field='supabase.ref'>
        <Select
          value={typeof field.value === 'string' ? field.value : undefined}
          onValueChange={field.onChange}
          options={choices.map((project) => ({
            value: project.ref,
            label: [
              project.name,
              project.region,
              ...(project.isActive ? [] : ['đang tạm dừng']),
            ]
              .filter(Boolean)
              .join(' · '),
          }))}
        />
      </div>
    </Field>
  )
}

/** Which environment the connection serves. Always one, said out loud */
function EnvironmentPicker({
  environments,
}: {
  environments: EnvironmentChoice[]
}) {
  const { field } = useController({ name: 'supabase.environment' })
  const error = useFieldError('supabase.environment')
  const known = environments.filter(({ key }) => key !== '')
  return (
    <Field
      label='Dùng cho môi trường'
      help='Chỉ môi trường này dùng kết nối. Muốn nối môi trường khác thì làm lại một lần nữa.'
      error={error}
      required
    >
      <div data-field='supabase.environment'>
        <Select
          value={
            known.some(({ key }) => key === field.value) ? field.value : ''
          }
          onValueChange={field.onChange}
          options={known.map(({ key, name }) => ({
            value: key,
            label: name || key,
          }))}
        />
      </div>
    </Field>
  )
}

function ReadTablesBox({ isAppDataOn }: { isAppDataOn: boolean }) {
  const { field } = useController({ name: 'supabase.readTables' })
  return (
    <Checkbox
      checked={isAppDataOn && field.value === true}
      onCheckedChange={field.onChange}
      disabled={!isAppDataOn}
      label='Đọc danh sách bảng và mở quản trị ngay'
      help={
        isAppDataOn
          ? 'Mọi bảng mở ở chế độ chỉ xem cho người xem được Dữ liệu app. Cột giống mật khẩu hoặc token không được mở.'
          : 'Cần bật module Dữ liệu app ở bước trước.'
      }
    />
  )
}

/**
 * The boxes that connect a Supabase project, under `supabase` in the surrounding form:
 * the same ones in the wizard and in the settings.
 */
export function SupabaseFields({
  environments,
  canSkip = false,
  isAppDataOn = true,
}: {
  environments: EnvironmentChoice[]
  /** Offers "Để sau" */
  canSkip?: boolean
  isAppDataOn?: boolean
}) {
  const { field } = useController({ name: 'supabase.source' })
  const source = field.value as SupabaseSource
  return (
    <div className='grid gap-5'>
      <ChoiceCards
        name='supabase.source'
        label='Cách nối Supabase'
        choices={SOURCES.filter(({ value }) => canSkip || value !== 'later')}
        value={source}
        onChange={field.onChange}
      />
      {source === 'account' && <AccountPicker />}
      {source === 'paste' && (
        <>
          <TextField
            name='supabase.url'
            label='Project URL'
            help='Trong Supabase: Settings > Data API.'
            type='url'
            placeholder='https://abcd1234.supabase.co'
            autoComplete='off'
            emptyAs='null'
            required
          />
          <TextField
            name='supabase.secret'
            label='Secret key'
            help='Trong Supabase: Settings > API Keys > Secret key. Được mã hoá trước khi lưu, không ai xem lại được.'
            type='password'
            autoComplete='new-password'
            emptyAs='null'
            required
          />
        </>
      )}
      {source !== 'later' && (
        <>
          <EnvironmentPicker environments={environments} />
          <ReadTablesBox isAppDataOn={isAppDataOn} />
        </>
      )}
    </div>
  )
}

/** What each step came to, in the order they ran */
export function ProvisionSteps({ report }: { report: ProvisionReport }) {
  return (
    <ol className='grid gap-3'>
      {report.steps.map(({ id, label, ok, message }) => (
        <li key={id} className='rounded-[10px] border border-border p-4'>
          <div className='flex flex-wrap items-center gap-2'>
            <span className='text-[14px] font-medium leading-5'>{label}</span>
            <Badge tone={ok ? 'success' : 'danger'}>
              {ok ? 'Xong' : 'Chưa được'}
            </Badge>
          </div>
          <p className='adm-help mt-1 [overflow-wrap:anywhere]'>{message}</p>
        </li>
      ))}
    </ol>
  )
}

/** Connects one environment of an existing project, then says how each step went */
export function ConnectSupabaseDialog({
  open,
  onClose,
  slug,
  environments,
  actorEmail,
}: {
  open: boolean
  onClose: () => void
  slug: string
  environments: EnvironmentChoice[]
  actorEmail: string
}) {
  const [report, setReport] = useState<ProvisionReport | null>(null)
  if (report) {
    return (
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose()
        }}
        size='lg'
        title={report.ok ? 'Đã nối Supabase' : 'Chưa nối xong Supabase'}
        description={
          report.ok
            ? undefined
            : 'Những bước đã xong vẫn được giữ. Sửa theo gợi ý rồi nối lại.'
        }
        footer={
          <Button variant='primary' onClick={onClose}>
            Xong
          </Button>
        }
      >
        <ProvisionSteps report={report} />
      </Dialog>
    )
  }
  return (
    <FormDialog<ProvisionForm, ProvisionRequest, ProvisionReport>
      open={open}
      onClose={onClose}
      size='lg'
      title='Nối Supabase tự động'
      description='Lưu khoá, kiểm tra kết nối và mở các bảng của app trong một lần.'
      confirmLabel='Nối Supabase'
      confirmAs={actorEmail}
      schema={provisionSchema}
      initial={{
        currentPassword: '',
        supabase: emptySupabase('paste', environments),
      }}
      savedToast={null}
      run={(value) =>
        adminFetch<ProvisionReport>(
          `/projects/${slug}/env/${encodeURIComponent(
            value.supabase.environment
          )}/provision`,
          { method: 'POST', body: value }
        )
      }
      onDone={setReport}
    >
      <SupabaseFields environments={environments} />
    </FormDialog>
  )
}

/** The environments typed in the wizard so far */
export function useTypedEnvironments(): EnvironmentChoice[] {
  const rows: unknown = useWatch({ name: 'environments' })
  return Array.isArray(rows) ? (rows as EnvironmentChoice[]) : []
}
