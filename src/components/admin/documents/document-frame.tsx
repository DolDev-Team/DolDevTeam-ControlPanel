'use client'

import { History, MoreHorizontal } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { FormProvider } from 'react-hook-form'
import type { FieldValues } from 'react-hook-form'
import {
  AdminApiError,
  adminFetch,
  Badge,
  Button,
  ConfirmDialog,
  IconButton,
  Menu,
  PageHeader,
  SaveBar,
  toast,
  useDialogState,
} from '~/components/admin/ui'
import type { UseAdminFormResult } from '~/components/admin/ui'
import { layerLabel } from '~/lib/platforms'
import type { Layer } from '~/lib/platforms'
import { environmentApi } from '~/components/admin/shell/nav'
import { findDocument } from '~/modules/registry'
import type { DocumentDef } from '~/modules/types'
import type { DocumentState } from '~/server/repositories/documents'
import { DeliveryStatus } from './delivery-status'
import { HistoryDialog, PublishDialog, RestoreDialog } from './release-dialogs'
import type { DocumentReader, RevisionView } from './release-dialogs'

/** What every editor of a document is given by its page */
export interface DocumentEditorProps {
  projectSlug: string
  environment: { key: string; name: string; isProtected: boolean }
  moduleId: string
  documentKey: string
  description?: string
  state: DocumentState
  /** Which platforms this person may change, and which they may release */
  writable: Layer[]
  publishable: Layer[]
  actorEmail: string
  /** What a module puts above the fields, inside the form */
  intro?: ReactNode
}

/** Where the API keeps an environment, under /api/admin */
export function environmentPath({
  projectSlug,
  environment,
}: Pick<DocumentEditorProps, 'projectSlug' | 'environment'>): string {
  return environmentApi(projectSlug, environment.key)
}

export function documentPath(props: DocumentEditorProps): string {
  return [
    environmentPath(props),
    'documents',
    props.moduleId,
    props.documentKey,
  ].join('/')
}

/** Saves a draft. Errors come back under the form's own names for its fields */
export async function saveDraft(
  path: string,
  value: unknown,
  expectedUpdatedAt: string | null
): Promise<DocumentState> {
  try {
    return await adminFetch<DocumentState>(path, {
      method: 'PUT',
      body: { value, expectedUpdatedAt },
    })
  } catch (error) {
    if (!(error instanceof AdminApiError) || !error.fieldErrors) throw error
    throw new AdminApiError(error.status, error.code, error.message, {
      details: error.details,
      fieldErrors: Object.fromEntries(
        Object.entries(error.fieldErrors).map(([field, messages]) => [
          field.replace(/^value\./, ''),
          messages,
        ])
      ),
    })
  }
}

type Action =
  | { kind: 'publish' }
  | { kind: 'history' }
  | { kind: 'restore'; revision: RevisionView }

const LIVE_WORDS: Record<DocumentReader, string> = {
  app: 'app đang nhận',
  website: 'đang hiện trên website',
  panel: 'đang dùng',
}

function StatusBadge({ state }: { state: DocumentState }) {
  return (
    <>
      {state.publishedNumber > 0 ? (
        <Badge tone='success'>Đang chạy bản {state.publishedNumber}</Badge>
      ) : (
        <Badge>Chưa xuất bản lần nào</Badge>
      )}
      {state.hasChanges && <Badge tone='warning'>Bản nháp chưa xuất bản</Badge>}
      {!state.hasChanges && state.hasHiddenChanges && (
        <Badge>Website còn bản nháp riêng</Badge>
      )}
    </>
  )
}

/**
 * Everything around the fields of a document, whatever those are: its state, publishing,
 * history, discarding a draft, and the save bar.
 */
export function DocumentFrame<Input extends FieldValues, Output>({
  f,
  editor,
  actions,
  children,
}: {
  f: UseAdminFormResult<Input, Output>
  editor: DocumentEditorProps
  /** Buttons before 'Xuất bản' */
  actions?: ReactNode
  children: ReactNode
}) {
  const router = useRouter()
  const { state, environment, writable, publishable, actorEmail } = editor
  const definition = findDocument(
    editor.moduleId,
    editor.documentKey
  ) as DocumentDef
  const path = documentPath(editor)
  const { draft } = state
  const published = state.published ?? definition.empty

  const action = useDialogState<Action>()
  const [askDiscard, setAskDiscard] = useState(false)

  const changes = definition.changes(published, draft)
  const blocked = changes.filter(({ layer }) => !publishable.includes(layer))
  const canPublish = state.hasChanges && !f.dirty && !f.saving
  const reader: DocumentReader = definition.isInternal
    ? 'panel'
    : definition.tabs && definition.contentLayer !== 'base'
    ? 'website'
    : 'app'

  /** Puts the draft back to what apps have */
  const discardDraft = async () => {
    await saveDraft(path, published, state.updatedAt)
    toast({ title: 'Đã bỏ bản nháp', tone: 'success' })
    router.refresh()
  }

  const current = action.state?.value
  const release = {
    open: action.state?.open ?? false,
    onClose: action.hide,
    path,
    state,
    reader,
    environment,
    actorEmail,
    onDone: action.hide,
  }
  const dialogKey = `action-${action.state?.session}`
  const mayDiscard =
    state.hasChanges && changes.every(({ layer }) => writable.includes(layer))

  return (
    <>
      <FormProvider {...f.form}>
        <form onSubmit={f.submit} noValidate>
          <PageHeader
            title={definition.label}
            description={editor.description}
            status={<StatusBadge state={state} />}
            savedAt={state.hasChanges ? f.savedAt : null}
            actions={
              <>
                {state.publishedNumber > 0 && (
                  <Button
                    variant='ghost'
                    onClick={() => action.show({ kind: 'history' })}
                  >
                    <History aria-hidden strokeWidth={1.75} />
                    Lịch sử
                  </Button>
                )}
                {actions}
                {publishable.length > 0 && (
                  <Button
                    variant='primary'
                    disabled={!canPublish || blocked.length > 0}
                    onClick={() => action.show({ kind: 'publish' })}
                  >
                    Xuất bản
                  </Button>
                )}
                {mayDiscard && (
                  <Menu
                    trigger={
                      <IconButton label='Thao tác khác với bản nháp'>
                        <MoreHorizontal aria-hidden strokeWidth={1.75} />
                      </IconButton>
                    }
                    items={[
                      {
                        label: 'Bỏ bản nháp',
                        tone: 'danger',
                        onSelect: () => setAskDiscard(true),
                      },
                    ]}
                  />
                )}
              </>
            }
          />
          {publishable.length > 0 && f.dirty && (
            <p className='adm-help -mt-2 mb-4'>
              Lưu bản nháp trước, rồi mới xuất bản được.
            </p>
          )}
          {publishable.length > 0 && !f.dirty && blocked.length > 0 && (
            <p className='adm-help -mt-2 mb-4'>
              Bản nháp có thay đổi ở{' '}
              {[...new Set(blocked.map(({ layer }) => layerLabel(layer)))].join(
                ', '
              )}
              , phần mà vai trò của bạn không xuất bản được.
            </p>
          )}
          {!definition.isInternal && (
            <DeliveryStatus
              path={environmentPath(editor)}
              publishedNumber={state.publishedNumber}
              canResend={publishable.length > 0}
            />
          )}
          {editor.intro}
          {children}
          {writable.length > 0 && (
            <SaveBar {...f.saveBar} saveLabel='Lưu bản nháp' />
          )}
        </form>
      </FormProvider>

      {current?.kind === 'publish' && (
        <PublishDialog key={dialogKey} {...release} changes={changes} />
      )}
      {current?.kind === 'history' && (
        <HistoryDialog
          key={dialogKey}
          open={release.open}
          onClose={action.hide}
          path={path}
          reader={reader}
          publishedNumber={state.publishedNumber}
          onRestore={
            publishable.length > 0
              ? (revision) => action.show({ kind: 'restore', revision })
              : undefined
          }
        />
      )}
      {current?.kind === 'restore' && (
        <RestoreDialog
          key={dialogKey}
          {...release}
          revision={current.revision}
        />
      )}
      <ConfirmDialog
        open={askDiscard}
        onOpenChange={setAskDiscard}
        title='Bỏ bản nháp?'
        description={`Các ô trở về đúng như bản ${LIVE_WORDS[reader]}. Những thay đổi chưa xuất bản sẽ mất.`}
        confirmLabel='Bỏ bản nháp'
        tone='danger'
        onConfirm={discardDraft}
      />
    </>
  )
}
