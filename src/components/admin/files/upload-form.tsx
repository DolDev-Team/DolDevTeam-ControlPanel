'use client'

import { AlertCircle } from 'lucide-react'
import { useRef, useState } from 'react'
import { FormProvider, useForm } from 'react-hook-form'
import {
  Button,
  Field,
  FormSection,
  useFieldControl,
} from '~/components/admin/ui'
import { formatFileSize, newFileSchema } from '~/lib/files'
import type { FileDetails } from '~/lib/files'
import type { Platform } from '~/lib/platforms'
import { FileDetailsFields } from './file-details-fields'
import { useFileUpload } from './use-file-upload'
import type { UploadState } from './use-file-upload'

const NO_FILE = 'Hãy chọn tệp'
const DETAILS: (keyof FileDetails)[] = ['platform', 'version', 'note']

/** Checks a file the way the server will, so a refusal comes before any waiting */
function checkFile(file: File, details: FileDetails) {
  const { name, size, type } = file
  return newFileSchema.safeParse({ name, size, type, ...details })
}

/** The browser's own file box speaks the browser's language, so a button stands in */
function FileChooser({
  file,
  disabled,
  onChoose,
}: {
  file: File | null
  disabled: boolean
  onChoose: (file: File) => void
}) {
  const { id, describedBy } = useFieldControl({})
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className='flex min-w-0 flex-wrap items-center gap-3'>
      <Button
        disabled={disabled}
        aria-describedby={describedBy}
        onClick={() => input.current?.click()}
      >
        {file ? 'Chọn tệp khác' : 'Chọn tệp'}
      </Button>
      <input
        ref={input}
        id={id}
        type='file'
        hidden
        disabled={disabled}
        onChange={(event) => {
          const chosen = event.target.files?.[0]
          // Lets the same file be chosen again after it was changed on disk
          event.target.value = ''
          if (chosen) onChoose(chosen)
        }}
      />
      {file && (
        <span className='min-w-0 text-[14px] leading-5 [overflow-wrap:anywhere]'>
          {file.name} · {formatFileSize(file.size)}
        </span>
      )}
    </div>
  )
}

/** How far the upload is, or why it stopped */
function UploadStatus({ state, size }: { state: UploadState; size: number }) {
  if (state.phase === 'sending') {
    return (
      <div className='grid gap-2'>
        <div
          role='progressbar'
          aria-label='Đang tải tệp lên'
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={state.percent}
          className='h-1 w-full overflow-hidden rounded-full bg-accent'
        >
          <div
            className='h-full origin-left bg-brand'
            style={{ transform: `scaleX(${state.percent / 100})` }}
          />
        </div>
        <p className='adm-help tabular-nums'>
          Đã gửi {state.percent}% của {formatFileSize(size)}. Hãy giữ trang này
          mở cho tới khi xong.
        </p>
      </div>
    )
  }
  if (state.phase === 'finishing') {
    return (
      <p role='status' className='adm-help'>
        Đã gửi xong, đang thêm tệp vào kho…
      </p>
    )
  }
  if (state.phase === 'failed') {
    return (
      <p role='alert' className='adm-error'>
        <AlertCircle aria-hidden='true' />
        <span>{state.message}</span>
      </p>
    )
  }
  return null
}

/** Adds one file: chooses it, describes it, and shows it going up */
export function UploadForm({
  path,
  choices,
  onDone,
  onClose,
}: {
  /** `/projects/<slug>/files`, for adminFetch */
  path: string
  choices: (Platform | null)[]
  onDone: (name: string) => void
  onClose: () => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string>()
  const form = useForm<FileDetails>({
    defaultValues: { platform: choices[0] ?? null, version: null, note: null },
  })
  const { state, isBusy, start, finish, cancel } = useFileUpload(path, onDone)
  const canFinish = state.phase === 'failed' && state.canFinish

  const choose = (chosen: File) => {
    const nothing = { platform: null, version: null, note: null }
    setFile(chosen)
    setFileError(checkFile(chosen, nothing).error?.issues[0]?.message)
  }

  const submit = form.handleSubmit((details) => {
    if (!file) {
      setFileError(NO_FILE)
      return
    }
    const checked = checkFile(file, details)
    if (checked.success) {
      const { platform, version, note } = checked.data
      void start(file, { platform, version, note })
      return
    }
    for (const { path: at, message } of checked.error.issues) {
      const field = DETAILS.find((name) => name === at[0])
      if (field) form.setError(field, { message })
      else setFileError(message)
    }
  })

  return (
    <FormSection
      title='Tải tệp lên'
      description='Tệp đi thẳng từ trình duyệt tới Supabase Storage, và chỉ hiện trong kho khi đã tải xong.'
    >
      <FormProvider {...form}>
        <form
          noValidate
          className='grid gap-5'
          onSubmit={(event) => void submit(event)}
        >
          <Field
            label='Tệp'
            required
            error={fileError}
            help='Tối đa 2 GB, hoặc ít hơn nếu gói Supabase giới hạn. Không nhận HTML, SVG, XML và JavaScript.'
          >
            <FileChooser
              file={file}
              disabled={isBusy || canFinish}
              onChoose={choose}
            />
          </Field>
          <FileDetailsFields choices={choices} disabled={isBusy || canFinish} />
          <UploadStatus state={state} size={file?.size ?? 0} />
          <div className='flex flex-wrap justify-end gap-2'>
            {state.phase === 'sending' ? (
              <Button onClick={cancel}>Huỷ tải lên</Button>
            ) : (
              <Button variant='ghost' disabled={isBusy} onClick={onClose}>
                Đóng
              </Button>
            )}
            {canFinish ? (
              <Button variant='primary' onClick={() => void finish()}>
                Thêm vào kho lần nữa
              </Button>
            ) : (
              <Button type='submit' variant='primary' loading={isBusy}>
                {state.phase === 'failed' ? 'Tải lại' : 'Tải lên'}
              </Button>
            )}
          </div>
        </form>
      </FormProvider>
    </FormSection>
  )
}
