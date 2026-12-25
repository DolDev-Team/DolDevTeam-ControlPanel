'use client'

import { Copy, MoreHorizontal, Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useState } from 'react'
import {
  adminFetch,
  Button,
  DataTable,
  EmptyState,
  focusMainAfterDialog,
  FormDialog,
  IconButton,
  Menu,
  PageHeader,
  RelativeTime,
  toast,
  useDialogState,
} from '~/components/admin/ui'
import type { DataTableColumn } from '~/components/admin/ui'
import { stepUpSchema } from '~/lib/auth-schema'
import {
  fileDetailsSchema,
  fileLayer,
  formatFileSize,
  platformName,
} from '~/lib/files'
import type { ProjectFile } from '~/lib/files'
import type { Layer, Platform } from '~/lib/platforms'
import { FileDetailsFields, platformChoices } from './file-details-fields'
import { UploadForm } from './upload-form'

interface Action {
  kind: 'edit' | 'delete'
  file: ProjectFile
}

export interface FilesAdminProps {
  title: string
  description: string
  /** `/projects/<slug>/files`, for adminFetch */
  path: string
  files: ProjectFile[]
  /** A page number past the last file */
  isPastEnd: boolean
  /** What the project ships on */
  platforms: Platform[]
  /** What this person may change. Empty for someone who only looks */
  layers: Layer[]
  actorEmail: string
}

/** Copies where anyone can download a file */
async function copyAddress({ name, url }: ProjectFile): Promise<void> {
  try {
    await navigator.clipboard.writeText(url)
    toast({ title: `Đã sao chép địa chỉ của ${name}`, tone: 'success' })
  } catch {
    toast({
      title: 'Chưa sao chép được',
      description:
        'Trình duyệt không cho phép. Hãy bấm chuột phải vào địa chỉ của tệp rồi sao chép liên kết.',
      tone: 'danger',
    })
  }
}

const NONE = <span className='text-muted-foreground'>Chưa ghi</span>

/** The columns that say what a file is, the same for everyone */
const FACTS: DataTableColumn<ProjectFile>[] = [
  {
    key: 'name',
    header: 'Tệp',
    primary: true,
    cell: ({ name, url, note }) => (
      <span className='block min-w-0'>
        <span className='block truncate text-[14px] leading-5' title={name}>
          {name}
        </span>
        <a
          href={url}
          target='_blank'
          rel='noopener noreferrer'
          className='adm-link block truncate text-[13px] font-normal leading-5'
        >
          {url}
        </a>
        {note && (
          <span className='block text-[13px] font-normal leading-5 text-muted-foreground [overflow-wrap:anywhere]'>
            {note}
          </span>
        )}
      </span>
    ),
  },
  {
    key: 'size',
    header: 'Kích thước',
    width: 92,
    cell: ({ size }) => (
      <span className='tabular-nums'>{formatFileSize(size)}</span>
    ),
  },
  {
    key: 'platform',
    header: 'Nền tảng',
    width: 104,
    cell: ({ platform }) => platformName(platform),
  },
  {
    key: 'version',
    header: 'Phiên bản',
    width: 92,
    cell: ({ version }) => version ?? NONE,
  },
  {
    key: 'created',
    header: 'Tải lên',
    width: 116,
    cell: ({ createdAt, createdBy }) => (
      <span className='block min-w-0'>
        <RelativeTime value={createdAt} />
        {createdBy && (
          <span className='block truncate text-[13px] leading-5 text-muted-foreground'>
            {createdBy}
          </span>
        )}
      </span>
    ),
  },
]

/** The file store of a project: what is in it, adding to it and tidying up */
export function FilesAdmin({
  title,
  description,
  path,
  files,
  isPastEnd,
  platforms,
  layers,
  actorEmail,
}: FilesAdminProps) {
  const router = useRouter()
  const action = useDialogState<Action>()
  const [isAdding, setIsAdding] = useState(false)
  const choices = platformChoices(platforms, layers)
  const mayChange = (file: ProjectFile) => layers.includes(fileLayer(file))

  const onDone = useCallback(
    (name: string) => {
      setIsAdding(false)
      toast({ title: `Đã thêm ${name}`, tone: 'success' })
      router.refresh()
    },
    [router]
  )

  const columns: DataTableColumn<ProjectFile>[] = [
    ...FACTS,
    {
      key: 'actions',
      header: '',
      align: 'right',
      width: 96,
      cell: (file) => (
        <span className='inline-flex items-center gap-1'>
          <IconButton
            label={`Sao chép địa chỉ của ${file.name}`}
            onClick={() => void copyAddress(file)}
          >
            <Copy aria-hidden strokeWidth={1.75} />
          </IconButton>
          {mayChange(file) && (
            <Menu
              trigger={
                <IconButton label={`Thao tác với ${file.name}`}>
                  <MoreHorizontal aria-hidden strokeWidth={1.75} />
                </IconButton>
              }
              items={[
                {
                  label: 'Sửa thông tin',
                  onSelect: () => action.show({ kind: 'edit', file }),
                },
                'separator',
                {
                  label: 'Xoá tệp',
                  tone: 'danger',
                  onSelect: () => action.show({ kind: 'delete', file }),
                },
              ]}
            />
          )}
        </span>
      ),
    },
  ]

  const current = action.state?.value
  const dialog = {
    open: action.state?.open ?? false,
    onClose: action.hide,
  }

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={
          choices.length > 0 &&
          !isAdding && (
            <Button variant='primary' onClick={() => setIsAdding(true)}>
              <Plus aria-hidden strokeWidth={1.75} />
              Tải tệp lên
            </Button>
          )
        }
      />
      {isAdding && (
        <div className='mb-6'>
          <UploadForm
            path={path}
            choices={choices}
            onDone={onDone}
            onClose={() => setIsAdding(false)}
          />
        </div>
      )}
      {layers.length > 0 && !files.every(mayChange) && (
        <p className='adm-help mb-3'>
          Vai trò của bạn chỉ đổi được tệp của một số nền tảng, các tệp khác chỉ
          xem được.
        </p>
      )}
      <DataTable
        rows={files}
        getId={({ id }) => id}
        columns={columns}
        caption={title}
        empty={
          isPastEnd ? (
            <EmptyState
              title='Trang này không có tệp nào'
              description='Hãy về trang trước.'
            />
          ) : (
            <EmptyState
              title='Chưa có tệp nào'
              description='Bộ cài, tài liệu và dữ liệu cho app tải về sẽ nằm ở đây.'
            />
          )
        }
      />

      {current?.kind === 'edit' && (
        <FormDialog
          key={action.state?.session}
          {...dialog}
          title={`Sửa thông tin của ${current.file.name}`}
          description='Tệp và địa chỉ của nó giữ nguyên. Muốn thay tệp, hãy tải lên một tệp mới.'
          confirmLabel='Lưu thông tin'
          schema={fileDetailsSchema}
          initial={{
            platform: current.file.platform,
            version: current.file.version,
            note: current.file.note,
          }}
          savedToast='Đã lưu thông tin tệp'
          run={(value) =>
            adminFetch<ProjectFile>(`${path}/${current.file.id}`, {
              method: 'PATCH',
              body: value,
            })
          }
          onDone={action.hide}
        >
          <FileDetailsFields
            // A platform the project has dropped since is still this file's own
            choices={[...new Set([...choices, current.file.platform])]}
          />
        </FormDialog>
      )}
      {current?.kind === 'delete' && (
        <FormDialog
          key={action.state?.session}
          {...dialog}
          title={`Xoá ${current.file.name}?`}
          description='Không thể hoàn tác. Địa chỉ của tệp ngừng hoạt động, nên app hay trang nào còn dẫn tới nó sẽ không tải được nữa.'
          confirmLabel='Xoá tệp'
          tone='danger'
          confirmAs={actorEmail}
          schema={stepUpSchema}
          initial={{ currentPassword: '' }}
          savedToast='Đã xoá tệp'
          run={(value) =>
            adminFetch<{ id: string }>(`${path}/${current.file.id}`, {
              method: 'DELETE',
              body: value,
            })
          }
          onDone={() => {
            action.hide()
            focusMainAfterDialog()
          }}
        />
      )}
    </>
  )
}
