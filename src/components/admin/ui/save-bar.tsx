'use client'

import { AlertCircle } from 'lucide-react'
import { useEffect, useRef } from 'react'
import type { FocusEvent, Ref } from 'react'
import { cn } from '~/lib/utils'
import { Button } from './button'
import { Dialog } from './dialog'
import { useShortcutLabel } from './shortcut'
import { DraftBanner } from './draft-banner'

export interface ConflictState {
  /** 'Hậu vừa cập nhật lúc 22:31' */
  message: string
  updatedAt: string | null
  updatedBy: string | null
  canOverwrite: boolean
  reloading: boolean
  overwriting: boolean
  reload: () => void
  overwrite: () => void | Promise<void>
  dismiss: () => void
}

export interface SaveBarDraft {
  savedAt: string
  stale: boolean
  onRestore: () => void
  onDiscard: () => void
}

export interface SaveBarProps {
  dirty: boolean
  saving: boolean
  errorSummary: string | null
  onSave: () => void
  onUndo: () => void
  conflict?: ConflictState | null
  draft?: SaveBarDraft | null
  /** Lets useAdminForm find the surrounding form */
  anchorRef?: Ref<HTMLSpanElement>
  /**
   * Keeps the bar away until there is something to save: for a dialog, whose footer has
   * the buttons, and for a tab that shows a list rather than this form
   */
  hideWhenClean?: boolean
  /** Default 'Lưu thay đổi' */
  saveLabel?: string
}

/** The 409 dialog: the other person's work and this person's are both at stake */
export function ConflictDialog({ conflict }: { conflict: ConflictState }) {
  const busy = conflict.reloading || conflict.overwriting
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) conflict.dismiss()
      }}
      size='sm'
      title='Nội dung vừa có người sửa'
      description={`${conflict.message}. Tải lại để lấy bản mới nhất, thay đổi của bạn sẽ mất. Ghi đè để giữ bản của bạn, thay đổi của họ sẽ mất.`}
      footer={
        <>
          <Button
            type='button'
            variant='ghost'
            disabled={busy}
            onClick={conflict.dismiss}
          >
            Để sau
          </Button>
          {conflict.canOverwrite ? (
            <Button
              type='button'
              variant='secondary'
              disabled={conflict.reloading}
              loading={conflict.overwriting}
              onClick={() => void conflict.overwrite()}
            >
              Ghi đè
            </Button>
          ) : null}
          <Button
            type='button'
            variant='primary'
            disabled={conflict.overwriting}
            loading={conflict.reloading}
            onClick={conflict.reload}
          >
            Tải lại
          </Button>
        </>
      }
    />
  )
}

/**
 * A bar with `hideWhenClean` leaves the page once there is nothing to save, and the
 * button in it may hold focus. Focus goes back to the field it came from, so the keyboard keeps its
 * place. Touch goes to the page instead: focusing a field would open the keyboard.
 */
function useKeepFocusWhenHidden(showBar: boolean) {
  const inBar = useRef(false)
  const cameFrom = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (showBar || !inBar.current) return
    inBar.current = false
    if (document.activeElement && document.activeElement !== document.body) {
      return
    }
    const field = cameFrom.current
    const useField =
      field?.isConnected && !window.matchMedia('(pointer: coarse)').matches
    const target = useField ? field : document.getElementById('adm-main')
    target?.focus({ preventScroll: true })
  }, [showBar])

  return {
    onFocus(event: FocusEvent<HTMLDivElement>) {
      inBar.current = true
      const from = event.relatedTarget
      if (from instanceof HTMLElement && !event.currentTarget.contains(from)) {
        cameFrom.current = from
      }
    },
    onBlur(event: FocusEvent<HTMLDivElement>) {
      const to = event.relatedTarget
      if (to instanceof Node && !event.currentTarget.contains(to)) {
        inBar.current = false
      }
    },
  }
}

/**
 * Sticks to the bottom of the screen, so the way to save is in sight before anything has
 * changed: what is wrong on the left, undo and save on the right. The button is quiet
 * until there is work to save. Also where a kept draft is offered and where the
 * form's conflict dialog lives, so spreading `f.saveBar` is all a form has to do.
 */
export function SaveBar({
  dirty,
  saving,
  errorSummary,
  onSave,
  onUndo,
  conflict,
  draft,
  anchorRef,
  hideWhenClean = false,
  saveLabel = 'Lưu thay đổi',
}: SaveBarProps) {
  const shortcut = useShortcutLabel('S')
  const showBar = !hideWhenClean || dirty || errorSummary !== null
  const focusHandlers = useKeepFocusWhenHidden(showBar)

  return (
    <>
      <span ref={anchorRef} hidden />
      {conflict ? <ConflictDialog conflict={conflict} /> : null}
      {draft || showBar ? (
        <div className='sticky bottom-3 z-20 mt-6 max-w-[920px] space-y-2 pb-[env(safe-area-inset-bottom)] motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-200'>
          {draft ? (
            <DraftBanner
              savedAt={draft.savedAt}
              stale={draft.stale}
              onRestore={draft.onRestore}
              onDiscard={draft.onDiscard}
            />
          ) : null}
          {showBar ? (
            <div
              role='group'
              aria-label='Lưu thay đổi'
              {...focusHandlers}
              className={cn(
                'flex gap-3 rounded-2xl border border-border bg-surface px-4 py-3 shadow-sm md:flex-row md:items-center md:justify-between',
                // With little to say, one line on a phone as well: it is always there
                dirty || errorSummary
                  ? 'flex-col'
                  : 'items-center justify-between'
              )}
            >
              <div className='flex min-w-0 flex-col gap-2 md:flex-row md:items-center md:gap-4'>
                <p
                  role='status'
                  className='flex min-w-0 gap-2 text-[13px] leading-5'
                >
                  {errorSummary ? (
                    <>
                      <AlertCircle
                        aria-hidden
                        className='mt-[3px] h-[14px] w-[14px] shrink-0 text-[color:var(--danger)]'
                      />
                      <span className='font-medium text-[color:var(--danger)]'>
                        {errorSummary}
                      </span>
                    </>
                  ) : (
                    <span
                      className={
                        dirty || saving
                          ? 'font-medium text-foreground'
                          : 'text-muted-foreground'
                      }
                    >
                      {saving
                        ? 'Đang lưu…'
                        : dirty
                        ? 'Có thay đổi chưa lưu'
                        : 'Chưa có thay đổi'}
                    </span>
                  )}
                </p>
              </div>
              <div className='flex shrink-0 items-center justify-end gap-2'>
                {dirty ? (
                  <Button
                    type='button'
                    variant='ghost'
                    disabled={saving}
                    onClick={onUndo}
                  >
                    Hoàn tác
                  </Button>
                ) : null}
                {/* A submit button, so Enter in a text field saves as well */}
                <Button
                  type='submit'
                  variant={dirty ? 'primary' : 'secondary'}
                  loading={saving}
                  keepLabel
                  onClick={(event) => {
                    if (!event.currentTarget.form) onSave()
                  }}
                >
                  {saveLabel}
                  {saving ? null : (
                    <kbd className='hidden font-sans text-[12px] font-normal md:inline'>
                      {shortcut}
                    </kbd>
                  )}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  )
}
