'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { z } from 'zod'
import {
  AdminApiError,
  adminFetch,
  Badge,
  Button,
  conflictMessage,
  Dialog,
  errorMessage,
  FormDialog,
  RelativeTime,
  TextareaField,
} from '~/components/admin/ui'
import { stepUpShape } from '~/lib/auth-schema'
import { publishSchema } from '~/lib/document-schema'
import type { DeliveryReport } from '~/lib/delivery'
import type { DocumentChange } from '~/modules/types'
import type { DocumentState } from '~/server/repositories/documents'
import { ChangeList } from './change-list'
import { reportDelivery } from './delivery-status'

/** A published version, as the history route answers */
export interface RevisionView {
  id: string
  number: number
  note: string | null
  restoredFrom: number | null
  actorName: string | null
  createdAt: string
  /** null for the oldest one listed: what came before it was not read */
  changes: DocumentChange[] | null
  toRestore: DocumentChange[]
}

interface ReleaseForm {
  note: string | null
  currentPassword?: string
}

type ReleaseSchema = z.ZodType<ReleaseForm, z.ZodTypeDef, ReleaseForm>

const { note } = publishSchema.shape
const OPEN_SCHEMA = z.object({ note }) as unknown as ReleaseSchema
const PROTECTED_SCHEMA = z.object({
  note,
  ...stepUpShape,
}) as unknown as ReleaseSchema

/** Who reads a document, which is all these dialogs word differently */
export type DocumentReader = 'app' | 'website' | 'panel'

const ON_PUBLISH: Record<DocumentReader, string> = {
  app: 'App nhận những thay đổi này ở lần kiểm tra cấu hình kế tiếp.',
  website: 'Website hiện những thay đổi này ngay sau đó.',
  panel: 'Trang quản trị dùng khai báo này ngay. App không nhận gì từ đây.',
}

interface ReleaseDialogProps {
  open: boolean
  onClose: () => void
  /** The document's API path */
  path: string
  state: DocumentState
  reader: DocumentReader
  environment: { name: string; isProtected: boolean }
  actorEmail: string
  onDone: () => void
}

/**
 * Sends a release. Somebody else's newer draft is never published from here: this
 * dialog showed what would change, and that is no longer what would happen.
 */
function useRelease(path: string, expectedUpdatedAt: string | null) {
  const router = useRouter()
  return async (body: object): Promise<DocumentState> => {
    try {
      const { delivery, ...state } = await adminFetch<
        DocumentState & { delivery: DeliveryReport | null }
      >(path, { method: 'POST', body: { ...body, expectedUpdatedAt } })
      reportDelivery(delivery)
      return state
    } catch (error) {
      if (error instanceof AdminApiError && error.code === 'conflict') {
        router.refresh()
        throw new AdminApiError(
          error.status,
          'stale',
          `${conflictMessage(
            error.details
          )}. Hãy đóng hộp thoại này, xem lại bản nháp rồi thử lại.`
        )
      }
      throw error
    }
  }
}

function NoteField() {
  return (
    <TextareaField
      name='note'
      label='Ghi chú'
      help='Vì sao đổi. Ghi chú nằm trong lịch sử để sau này còn nhớ.'
      rows={2}
      emptyAs='null'
    />
  )
}

/** Shows what will change out there, then makes it so */
export function PublishDialog({
  open,
  onClose,
  path,
  state,
  reader,
  changes,
  environment,
  actorEmail,
  onDone,
}: ReleaseDialogProps & { changes: DocumentChange[] }) {
  const release = useRelease(`${path}/publish`, state.updatedAt)
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size='lg'
      title={`Xuất bản lên ${environment.name}?`}
      description={`${ON_PUBLISH[reader]} Bạn khôi phục bản cũ được bất cứ lúc nào.`}
      confirmLabel='Xuất bản'
      confirmAs={environment.isProtected ? actorEmail : undefined}
      schema={environment.isProtected ? PROTECTED_SCHEMA : OPEN_SCHEMA}
      initial={{
        note: null,
        ...(environment.isProtected ? { currentPassword: '' } : {}),
      }}
      savedToast={`Đã xuất bản lên ${environment.name}`}
      run={release}
      onDone={onDone}
    >
      <ChangeList changes={changes} byPlatform={reader === 'app'} />
      {state.hasHiddenChanges && (
        <p className='text-[13px] leading-5 text-muted-foreground'>
          Bản nháp còn thay đổi ở những ô mà trang này không hiện, sửa từ trang
          quản trị của chính website. Chúng được xuất bản cùng lúc.
        </p>
      )}
      <NoteField />
    </FormDialog>
  )
}

/** Brings an old version back, as a new one at the top of the history */
export function RestoreDialog({
  open,
  onClose,
  path,
  state,
  reader,
  revision,
  environment,
  actorEmail,
  onDone,
}: ReleaseDialogProps & { revision: RevisionView }) {
  const release = useRelease(`${path}/restore`, state.updatedAt)
  return (
    <FormDialog
      open={open}
      onClose={onClose}
      size='lg'
      title={`Khôi phục bản ${revision.number}?`}
      description={`Bản này được xuất bản lại lên ${
        environment.name
      } ngay, thành một bản mới.${
        state.hasChanges ? ' Bản nháp đang sửa dở sẽ bị thay thế.' : ''
      }`}
      confirmLabel='Khôi phục'
      confirmAs={environment.isProtected ? actorEmail : undefined}
      schema={environment.isProtected ? PROTECTED_SCHEMA : OPEN_SCHEMA}
      initial={{
        note: null,
        ...(environment.isProtected ? { currentPassword: '' } : {}),
      }}
      savedToast={`Đã khôi phục bản ${revision.number}`}
      run={(value) => release({ ...value, number: revision.number })}
      onDone={onDone}
    >
      {revision.toRestore.length > 0 ? (
        <ChangeList
          changes={revision.toRestore}
          byPlatform={reader === 'app'}
        />
      ) : (
        <p className='adm-help'>
          Bản này giống hệt bản đang chạy, sẽ không có gì khác.
        </p>
      )}
      <NoteField />
    </FormDialog>
  )
}

function RevisionRow({
  revision,
  isLive,
  reader,
  onRestore,
}: {
  revision: RevisionView
  reader: DocumentReader
  isLive: boolean
  onRestore?: () => void
}) {
  const { number, note: text, restoredFrom, actorName, changes } = revision
  return (
    <li className='rounded-[10px] border border-border p-4'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex flex-wrap items-center gap-2'>
          <span className='text-[14px] font-medium leading-5'>
            Bản {number}
          </span>
          {isLive && <Badge tone='success'>Đang chạy</Badge>}
          {restoredFrom !== null && (
            <Badge>Khôi phục từ bản {restoredFrom}</Badge>
          )}
        </div>
        {onRestore && (
          <Button size='sm' onClick={onRestore}>
            Khôi phục
          </Button>
        )}
      </div>
      <p className='adm-help mt-1'>
        {actorName ?? 'Không rõ ai'} ·{' '}
        <RelativeTime value={revision.createdAt} />
      </p>
      {text && (
        <p className='mt-2 whitespace-pre-line text-[13px] leading-5 [overflow-wrap:anywhere]'>
          {text}
        </p>
      )}
      {changes && changes.length > 0 && (
        <details className='mt-2'>
          <summary className='adm-link cursor-pointer text-[13px] leading-5'>
            {changes.length} thay đổi
          </summary>
          <div className='mt-3'>
            <ChangeList changes={changes} byPlatform={reader === 'app'} />
          </div>
        </details>
      )}
      {changes?.length === 0 && (
        <p className='adm-help mt-2'>Không có gì khác bản trước.</p>
      )}
    </li>
  )
}

/** Every version there has been, newest first */
export function HistoryDialog({
  open,
  onClose,
  path,
  reader,
  publishedNumber,
  onRestore,
}: {
  open: boolean
  onClose: () => void
  path: string
  reader: DocumentReader
  publishedNumber: number
  /** Left out for someone who may not publish */
  onRestore?: (revision: RevisionView) => void
}) {
  const [revisions, setRevisions] = useState<RevisionView[] | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    let wanted = true
    adminFetch<RevisionView[]>(`${path}/revisions`).then(
      (rows) => wanted && setRevisions(rows),
      (error: unknown) => wanted && setFailure(errorMessage(error))
    )
    return () => {
      wanted = false
    }
  }, [path])

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      size='lg'
      title='Lịch sử xuất bản'
      description='Năm mươi bản gần nhất. Khôi phục một bản cũ tạo ra bản mới, không xoá bản nào.'
      footer={<Button onClick={onClose}>Đóng</Button>}
    >
      {failure && (
        <p role='alert' className='adm-error'>
          {failure}
        </p>
      )}
      {!failure && !revisions && (
        <p role='status' className='adm-help'>
          Đang tải lịch sử…
        </p>
      )}
      {revisions && (
        <ol className='grid gap-3'>
          {revisions.map((revision) => {
            const isLive = revision.number === publishedNumber
            return (
              <RevisionRow
                key={revision.id}
                revision={revision}
                isLive={isLive}
                reader={reader}
                onRestore={
                  onRestore && !isLive ? () => onRestore(revision) : undefined
                }
              />
            )
          })}
        </ol>
      )}
    </Dialog>
  )
}
