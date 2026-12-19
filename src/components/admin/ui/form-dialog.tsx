'use client'

import { AlertCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import {
  type FieldValues,
  FormProvider,
  type Path,
  useFormState,
} from 'react-hook-form'
import type { z } from 'zod'
import { AdminApiError } from './admin-fetch'
import { Button } from './button'
import { ConfirmDialog } from './confirm-dialog'
import { Dialog } from './dialog'
import type { DialogProps } from './dialog'
import { asInlineFailure } from './inline-failures'
import { PasswordField } from './password-field'
import { ConflictDialog } from './save-bar'
import { useAdminForm } from './use-admin-form'

export interface FormDialogProps<TInput extends FieldValues, TOutput, TDone> {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  confirmLabel: string
  tone?: 'primary' | 'danger'
  size?: DialogProps['size']
  /**
   * The signed-in email, for a dangerous action: the dialog then asks for that
   * person's own password, in the schema's `currentPassword`
   */
  confirmAs?: string
  schema: z.ZodType<TOutput, z.ZodTypeDef, TInput>
  initial: TInput
  savedToast?: string | null
  /** The request. `expectedUpdatedAt` is set only when overwriting a conflict */
  run: (value: TOutput, expectedUpdatedAt: string | null) => Promise<TDone>
  onDone: (result: TDone) => void
  /** False keeps the confirm button off, for example when nothing was changed */
  canConfirm?: (values: TInput) => boolean
  /** Fields above the password. A dialog with any asks before dropping them */
  children?: ReactNode
}

/**
 * A form in a dialog, also the way every dangerous action is confirmed. It keeps every
 * refusal inside, so a wrong password or a rule of the server never costs what was
 * typed. Mount it fresh for each opening, with `useDialogState`.
 */
export function FormDialog<TInput extends FieldValues, TOutput, TDone>({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  tone = 'primary',
  size,
  confirmAs,
  schema,
  initial,
  savedToast,
  run,
  onDone,
  canConfirm,
  children,
}: FormDialogProps<TInput, TOutput, TDone>) {
  const formId = useId()
  const router = useRouter()
  const [askDiscard, setAskDiscard] = useState(false)
  const done = useRef<{ result: TDone } | null>(null)
  const failureRef = useRef<HTMLParagraphElement>(null)

  const f = useAdminForm({
    schema,
    initial,
    // Null on purpose: a token would let an untouched form submit into nothing,
    // and here an empty password has to say so. `run` sends the row's real stamp.
    updatedAt: null,
    savedToast,
    save: async (value, { expectedUpdatedAt }) => {
      try {
        done.current = { result: await run(value, expectedUpdatedAt) }
      } catch (error) {
        // This row is gone or moved on: the list behind the dialog should show it
        if (error instanceof AdminApiError && error.status === 404) {
          router.refresh()
        }
        throw asInlineFailure(error)
      }
      return { updatedAt: null }
    },
    onSaved: () => {
      if (done.current) onDone(done.current.result)
    },
  })

  const { setFocus } = f.form
  const passwordName = 'currentPassword' as Path<TInput>
  const { errors } = useFormState({ control: f.form.control })
  const failure = errors.root?.server?.message
  const wrongPassword = errors.currentPassword?.type === 'server'

  // A wrong password is retyped from the start, so select what is there
  useEffect(() => {
    if (wrongPassword) setFocus(passwordName, { shouldSelect: true })
  }, [passwordName, setFocus, wrongPassword])

  // In a long form the refusal lands below the fold, under the last field
  useEffect(() => {
    if (failure) failureRef.current?.scrollIntoView({ block: 'nearest' })
  }, [failure])

  /** Esc, the X, a click outside and Huỷ all come through here */
  const requestClose = () => {
    if (f.saving) return
    const hasWork =
      children !== undefined &&
      Object.keys(f.form.formState.dirtyFields).some(
        (name) => name !== 'currentPassword'
      )
    if (hasWork) {
      setAskDiscard(true)
      return
    }
    // A typed password alone is not work worth a question, and must not linger
    f.reset()
    onClose()
  }

  const values = f.form.watch()
  const enabled = canConfirm ? canConfirm(values) : true

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) requestClose()
        }}
        title={title}
        description={description}
        size={size}
        footer={
          <>
            <Button variant='ghost' onClick={requestClose} disabled={f.saving}>
              Huỷ
            </Button>
            <Button
              type='submit'
              form={formId}
              variant={tone}
              loading={f.saving}
              disabled={!enabled}
            >
              {confirmLabel}
            </Button>
          </>
        }
      >
        <FormProvider {...f.form}>
          <form
            id={formId}
            noValidate
            className='grid gap-5'
            onSubmit={(event) => {
              if (enabled) {
                void f.submit(event)
              } else {
                event.preventDefault()
                event.stopPropagation()
              }
            }}
          >
            {children}
            {confirmAs && (
              <div
                className={
                  children
                    ? 'grid gap-5 border-t border-border pt-5'
                    : 'contents'
                }
              >
                <PasswordField
                  name='currentPassword'
                  label='Mật khẩu của bạn'
                  help='Xác nhận đây đúng là bạn trước khi thực hiện.'
                  autoComplete='current-password'
                  username={confirmAs}
                />
              </div>
            )}
            {failure && (
              <p ref={failureRef} role='alert' className='adm-error'>
                <AlertCircle aria-hidden='true' />
                <span>{failure}</span>
              </p>
            )}
          </form>
        </FormProvider>
      </Dialog>
      {f.conflict && <ConflictDialog conflict={f.conflict} />}
      <ConfirmDialog
        open={askDiscard}
        onOpenChange={setAskDiscard}
        title='Bỏ thông tin vừa nhập?'
        description='Những gì bạn vừa nhập trong hộp thoại này sẽ mất.'
        confirmLabel='Bỏ thông tin'
        cancelLabel='Nhập tiếp'
        tone='danger'
        onConfirm={() => {
          f.reset()
          onClose()
        }}
      />
    </>
  )
}
