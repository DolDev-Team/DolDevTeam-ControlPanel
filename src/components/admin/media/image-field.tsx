'use client'

import { Upload, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import { useController } from 'react-hook-form'
import {
  Button,
  Field,
  Input,
  isComposingEnter,
  useFieldError,
} from '~/components/admin/ui'
import { trackPendingField } from '~/components/admin/ui/pending-fields'
import { isImageRef } from '~/lib/links'
import type { SizedImage } from '~/lib/content-fields'
import { LibraryDialog, useUpload } from './library-dialog'
import { imageSource, useMedia } from './media-context'
import { StoredImage } from './stored-image'
import { measureImage } from './upload'

export interface ImageFieldProps {
  name: string
  label: string
  labelHidden?: boolean
  help?: ReactNode
  required?: boolean
  layout?: 'stacked' | 'row'
  /** The form holds { url, width, height } instead of the address alone */
  sized?: boolean
}

const NO_IMAGE: SizedImage = { url: '', width: 0, height: 0 }

const UNREADABLE = 'Không đọc được ảnh từ địa chỉ này'
const BAD_ADDRESS = 'Địa chỉ phải bắt đầu bằng https:// hoặc /'
const NO_SITE =
  'Hãy kết nối website trước: chưa biết website ở đâu nên không đo được ảnh này'

/**
 * Chooses an image: from the library, by uploading, or by pasting an address. A pasted
 * one is loaded before the form takes it, so a typo is caught here rather than by
 * visitors, and a sized field always knows the size.
 */
export function ImageField({
  name,
  label,
  labelHidden,
  help,
  required,
  layout,
  sized = false,
}: ImageFieldProps) {
  const { siteOrigin, canUpload } = useMedia()
  const { field } = useController({ name })
  const urlError = useFieldError(`${name}.url`)
  const ownError = useFieldError(name)
  const error = ownError ?? urlError
  const value: SizedImage = sized
    ? (field.value as SizedImage)
    : { ...NO_IMAGE, url: String(field.value ?? '') }

  const [libraryOpen, setLibraryOpen] = useState(false)
  const [pasted, setPasted] = useState<string | null>(null)
  const [pasteError, setPasteError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  /** The check in progress. Its number tells a late answer that it is not wanted */
  const check = useRef<{ url: string; done: Promise<boolean> } | null>(null)
  const checks = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const letGo = () => {
    checks.current += 1
    check.current = null
    setChecking(false)
    setPasted(null)
    setPasteError(null)
  }
  const choose = (next: SizedImage) => {
    letGo()
    field.onChange(sized ? next : next.url)
  }
  const pick = ({ url, width, height }: SizedImage) =>
    choose({ url, width, height })
  const upload = useUpload(pick)

  const refuse = (message: string): Promise<boolean> => {
    setPasteError(message)
    return Promise.resolve(false)
  }

  /** Hands the typed address to the form. Answers whether the form has it now */
  const commit = (): Promise<boolean> => {
    if (pasted === null) return Promise.resolve(true)
    const url = pasted.trim()
    if (url === value.url || url === '') {
      if (url === '' && value.url !== '') choose(NO_IMAGE)
      else letGo()
      return Promise.resolve(true)
    }
    if (!isImageRef(url)) {
      return refuse(/^(\/|https?:\/\/)/i.test(url) ? UNREADABLE : BAD_ADDRESS)
    }
    const source = imageSource(url, siteOrigin)
    if (source === null) {
      if (sized) return refuse(NO_SITE)
      choose({ ...NO_IMAGE, url })
      return Promise.resolve(true)
    }
    if (check.current?.url === url) return check.current.done
    const run = checks.current + 1
    checks.current = run
    setChecking(true)
    setPasteError(null)
    const done = measureImage(source).then((size) => {
      if (checks.current !== run) return false
      if (!size) {
        check.current = null
        setChecking(false)
        return refuse(UNREADABLE)
      }
      choose({ url, ...size })
      return true
    })
    check.current = { url, done }
    return done
  }

  const latest = useRef({ commit, letGo })
  useEffect(() => {
    latest.current = { commit, letGo }
  })
  const holdsText = pasted !== null
  useEffect(() => {
    if (!holdsText) return undefined
    return trackPendingField({
      element: () => inputRef.current,
      commit: () => latest.current.commit(),
      discard: () => latest.current.letGo(),
    })
  }, [holdsText])

  /** Enter applies the address and never submits the form behind it */
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || isComposingEnter(event)) return
    event.preventDefault()
    void commit()
  }

  return (
    <Field
      label={label}
      labelHidden={labelHidden}
      help={help}
      error={pasteError ?? error}
      required={required}
      layout={layout}
    >
      <div
        data-field={name}
        className='flex flex-col gap-3 sm:flex-row sm:items-start'
      >
        <StoredImage
          url={value.url}
          className='h-24 w-32 rounded-[10px] bg-surface'
        />
        <div className='min-w-0 flex-1 space-y-2'>
          <div className='flex flex-wrap gap-2'>
            <Button size='sm' onClick={() => setLibraryOpen(true)}>
              Chọn từ thư viện
            </Button>
            {canUpload && (
              <Button
                size='sm'
                variant='ghost'
                loading={upload.isBusy}
                onClick={upload.open}
              >
                <Upload aria-hidden strokeWidth={1.75} />
                Tải ảnh lên
              </Button>
            )}
            {value.url !== '' && !required && (
              <Button
                size='sm'
                variant='ghost'
                onClick={() => choose(NO_IMAGE)}
              >
                <X aria-hidden strokeWidth={1.75} />
                Bỏ ảnh
              </Button>
            )}
          </div>
          {upload.element}
          <Input
            ref={inputRef}
            inputMode='url'
            autoComplete='off'
            placeholder='Hoặc dán địa chỉ ảnh'
            value={pasted ?? value.url}
            aria-busy={checking || undefined}
            onChange={(event) => {
              checks.current += 1
              check.current = null
              setChecking(false)
              setPasted(event.target.value)
              setPasteError(null)
            }}
            onBlur={() => void commit()}
            onKeyDown={onKeyDown}
          />
          {checking && <p className='adm-help'>Đang kiểm tra ảnh…</p>}
          {sized && value.width > 0 && (
            <p className='adm-help tabular-nums'>
              {value.width} × {value.height} px
            </p>
          )}
        </div>
      </div>
      <LibraryDialog
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        onPick={(item) => {
          setLibraryOpen(false)
          pick(item)
        }}
      />
    </Field>
  )
}
