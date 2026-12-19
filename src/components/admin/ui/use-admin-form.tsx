'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { useRouter } from 'next/navigation'
import {
  type BaseSyntheticEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
} from 'react'
import { flushSync } from 'react-dom'
import {
  type DefaultValues,
  type FieldErrors,
  type FieldValues,
  type Path,
  type Resolver,
  type UseFormReturn,
  useForm,
} from 'react-hook-form'
import type { z } from 'zod'
import { viErrorMap } from '~/lib/schema'
import { AdminApiError, errorMessage } from './admin-fetch'
import {
  conflictMessage,
  countTabErrors,
  findFieldElement,
  type FlatError,
  flattenErrors,
  focusTargetOf,
  isRootError,
  orderByDocument,
  serverErrorsToFlat,
  summarizeErrors,
} from './form-errors'
import {
  discardPendingFields,
  hasPendingFields,
  settlePendingFields,
  subscribePendingFields,
} from './pending-fields'
import type { ConflictState, SaveBarProps } from './save-bar'
import { isComposingEnter, isSaveShortcut, modalIsOpen } from './shortcut'
import { toast } from './toaster'
import { useDirtyGuard } from './use-dirty-guard'
import { isDeepEqual, useDraft } from './use-draft'

export interface AdminFormSaveContext {
  /** Send it with the save: a different stamp on the server means a conflict */
  expectedUpdatedAt: string | null
}

export interface UseAdminFormOptions<TInput extends FieldValues, TOutput> {
  /** The shared zod schema, also used by the route handler */
  schema: z.ZodType<TOutput, z.ZodTypeDef, TInput>
  /** Values from the server */
  initial: TInput
  /** The concurrency token that came with them */
  updatedAt: string | null
  /** Turns on localStorage drafts, for example 'config:<document id>' */
  draftKey?: string
  save: (
    value: TOutput,
    context: AdminFormSaveContext
  ) => Promise<{ updatedAt: string | null }>
  /** Which tab a field path lives on. Called with '' for the first tab */
  tabOfField?: (path: string) => string
  /**
   * Names for the save bar, for tabs whose value is not their label. A function names
   * them from the form's own values, where a tab belongs to one row of a list.
   */
  tabLabels?: Record<string, string> | ((tab: string, values: TInput) => string)
  /** The tab shown first. Default: tabOfField('') */
  defaultTab?: string
  onSaved?: (value: TOutput, result: { updatedAt: string | null }) => void
  /**
   * The toast after a save. Default 'Đã lưu thay đổi'; null shows none. A function
   * gets the saved values, for a form that creates: 'Đã thêm Dol Share'.
   */
  savedToast?: string | null | ((value: TOutput) => string | null)
}

export interface UseAdminFormResult<TInput extends FieldValues, TOutput> {
  form: UseFormReturn<TInput, unknown, TOutput>
  /** For <form onSubmit>. Also callable with no event */
  submit: (event?: BaseSyntheticEvent) => Promise<void>
  saving: boolean
  dirty: boolean
  /** ISO time of the last save in this visit, for PageHeader */
  savedAt: string | null
  /** Back to the last saved values */
  reset: () => void
  activeTab: string
  setActiveTab: (tab: string) => void
  tabErrors: Record<string, number>
  errorSummary: string | null
  saveBar: SaveBarProps
  conflict: ConflictState | null
}

const REFUSED_FIELD_MESSAGE =
  'Có ô chưa đọc được, hãy sửa hoặc xoá nội dung trong ô đó'

/** The stored conflict, kept with the values waiting to overwrite */
interface ConflictRecord<TOutput> {
  message: string
  updatedAt: string | null
  updatedBy: string | null
  value: TOutput
}

/** Reads a 409's details into the stored conflict */
function conflictFrom<TOutput>(
  error: AdminApiError,
  value: TOutput
): ConflictRecord<TOutput> {
  const { updatedAt, updatedBy } = error.details ?? {}
  return {
    message: conflictMessage(error.details),
    updatedAt: typeof updatedAt === 'string' ? updatedAt : null,
    updatedBy: typeof updatedBy === 'string' ? updatedBy : null,
    value,
  }
}

/**
 * The behaviour of every admin form: zod validation with Vietnamese messages, error
 * counts per tab, focus on the first error, server fieldErrors, 409 conflicts,
 * router.refresh() after a save, the dirty guard, drafts and ⌘S. Its dialogs are drawn
 * by SaveBar, so a form needs only `<SaveBar {...f.saveBar} />`. See README.md.
 */
export function useAdminForm<TInput extends FieldValues, TOutput>({
  schema,
  initial,
  updatedAt,
  draftKey,
  save,
  tabOfField,
  tabLabels,
  defaultTab,
  onSaved,
  savedToast,
}: UseAdminFormOptions<TInput, TOutput>): UseAdminFormResult<TInput, TOutput> {
  const router = useRouter()
  const form = useForm<TInput, unknown, TOutput>({
    resolver: zodResolver(schema, {
      errorMap: viErrorMap,
    }) as unknown as Resolver<TInput, unknown, TOutput>,
    defaultValues: initial as DefaultValues<TInput>,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
    shouldFocusError: false,
  })

  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [requestError, setRequestError] = useState<string | null>(null)
  const [fieldRefused, setFieldRefused] = useState(false)
  const [conflict, setConflict] = useState<ConflictRecord<TOutput> | null>(null)
  const [activeTab, setActiveTab] = useState(
    defaultTab ?? tabOfField?.('') ?? ''
  )
  const [isRefreshing, startRefresh] = useTransition()

  const dirty = form.formState.isDirty
  const flatErrors = flattenErrors(form.formState.errors)
  const tabErrors = countTabErrors(flatErrors, tabOfField)
  const errorSummary = summarizeErrors(
    flatErrors,
    tabErrors,
    typeof tabLabels === 'function'
      ? Object.fromEntries(
          Object.keys(tabErrors).map((tab) => [
            tab,
            tabLabels(tab, form.getValues()),
          ])
        )
      : tabLabels,
    requestError ?? (fieldRefused ? REFUSED_FIELD_MESSAGE : null)
  )

  const draft = useDraft(draftKey, form.getValues, dirty, {
    baseUpdatedAt: updatedAt,
    baseline: initial,
  })

  const token = useRef(updatedAt)
  const reloading = useRef(false)
  const inFlight = useRef(false)
  const barAnchor = useRef<HTMLElement | null>(null)
  const composing = useRef(false)
  const composingEnterAt = useRef(-1)
  const latest = useRef({
    initial,
    updatedAt,
    save,
    onSaved,
    tabOfField,
    savedToast,
  })

  useEffect(() => {
    latest.current = {
      initial,
      updatedAt,
      save,
      onSaved,
      tabOfField,
      savedToast,
    }
  })

  /** Shows the first error: its tab first, then its field, in page order */
  const revealFirstError = useCallback((errors: FlatError[]) => {
    const fields = errors.filter(({ path }) => !isRootError(path))
    if (fields.length === 0) return
    const root: ParentNode = barAnchor.current?.closest('form') ?? document
    const [first] = orderByDocument(root, fields)
    const tab = latest.current.tabOfField?.(first.path)
    if (tab !== undefined) flushSync(() => setActiveTab(tab))
    const element = findFieldElement(root, first.path)
    if (!element) return
    const target = focusTargetOf(element)
    target.focus({ preventScroll: true })
    target.scrollIntoView({ block: 'center' })
  }, [])

  // A deep link: ?field=base.apiBaseUrl opens that field's tab and focuses it
  useEffect(() => {
    const field = new URLSearchParams(window.location.search).get('field')
    if (!field) return
    const frame = requestAnimationFrame(() => {
      const root = barAnchor.current?.closest('form')
      if (root && findFieldElement(root, field)) {
        revealFirstError([{ path: field, message: '' }])
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [revealFirstError])

  /** The save stopped at this field: says so, opens its tab and puts the cursor in it */
  const revealRefusedField = useCallback((field: HTMLElement) => {
    setFieldRefused(true)
    const path = field.closest('[data-field]')?.getAttribute('data-field')
    const tab = path ? latest.current.tabOfField?.(path) : undefined
    if (tab !== undefined) flushSync(() => setActiveTab(tab))
    field.focus({ preventScroll: true })
    field.scrollIntoView({ block: 'center' })
  }, [])

  // The sentence goes away with the last text that nobody could read
  useEffect(
    () =>
      subscribePendingFields(() => {
        if (!hasPendingFields(barAnchor.current?.closest('form') ?? null)) {
          setFieldRefused(false)
        }
      }),
    []
  )

  /** Sends validated values. Every outcome ends in a state the form can show */
  const send = useCallback(
    async (value: TOutput, expected: string | null): Promise<boolean> => {
      inFlight.current = true
      setSaving(true)
      setRequestError(null)
      const sent = form.getValues()
      const snapshot: unknown = JSON.parse(JSON.stringify(sent))
      try {
        const result = await latest.current.save(value, {
          expectedUpdatedAt: expected,
        })
        token.current = result.updatedAt
        setSavedAt(new Date().toISOString())
        setConflict(null)
        const current = form.getValues()
        if (!isDeepEqual(current, snapshot)) {
          // Typed while the save was running: those keystrokes stay, and stay dirty
          form.reset(value as unknown as TInput, { keepValues: true })
          const [key] = Object.keys(current) as Path<TInput>[]
          if (key)
            form.setValue(key, form.getValues(key), { shouldDirty: true })
        } else if (isDeepEqual(current, value)) {
          // keepValues does not remount repeatable rows, so focus stays put
          form.reset(value as unknown as TInput, { keepValues: true })
        } else {
          // The schema tidied something, such as a trim: show what was stored
          form.reset(value as unknown as TInput)
        }
        draft.clear()
        const { savedToast: wanted = 'Đã lưu thay đổi' } = latest.current
        const title = typeof wanted === 'function' ? wanted(value) : wanted
        if (title !== null) toast({ title, tone: 'success' })
        latest.current.onSaved?.(value, result)
        startRefresh(() => router.refresh())
        return true
      } catch (error) {
        if (error instanceof AdminApiError && error.code === 'conflict') {
          setConflict(conflictFrom(error, value))
        } else if (error instanceof AdminApiError && error.fieldErrors) {
          const errors = serverErrorsToFlat(error.fieldErrors)
          for (const { path, message } of errors) {
            form.setError(path as Path<TInput>, { type: 'server', message })
          }
          revealFirstError(errors)
        } else {
          // The save bar keeps the full sentence, so the toast does not repeat it
          setRequestError(
            error instanceof AdminApiError && error.code === 'network'
              ? `${errorMessage(error)} Thay đổi vẫn còn trên trang.`
              : errorMessage(error)
          )
          toast({ title: 'Chưa lưu được', tone: 'danger' })
        }
        return false
      } finally {
        inFlight.current = false
        setSaving(false)
      }
    },
    [draft, form, revealFirstError, router]
  )

  /** Validates, then saves. True when the work is safe on the server */
  const validateAndSave = useCallback(
    async (event?: BaseSyntheticEvent): Promise<boolean> => {
      if (inFlight.current) return false
      // An address pasted a moment ago may still be on its way into the form
      const root = barAnchor.current?.closest('form') ?? null
      let handedOver = false
      if (hasPendingFields(root)) {
        inFlight.current = true
        setSaving(true)
        const refused = await settlePendingFields(root)
        inFlight.current = false
        setSaving(false)
        if (refused) {
          revealRefusedField(refused)
          return false
        }
        // isDirty hears about what just arrived only after the next render
        handedOver = !isDeepEqual(
          form.getValues(),
          form.formState.defaultValues
        )
      }
      // A create form has no token yet, and may be saved untouched
      if (!form.formState.isDirty && !handedOver && token.current !== null) {
        // Only for the button and Enter: ⌘S reaches every form on the page at once
        if (event) toast({ title: 'Chưa có thay đổi nào để lưu' })
        return true
      }
      let saved = false
      await form.handleSubmit(
        async (value) => {
          saved = await send(value, token.current)
        },
        (errors: FieldErrors<TInput>) => revealFirstError(flattenErrors(errors))
      )(event)
      return saved
    },
    [form, revealFirstError, revealRefusedField, send]
  )

  const submit = useCallback(
    async (event?: BaseSyntheticEvent) => {
      event?.preventDefault()
      event?.stopPropagation()
      // Enter that only confirmed a Telex syllable: Safari fires submit anyway
      const justComposed =
        composing.current || performance.now() - composingEnterAt.current < 80
      if (event && justComposed) return
      await validateAndSave(event)
    },
    [validateAndSave]
  )

  /** Lets go of what fields hold apart from the form, which a form.reset() cannot reach */
  const discardPending = useCallback(() => {
    discardPendingFields(barAnchor.current?.closest('form') ?? null)
    setFieldRefused(false)
  }, [])

  /** Back to the last saved values */
  const reset = useCallback(() => {
    form.reset()
    discardPending()
    setRequestError(null)
    setConflict(null)
    draft.clear()
  }, [discardPending, draft, form])

  useDirtyGuard(dirty, { onSave: () => validateAndSave(), onDiscard: reset })

  // RHF re-checks only the field typed in, so `title` (one language required) would
  // keep its error after `title.vi` is filled. Re-check the whole top-level field.
  useEffect(() => {
    return form.subscribe({
      formState: { values: true },
      callback: ({ name }) => {
        if (!name?.includes('.') || !form.formState.isSubmitted) return
        void form.trigger(name.split('.')[0] as Path<TInput>)
      },
    })
  }, [form])

  // New values from the server: taken when the form is clean. Over unsaved work the
  // old token stays, so that saving reports the conflict rather than losing either.
  useEffect(() => {
    if (updatedAt === token.current) return
    if (form.formState.isDirty) return
    token.current = updatedAt
    form.reset(latest.current.initial as DefaultValues<TInput>)
  }, [form, updatedAt])

  // 'Tải lại': the refresh has landed, so the props are as new as they get
  useEffect(() => {
    if (isRefreshing || !reloading.current) return
    reloading.current = false
    token.current = latest.current.updatedAt
    form.reset(latest.current.initial as DefaultValues<TInput>)
    discardPending()
    setConflict(null)
    setRequestError(null)
    draft.clear()
  }, [discardPending, draft, form, isRefreshing])

  // ⌘S / Ctrl+S, and the Enter of an IME
  useEffect(() => {
    /** Keyboard rules for the whole page while this form is mounted */
    const onKeyDown = (event: KeyboardEvent) => {
      if (isComposingEnter(event)) {
        composingEnterAt.current = performance.now()
        if (event.target instanceof HTMLInputElement) event.preventDefault()
        return
      }
      if (!isSaveShortcut(event)) return
      event.preventDefault()
      if (event.isComposing) return
      // A dialog has the user's attention, and may have its own idea of Enter
      if (!modalIsOpen()) void validateAndSave()
    }
    /** Composition started */
    const onStart = () => {
      composing.current = true
    }
    /** Composition ended; the Enter that ended it may still be on its way */
    const onEnd = () => {
      composing.current = false
    }
    document.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('compositionstart', onStart, true)
    document.addEventListener('compositionend', onEnd, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('compositionstart', onStart, true)
      document.removeEventListener('compositionend', onEnd, true)
    }
  }, [validateAndSave])

  /** 'Tải lại': drops local edits and takes what is on the server now */
  const reload = () => {
    reloading.current = true
    startRefresh(() => router.refresh())
  }

  /** 'Ghi đè': saves the same values against the version the conflict reported */
  const overwrite = async () => {
    if (conflict && conflict.updatedAt !== null) {
      await send(conflict.value, conflict.updatedAt)
    }
  }

  const conflictState: ConflictState | null = conflict
    ? {
        message: conflict.message,
        updatedAt: conflict.updatedAt,
        updatedBy: conflict.updatedBy,
        canOverwrite: conflict.updatedAt !== null,
        reloading: isRefreshing,
        overwriting: saving,
        reload,
        overwrite,
        dismiss: () => setConflict(null),
      }
    : null

  const stored = draft.draft

  return {
    form,
    submit,
    saving,
    dirty,
    savedAt,
    reset,
    activeTab,
    setActiveTab,
    tabErrors,
    errorSummary,
    conflict: conflictState,
    saveBar: {
      dirty,
      saving,
      errorSummary,
      onSave: () => void validateAndSave(),
      onUndo: reset,
      conflict: conflictState,
      anchorRef: barAnchor,
      draft: stored
        ? {
            savedAt: stored.savedAt,
            stale:
              stored.baseUpdatedAt !== undefined &&
              stored.baseUpdatedAt !== updatedAt,
            onRestore: () => {
              form.reset(
                {
                  ...initial,
                  ...(stored.value as Partial<TInput>),
                } as DefaultValues<TInput>,
                { keepDefaultValues: true }
              )
              discardPending()
              draft.dismiss()
            },
            onDiscard: draft.clear,
          }
        : null,
    },
  }
}
