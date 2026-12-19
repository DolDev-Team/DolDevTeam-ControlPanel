'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { FormProvider } from 'react-hook-form'
import { z } from 'zod'
import { CopyBlock } from '~/components/admin/setup/copy-block'
import { randomValue } from '~/components/admin/setup/secrets'
import {
  adminFetch,
  Badge,
  Button,
  ConfirmDialog,
  errorMessage,
  FormSection,
  PageHeader,
  RelativeTime,
  TextField,
  toast,
  useAdminForm,
} from '~/components/admin/ui'
import { httpUrl } from '~/lib/schema'
import type { Connector } from '~/server/repositories/connectors'

/** About 190 bits, in letters that need no quoting in an .env file */
const SECRET_LENGTH = 36

function newSecret(): string {
  return randomValue(SECRET_LENGTH, (bytes) => {
    crypto.getRandomValues(bytes)
  })
}

const schema = z.object({ url: httpUrl }).strict()

interface ConnectSiteProps {
  projectSlug: string
  environment: { id: string; key: string; name: string }
  sites: Connector[]
  /** Where this environment's content can be read. null when it has no public key */
  contentUrl: string | null
  canManage: boolean
  canStoreSecrets: boolean
}

/** The two lines a website needs. The secret can be shown only right after it is made */
function EnvLines({
  contentUrl,
  secret,
}: {
  contentUrl: string
  secret: string | null
}) {
  return (
    <CopyBlock
      label='Biến môi trường của website'
      text={[
        `CONTENT_URL=${contentUrl}`,
        ...(secret ? [`CONTENT_SECRET=${secret}`] : []),
      ].join('\n')}
    >
      <p className='adm-help'>
        {secret
          ? 'Dán cả hai dòng vào biến môi trường của website (trên Vercel: Settings > Environment Variables), rồi triển khai lại website. CONTENT_SECRET chỉ hiện một lần này.'
          : 'CONTENT_SECRET đã được lưu và không xem lại được. Nếu làm mất, hãy tạo khoá mới.'}
      </p>
    </CopyBlock>
  )
}

/** First the address, then the lines to paste on the other side */
function NewSite({
  path,
  environmentId,
  onMade,
}: {
  path: string
  environmentId: string
  onMade: (id: string, secret: string) => void
}) {
  const router = useRouter()
  const f = useAdminForm<{ url: string }, { url: string }>({
    schema,
    initial: { url: '' },
    updatedAt: null,
    savedToast: 'Đã thêm kết nối website',
    save: async ({ url }) => {
      const secret = newSecret()
      const connector = await adminFetch<Connector>(path, {
        body: {
          type: 'website',
          name: new URL(url).hostname,
          environmentId,
          config: { url },
          secret,
          expiresAt: null,
        },
      })
      onMade(connector.id, secret)
      router.refresh()
      return { updatedAt: connector.updatedAt }
    },
  })
  return (
    <FormProvider {...f.form}>
      <form onSubmit={f.submit} noValidate className='grid max-w-[560px] gap-4'>
        <TextField
          name='url'
          type='url'
          label='Địa chỉ website'
          help='Địa chỉ khách đang dùng, không phải địa chỉ sẽ chuyển hướng.'
          placeholder='https://example.com'
          autoComplete='off'
          required
        />
        {f.errorSummary && !f.form.formState.errors.url && (
          <p role='alert' className='adm-error'>
            {f.errorSummary}
          </p>
        )}
        <Button
          type='submit'
          variant='primary'
          loading={f.saving}
          className='justify-self-start'
        >
          Kết nối
        </Button>
      </form>
    </FormProvider>
  )
}

function SiteRow({
  site,
  path,
  canManage,
  canStoreSecrets,
  onSecret,
}: {
  site: Connector
  path: string
  canManage: boolean
  canStoreSecrets: boolean
  onSecret: (secret: string) => void
}) {
  const router = useRouter()
  const [testing, setTesting] = useState(false)
  const [answer, setAnswer] = useState<{
    ok: boolean
    message: string
  } | null>(null)
  const [askReplace, setAskReplace] = useState(false)

  const test = async () => {
    setTesting(true)
    setAnswer(null)
    try {
      setAnswer(
        await adminFetch<{ ok: boolean; message: string }>(
          `${path}/${site.id}/test`,
          { method: 'POST' }
        )
      )
      router.refresh()
    } catch (error) {
      toast({
        title: 'Chưa kiểm tra được',
        description: errorMessage(error),
        tone: 'danger',
      })
    } finally {
      setTesting(false)
    }
  }

  const replaceSecret = async () => {
    const secret = newSecret()
    await adminFetch(`${path}/${site.id}`, {
      method: 'PATCH',
      body: {
        type: site.type,
        name: site.name,
        environmentId: site.environmentId,
        config: site.config,
        expiresAt: site.expiresAt,
        expectedUpdatedAt: site.updatedAt,
        secret,
      },
    })
    onSecret(secret)
    toast({ title: 'Đã tạo khoá mới', tone: 'success' })
    router.refresh()
  }

  return (
    <div className='grid gap-2'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <div className='min-w-0'>
          <div className='flex flex-wrap items-center gap-2'>
            <h3 className='text-[14px] font-medium leading-5'>{site.name}</h3>
            {site.checkOk === true && (
              <Badge tone='success'>Đang đọc nội dung từ đây</Badge>
            )}
            {site.checkOk === false && (
              <Badge tone='danger'>Chưa hoạt động</Badge>
            )}
            {site.checkOk === null && <Badge>Chưa kiểm tra</Badge>}
          </div>
          <p className='adm-help [overflow-wrap:anywhere]'>
            {site.config.url}
            {site.checkedAt && (
              <>
                {' '}
                · Kiểm tra <RelativeTime value={site.checkedAt} />
              </>
            )}
          </p>
        </div>
        {canManage && (
          <div className='flex flex-wrap gap-2'>
            <Button
              size='sm'
              variant='ghost'
              disabled={!canStoreSecrets}
              onClick={() => setAskReplace(true)}
            >
              Tạo khoá mới
            </Button>
            <Button
              size='sm'
              loading={testing}
              disabled={site.secretHint === null}
              onClick={() => void test()}
            >
              Kiểm tra
            </Button>
          </div>
        )}
      </div>
      <p
        role='status'
        className={answer && !answer.ok ? 'adm-error' : 'adm-help'}
      >
        {answer?.message}
      </p>
      <ConfirmDialog
        open={askReplace}
        onOpenChange={setAskReplace}
        title='Tạo khoá mới?'
        description='Khoá cũ ngừng dùng ngay. Website vẫn hiện nội dung, nhưng không được báo khi có bản mới cho đến khi bạn dán khoá mới vào biến CONTENT_SECRET của nó.'
        confirmLabel='Tạo khoá mới'
        onConfirm={replaceSecret}
      />
    </div>
  )
}

/** Ties a website to one environment: what it reads, and the secret both sides know */
export function ConnectSite({
  projectSlug,
  environment,
  sites,
  contentUrl,
  canManage,
  canStoreSecrets,
}: ConnectSiteProps) {
  const path = `/projects/${encodeURIComponent(projectSlug)}/connectors`
  /** Secrets made in this visit. Nothing else can ever show them again */
  const [secrets, setSecrets] = useState<Record<string, string>>({})
  const keep = (id: string, secret: string) =>
    setSecrets((current) => ({ ...current, [id]: secret }))

  return (
    <>
      <PageHeader
        title='Kết nối website'
        description={`Website nào được nối ở đây sẽ hiện nội dung của môi trường ${environment.name}. Nó đọc bản đã xuất bản từ Supabase Storage, nên vẫn chạy khi trang quản trị này tắt.`}
      />
      {contentUrl === null && (
        <p role='alert' className='adm-error mb-4'>
          Môi trường này không còn khoá công khai nào, nên chưa có địa chỉ để
          đọc nội dung. Hãy tạo một khoá công khai trong Cài đặt project.
        </p>
      )}
      {!canStoreSecrets && (
        <p role='alert' className='adm-error mb-4'>
          Chưa lưu được khoá nào: máy chủ chưa có biến APP_ENCRYPTION_KEY hợp
          lệ.
        </p>
      )}
      {sites.map((site) => (
        <FormSection
          key={site.id}
          title='Website đã kết nối'
          description='Sửa địa chỉ hoặc xoá kết nối ở Cài đặt project, tab Kết nối.'
        >
          <SiteRow
            site={site}
            path={path}
            canManage={canManage}
            canStoreSecrets={canStoreSecrets}
            onSecret={(secret) => keep(site.id, secret)}
          />
          {contentUrl && (
            <EnvLines
              contentUrl={contentUrl}
              secret={secrets[site.id] ?? null}
            />
          )}
        </FormSection>
      ))}
      {sites.length === 0 && contentUrl && (
        <FormSection
          title='Website của bạn ở đâu?'
          description='Sau bước này bạn nhận được hai dòng biến môi trường để dán vào website.'
        >
          {canManage && canStoreSecrets ? (
            <NewSite path={path} environmentId={environment.id} onMade={keep} />
          ) : (
            <p className='adm-help'>
              Cần quyền Sửa kết nối để nối một website vào đây.
            </p>
          )}
        </FormSection>
      )}
    </>
  )
}
