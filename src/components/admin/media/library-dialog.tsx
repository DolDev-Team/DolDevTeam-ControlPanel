'use client'

import { Search, Trash2, Upload } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, ReactNode } from 'react'
import {
  adminFetch,
  Button,
  ConfirmDialog,
  Dialog,
  errorMessage,
  IconButton,
  Input,
  Skeleton,
  toast,
} from '~/components/admin/ui'
import { fold } from '~/lib/fold'
import { IMAGE_TYPES, formatBytes } from '~/lib/media'
import type { MediaItem } from '~/lib/media'
import { useMedia } from './media-context'
import { StoredImage } from './stored-image'
import { uploadImage } from './upload'

const GRID = 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4'

function mediaPath(projectSlug: string): string {
  return `/projects/${encodeURIComponent(projectSlug)}/media`
}

/** Uploads one file at a time, with a bar while it is on its way */
export function useUpload(onDone: (item: MediaItem) => void) {
  const { projectSlug } = useMedia()
  const [progress, setProgress] = useState<number | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setProgress(0)
    try {
      const { item, created, optimized } = await uploadImage(
        mediaPath(projectSlug),
        file,
        setProgress
      )
      toast({
        title: created ? 'Đã tải ảnh lên' : 'Ảnh này đã có trong thư viện',
        description: optimized
          ? `Đã thu nhỏ từ ${formatBytes(optimized.from)} còn ${formatBytes(
              optimized.to
            )}`
          : undefined,
        tone: 'success',
      })
      onDone(item)
    } catch (error) {
      toast({
        title: 'Chưa tải được ảnh',
        description: errorMessage(error),
        tone: 'danger',
      })
    } finally {
      setProgress(null)
    }
  }

  const percent = Math.round((progress ?? 0) * 100)
  return {
    isBusy: progress !== null,
    open: () => inputRef.current?.click(),
    /** The hidden input and the bar; render it where the bar belongs */
    element: (
      <>
        <input
          ref={inputRef}
          type='file'
          accept={IMAGE_TYPES.join(',')}
          hidden
          onChange={(event) => void onFile(event)}
        />
        {progress !== null && (
          <div
            role='progressbar'
            aria-label='Đang tải ảnh lên'
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className='h-1 w-full overflow-hidden rounded-full bg-accent'
          >
            <div
              className='h-full origin-left bg-brand'
              style={{ transform: `scaleX(${progress})` }}
            />
          </div>
        )}
      </>
    ),
  }
}

function LibraryItem({
  item,
  onPick,
  onDelete,
}: {
  item: MediaItem
  onPick: () => void
  onDelete?: () => void
}) {
  return (
    <li className='group relative min-w-0'>
      <button
        type='button'
        onClick={onPick}
        className='block w-full rounded-[10px] text-left outline-offset-2'
      >
        <StoredImage
          url={item.url}
          className='aspect-[4/3] w-full rounded-[10px] group-hover:border-[color:var(--input-strong)]'
        />
        <span className='mt-1.5 block truncate text-[13px] leading-[18px]'>
          {item.name}
        </span>
        <span className='block text-[12px] tabular-nums leading-4 text-muted-foreground'>
          {item.width > 0 && `${item.width} × ${item.height} · `}
          {formatBytes(item.size)}
        </span>
      </button>
      {onDelete && (
        <span className='absolute right-1.5 top-1.5 rounded-[8px] bg-surface'>
          <IconButton
            size='sm'
            label={`Xoá ảnh ${item.name}`}
            onClick={onDelete}
          >
            <Trash2 aria-hidden strokeWidth={1.75} />
          </IconButton>
        </span>
      )}
    </li>
  )
}

/** Every image of the project, to choose from, add to and tidy up */
export function LibraryDialog({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (item: MediaItem) => void
}) {
  const { projectSlug, canUpload } = useMedia()
  const [items, setItems] = useState<MediaItem[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState<MediaItem | null>(null)
  const [askDelete, setAskDelete] = useState(false)
  const upload = useUpload(onPick)
  const path = mediaPath(projectSlug)

  const load = useCallback(() => {
    adminFetch<{ items: MediaItem[] }>(path).then(
      (answer) => {
        setItems(answer.items)
        setFailure(null)
      },
      (error: unknown) => setFailure(errorMessage(error))
    )
  }, [path])

  useEffect(() => {
    if (open) load()
  }, [open, load])

  const wanted = fold(query.trim())
  const visible = (items ?? []).filter(({ name }) =>
    fold(name).includes(wanted)
  )

  let body: ReactNode
  if (failure && !items) {
    body = (
      <div className='flex flex-col items-start gap-3 py-6'>
        <p role='alert' className='adm-error'>
          {failure}
        </p>
        <Button size='sm' onClick={load}>
          Thử lại
        </Button>
      </div>
    )
  } else if (!items) {
    body = (
      <div aria-busy='true' aria-label='Đang tải thư viện' className={GRID}>
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className='aspect-[4/3] rounded-[10px]' />
        ))}
      </div>
    )
  } else if (visible.length === 0) {
    body = (
      <p className='adm-help py-10 text-center'>
        {items.length === 0
          ? 'Thư viện chưa có ảnh. Ảnh tải lên dùng lại được ở mọi trang của project này.'
          : `Không có ảnh nào khớp với “${query.trim()}”.`}
      </p>
    )
  } else {
    body = (
      <ul className={GRID}>
        {visible.map((item) => (
          <LibraryItem
            key={item.file}
            item={item}
            onPick={() => onPick(item)}
            onDelete={
              canUpload
                ? () => {
                    setDeleting(item)
                    setAskDelete(true)
                  }
                : undefined
            }
          />
        ))}
      </ul>
    )
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={onOpenChange}
        size='lg'
        title='Chọn ảnh từ thư viện'
      >
        <div className='space-y-4'>
          <div className='flex flex-col gap-2 sm:flex-row'>
            <div className='relative min-w-0 flex-1'>
              <Search
                aria-hidden
                strokeWidth={1.75}
                className='pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground'
              />
              <Input
                type='search'
                aria-label='Tìm ảnh theo tên'
                placeholder='Tìm theo tên'
                value={query}
                className='!pl-9'
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            {canUpload && (
              <Button loading={upload.isBusy} onClick={upload.open}>
                <Upload aria-hidden strokeWidth={1.75} />
                Tải ảnh lên
              </Button>
            )}
          </div>
          {upload.element}
          {body}
        </div>
      </Dialog>
      <ConfirmDialog
        open={askDelete}
        onOpenChange={setAskDelete}
        title={`Xoá ảnh ${deleting?.name ?? ''}?`}
        description='Không thể hoàn tác. Bản cũ trong lịch sử có dùng ảnh này sẽ thiếu ảnh nếu được khôi phục.'
        confirmLabel='Xoá ảnh'
        tone='danger'
        onConfirm={async () => {
          if (!deleting) return
          await adminFetch(`${path}/${encodeURIComponent(deleting.file)}`, {
            method: 'DELETE',
          })
          setItems(
            (current) =>
              current?.filter(({ file }) => file !== deleting.file) ?? null
          )
          toast({ title: 'Đã xoá ảnh', tone: 'success' })
        }}
      />
    </>
  )
}
