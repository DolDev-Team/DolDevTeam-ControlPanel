import Link from 'next/link'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { IntegrationSamples } from '~/components/admin/integration/integration-samples'
import { samplesFor } from '~/components/admin/integration/samples'
import type { SampleId } from '~/components/admin/integration/samples'
import { CopyBlock } from '~/components/admin/setup/copy-block'
import { moduleHref, settingsHref } from '~/components/admin/shell/nav'
import { Badge } from '~/components/admin/ui/badge'
import type { BadgeProps } from '~/components/admin/ui/badge'
import { FormSection } from '~/components/admin/ui/field'
import { PageHeader } from '~/components/admin/ui/page-header'
import { RelativeTime } from '~/components/admin/ui/relative-time'
import type { DeliveryState } from '~/lib/delivery'
import type { Platform } from '~/lib/platforms'
import { checkDelivery } from '~/server/delivery'
import { readableModules } from '~/server/panel-data'
import { listLiveDocuments } from '~/server/repositories/documents'
import type { LiveDocument } from '~/server/repositories/documents'
import type { ModulePageProps } from '../pages'
import { findDocument } from '../registry'
import type { ModuleManifest } from '../types'

const SDK_PATH = '/sdk/dol-config.ts'

/** What to publish first: the modules every app has a use for come before the rest */
const FIRST_MODULES = [
  'app-control',
  'remote-config',
  'feature-flags',
  'announcements',
  'website',
]

const STATES: Record<
  DeliveryState,
  { tone: BadgeProps['tone']; label: string; help: string }
> = {
  current: {
    tone: 'success',
    label: 'Đã cập nhật',
    help: 'Tệp đang có đúng những gì đã xuất bản. App thấy thay đổi trong khoảng một phút.',
  },
  behind: {
    tone: 'warning',
    label: 'Chưa cập nhật',
    help: 'Tệp còn nội dung cũ hơn bản đã xuất bản. Mở module vừa xuất bản và bấm Gửi lại.',
  },
  missing: {
    tone: 'warning',
    label: 'Chưa có tệp',
    help: 'Địa chỉ này chưa có gì để đọc. Tệp được tạo ở lần xuất bản đầu tiên.',
  },
  no_key: {
    tone: 'danger',
    label: 'Không có khoá',
    help: 'Môi trường này không còn khoá công khai nào, nên app không có địa chỉ để đọc.',
  },
  unknown: {
    tone: 'neutral',
    label: 'Chưa kiểm tra được',
    help: 'Kho tệp không trả lời, nên chưa biết tệp đã mới nhất hay chưa. Địa chỉ vẫn đúng.',
  },
}

/** The sample that fits what this project ships on */
function firstSample(platforms: Platform[]): SampleId {
  if (platforms.includes('ios') || platforms.includes('android')) return 'expo'
  if (platforms.includes('macos') || platforms.includes('windows')) {
    return 'electron'
  }
  return 'web'
}

/** The address this panel is open at, for a command run on someone's own machine */
async function panelOrigin(): Promise<string> {
  const list = await headers()
  const host = list.get('host') ?? 'localhost:3000'
  const isLocal = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::|$)/.test(host)
  const protocol =
    list.get('x-forwarded-proto')?.split(',')[0].trim() ??
    (isLocal ? 'http' : 'https')
  return `${protocol}://${host}`
}

/** The first module worth publishing here, among those this person may open */
function moduleToPublish({
  admin,
  project,
}: ModulePageProps): ModuleManifest | undefined {
  const modules = readableModules(admin, project)
  return FIRST_MODULES.flatMap((id) => {
    const found = modules.find((candidate) => candidate.id === id)
    return found ? [found] : []
  })[0]
}

/** Shown while the file would be empty: what to do, and where */
function NothingPublished({ page }: { page: ModulePageProps }) {
  const { project, environment } = page
  const first = moduleToPublish(page)
  return (
    <p role='status' className='adm-card mb-6 px-5 py-3 text-[14px] leading-5'>
      {environment.name} chưa xuất bản gì, nên app đọc địa chỉ dưới đây chưa
      thấy gì và chạy bình thường.{' '}
      {first ? (
        <>
          Hãy bắt đầu từ{' '}
          <Link
            href={moduleHref(project.slug, first.id, environment.key)}
            className='adm-link'
          >
            {first.name}
          </Link>
          .
        </>
      ) : (
        <>
          Hãy bật một module như Điều khiển app trong{' '}
          <Link
            href={settingsHref(project.slug, 'modules')}
            className='adm-link'
          >
            Cài đặt project
          </Link>
          .
        </>
      )}
    </p>
  )
}

/** What the file holds, by the names people know from the sidebar */
function PublishedList({
  documents,
  modules,
}: {
  documents: LiveDocument[]
  modules: ModuleManifest[]
}) {
  const nameOf = (id: string) =>
    modules.find((candidate) => candidate.id === id)?.name ?? id
  return (
    <ul className='grid gap-1 text-[14px] leading-5'>
      {documents.map(({ module, key, number, publishedAt }) => (
        <li key={`${module}/${key}`} className='flex flex-wrap gap-x-2'>
          <span>
            {nameOf(module)}: {findDocument(module, key)?.label ?? key}
          </span>
          <span className='text-muted-foreground'>
            bản {number}
            {publishedAt && (
              <>
                , <RelativeTime value={publishedAt} />
              </>
            )}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Where an app reads this environment, and the code that reads it */
export async function IntegrationModulePage(page: ModulePageProps) {
  const { admin, db, project, platforms, environment, module, segments } = page
  if (segments.length > 0) notFound()
  const [{ state, addresses }, documents, origin] = await Promise.all([
    checkDelivery(db, project, environment),
    listLiveDocuments(db, findDocument, environment.id),
    panelOrigin(),
  ])
  const status = STATES[state]
  const [address] = addresses
  return (
    <>
      <PageHeader title={module.name} description={module.description} />
      {documents.length === 0 && state !== 'no_key' && (
        <NothingPublished page={page} />
      )}
      <div>
        <FormSection
          title={`Địa chỉ của ${environment.name}`}
          description='Mỗi khoá công khai có một địa chỉ. Đưa được vào app: ai đọc cũng chỉ thấy những gì đã xuất bản.'
          aside={<Badge tone={status.tone}>{status.label}</Badge>}
        >
          <p className='adm-help'>{status.help}</p>
          {addresses.map((text, index) => (
            <CopyBlock
              key={text}
              label={
                addresses.length > 1
                  ? `Địa chỉ ${index + 1}`
                  : 'Địa chỉ của tệp'
              }
              text={text}
            />
          ))}
          {state === 'no_key' && (
            <p className='adm-help'>
              Tạo một khoá trong{' '}
              <Link
                href={settingsHref(project.slug, 'keys')}
                className='adm-link'
              >
                Cài đặt project
              </Link>
              .
            </p>
          )}
          {documents.length > 0 && (
            <PublishedList
              documents={documents}
              modules={readableModules(admin, project)}
            />
          )}
        </FormSection>
        <FormSection
          title='Mã đọc cấu hình'
          description='Một tệp TypeScript, không cần gói nào, dùng cho React Native, Electron, Node và web. Có bản mới thì tải đè lên, đừng sửa trong tệp.'
          aside={
            <a href={SDK_PATH} download className='adm-link text-[13px]'>
              Tải dol-config.ts
            </a>
          }
        >
          <CopyBlock
            label='Tải bằng dòng lệnh, chạy ở thư mục của app'
            text={`curl -fsSL -o src/lib/dol-config.ts ${origin}${SDK_PATH}`}
          />
        </FormSection>
        {address && (
          <FormSection
            title='Mã mẫu'
            description={`Đã điền sẵn địa chỉ của ${environment.name}. Bản phát hành cho mọi người cần địa chỉ của Production.`}
          >
            <IntegrationSamples
              samples={samplesFor(address)}
              initial={firstSample(platforms.map(({ platform }) => platform))}
            />
          </FormSection>
        )}
      </div>
    </>
  )
}
