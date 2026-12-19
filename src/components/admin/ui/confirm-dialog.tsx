'use client'

import * as RadixDialog from '@radix-ui/react-dialog'
import { AlertCircle } from 'lucide-react'
import { FormEvent, ReactNode, useId, useRef, useState } from 'react'
import { Button } from './button'
import { useFocusReturn } from './dialog'
import { Input } from './input'

export interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  description?: ReactNode
  confirmLabel: string
  cancelLabel?: string
  /** 'quiet' is for giving up typed work: it matters, but it is not the main action */
  tone?: 'default' | 'danger' | 'quiet'
  /** The exact text the user must type before the action unlocks */
  typedConfirm?: string
  children?: ReactNode
  onConfirm: () => void | Promise<void>
}

/** Compares what was typed, ignoring how the Vietnamese marks were composed */
function matches(typed: string, expected: string): boolean {
  return typed.trim().normalize('NFC') === expected.trim().normalize('NFC')
}

const CONFIRM_VARIANT = {
  default: 'primary',
  danger: 'danger',
  quiet: 'secondary',
} as const

/**
 * Asks before an action that cannot be undone. Stays open and locked while
 * onConfirm runs, closes when it resolves, shows the message if it throws.
 *
 * Built on the same Radix dialog as Dialog, with the alertdialog role and behaviour,
 * and not on @radix-ui/react-alert-dialog: that package brings its own copy of Radix,
 * whose focus scope and layer stack cannot see a Dialog underneath, so a nested
 * confirm would leave the keyboard trapped in the dialog behind it.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Huỷ',
  tone = 'default',
  typedConfirm,
  children,
  onConfirm,
}: ConfirmDialogProps) {
  const [typed, setTyped] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const inputId = useId()
  const focusReturn = useFocusReturn()

  // A dialog that reopens starts clean
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setTyped('')
      setError(null)
    }
  }

  const unlocked = !typedConfirm || matches(typed, typedConfirm)

  function requestOpenChange(next: boolean) {
    if (!pending) onOpenChange(next)
  }

  async function confirm() {
    if (pending || !unlocked) return
    setPending(true)
    setError(null)
    try {
      await onConfirm()
      onOpenChange(false)
    } catch (thrown) {
      setError(
        thrown instanceof Error && thrown.message
          ? thrown.message
          : 'Không thực hiện được. Vui lòng thử lại.'
      )
    } finally {
      setPending(false)
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    // A portal keeps React bubbling: without this, a form around the dialog saves too
    event.stopPropagation()
    void confirm()
  }

  return (
    <RadixDialog.Root open={open} onOpenChange={requestOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className='admin-portal adm-overlay'>
          <RadixDialog.Content
            role='alertdialog'
            className='adm-dialog adm-dialog--sm'
            {...(description ? {} : { 'aria-describedby': undefined })}
            onPointerDownOutside={(event) => event.preventDefault()}
            onInteractOutside={(event) => event.preventDefault()}
            onEscapeKeyDown={(event) => {
              if (pending) event.preventDefault()
            }}
            onCloseAutoFocus={focusReturn.onCloseAutoFocus}
            onOpenAutoFocus={(event) => {
              focusReturn.onOpenAutoFocus()
              event.preventDefault()
              if (typedConfirm) inputRef.current?.focus()
              else cancelRef.current?.focus({ preventScroll: true })
            }}
          >
            <div className='adm-dialog-head'>
              <RadixDialog.Title className='adm-section-title'>
                {title}
              </RadixDialog.Title>
              {description && (
                <RadixDialog.Description asChild>
                  <div className='adm-dialog-desc'>{description}</div>
                </RadixDialog.Description>
              )}
            </div>
            <form onSubmit={handleSubmit} className='contents'>
              {(children || typedConfirm || error) && (
                <div className='adm-dialog-body grid gap-4'>
                  {children}
                  {typedConfirm && (
                    <div className='adm-confirm-typed'>
                      <label htmlFor={inputId} className='adm-label'>
                        Nhập <code>{typedConfirm}</code> để xác nhận
                      </label>
                      <Input
                        ref={inputRef}
                        id={inputId}
                        value={typed}
                        onChange={(event) => setTyped(event.target.value)}
                        onKeyDown={(event) => {
                          // Enter that ends a Telex composition must not submit
                          if (
                            event.key === 'Enter' &&
                            event.nativeEvent.isComposing
                          ) {
                            event.preventDefault()
                          }
                        }}
                        autoComplete='off'
                        autoCorrect='off'
                        autoCapitalize='off'
                        spellCheck={false}
                        disabled={pending}
                      />
                    </div>
                  )}
                  {error && (
                    <p role='alert' className='adm-error'>
                      <AlertCircle aria-hidden='true' />
                      <span>{error}</span>
                    </p>
                  )}
                </div>
              )}
              <div className='adm-dialog-foot'>
                <RadixDialog.Close asChild>
                  <Button ref={cancelRef} variant='ghost' disabled={pending}>
                    {cancelLabel}
                  </Button>
                </RadixDialog.Close>
                <Button
                  type='submit'
                  variant={CONFIRM_VARIANT[tone]}
                  loading={pending}
                  disabled={!unlocked}
                >
                  {confirmLabel}
                </Button>
              </div>
            </form>
          </RadixDialog.Content>
        </RadixDialog.Overlay>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}
