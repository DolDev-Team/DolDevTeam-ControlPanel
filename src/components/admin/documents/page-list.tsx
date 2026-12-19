'use client'

import { MoreHorizontal, Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { useFormContext, useWatch } from 'react-hook-form'
import { StoredImage } from '~/components/admin/media/stored-image'
import {
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
  FormSection,
  IconButton,
  Menu,
  SortableList,
  useFieldError,
  writeListValue,
} from '~/components/admin/ui'
import { emptyContent, itemTitle } from '~/lib/content-fields'
import type { ContentField, ContentObject } from '~/lib/content-fields'
import { dropReferences } from './content-view'
import type { PageList } from './content-view'

/** 32 random hex digits. `crypto.randomUUID` is missing on a plain http address */
function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    ''
  )
}

/**
 * The rows of a list whose items have a page each: their order, adding and deleting.
 * Like everything else in a document, what happens here is kept once the draft is saved.
 */
export function PageListSection({
  title,
  description,
  field,
  fields,
  live,
  errorsOf,
  onOpen,
  disabled,
}: {
  title: string
  description?: string
  field: PageList
  /** The fields at the top of the document, which may refer to these rows */
  fields: ContentField[]
  /** The rows as they are published now */
  live: ContentObject[]
  errorsOf: (index: number) => number
  onOpen: (index: number) => void
  disabled: boolean
}) {
  const form = useFormContext()
  const items = useWatch({ name: field.key }) as ContentObject[]
  const error = useFieldError(field.key)
  const addRef = useRef<HTMLButtonElement>(null)
  const [deleting, setDeleting] = useState<ContentObject | null>(null)
  const [ask, setAsk] = useState(false)

  const nameOf = (item: ContentObject) =>
    itemTitle(field, item, items.indexOf(item))
  const noun = field.itemLabel.toLocaleLowerCase('vi')
  const atMax = field.max !== undefined && items.length >= field.max

  /** Errors point at positions, so they are worked out again */
  const write = (next: ContentObject[]) => {
    writeListValue(form, field.key, next)
    form.clearErrors(field.key)
    if (form.formState.isSubmitted) void form.trigger(field.key)
  }

  const add = () => {
    const item: ContentObject = {
      id: newId(),
      ...structuredClone(emptyContent(field.of) as ContentObject),
      ...structuredClone(field.pages.initial ?? {}),
    }
    write([...items, item])
    onOpen(items.length)
  }

  const remove = (item: ContentObject) => {
    const cut = dropReferences(fields, form.getValues(), field.key, item.id)
    for (const { path, next } of cut) writeListValue(form, path, next)
    write(items.filter(({ id }) => id !== item.id))
  }

  const published = live.find(({ id }) => id === deleting?.id)
  const lock = published ? field.pages.lock?.(published) ?? null : null
  const deletingName = deleting ? nameOf(deleting) : ''

  return (
    <>
      <FormSection
        title={title}
        description={description}
        aside={
          !disabled && (
            <Button ref={addRef} size='sm' disabled={atMax} onClick={add}>
              <Plus aria-hidden strokeWidth={1.75} />
              Thêm {noun}
            </Button>
          )
        }
      >
        <div data-field={field.key} tabIndex={-1} className='outline-none'>
          {error && (
            <p role='alert' className='adm-error mb-3'>
              {error}
            </p>
          )}
          {items.length === 0 && (
            <p className='adm-help'>Chưa có {noun} nào.</p>
          )}
          <SortableList
            aria-label={field.label}
            items={items}
            getId={(item) => String(item.id)}
            getLabel={nameOf}
            disabled={disabled}
            onReorder={(ids) =>
              write(
                ids.map(
                  (id) => items.find((item) => item.id === id) as ContentObject
                )
              )
            }
            renderItem={(item, handle, index) => {
              const { image, badges = [] } = field.pages.summary?.(item) ?? {}
              const name = nameOf(item)
              const errors = errorsOf(index)
              return (
                <div className='adm-page-row'>
                  {!disabled && handle}
                  {image !== undefined && (
                    <StoredImage
                      url={image}
                      className='h-10 w-10 rounded-[8px]'
                    />
                  )}
                  <button
                    type='button'
                    data-open
                    onClick={() => onOpen(index)}
                    className='adm-page-row-open'
                  >
                    {name}
                  </button>
                  <span className='flex flex-wrap items-center gap-1.5'>
                    {errors > 0 && <Badge tone='danger'>{errors} lỗi</Badge>}
                    {badges.map(({ label, tone }) => (
                      <Badge key={label} tone={tone}>
                        {label}
                      </Badge>
                    ))}
                  </span>
                  <Menu
                    trigger={
                      <IconButton size='sm' label={`Thao tác với ${name}`}>
                        <MoreHorizontal aria-hidden strokeWidth={1.75} />
                      </IconButton>
                    }
                    items={[
                      {
                        label: disabled ? 'Xem' : 'Sửa',
                        onSelect: () => onOpen(index),
                      },
                      ...(disabled
                        ? []
                        : ([
                            'separator',
                            {
                              label: `Xoá ${noun}`,
                              tone: 'danger',
                              onSelect: () => {
                                setDeleting(item)
                                setAsk(true)
                              },
                            },
                          ] as const)),
                    ]}
                  />
                </div>
              )
            }}
          />
        </div>
      </FormSection>
      {lock === null ? (
        <ConfirmDialog
          open={ask}
          onOpenChange={setAsk}
          title={`Xoá ${deletingName}?`}
          description='Mục này rời khỏi bản nháp. Bản đang chạy không đổi cho đến khi bạn lưu rồi xuất bản.'
          confirmLabel={`Xoá ${noun}`}
          tone='danger'
          onConfirm={() => {
            if (deleting) remove(deleting)
            // The row that opened the dialog is gone by the time it closes
            window.setTimeout(() => addRef.current?.focus(), 280)
          }}
        />
      ) : (
        <Dialog
          open={ask}
          onOpenChange={setAsk}
          size='sm'
          title={`Không xoá được ${deletingName}`}
          description={lock.charAt(0).toLocaleUpperCase('vi') + lock.slice(1)}
          footer={<Button onClick={() => setAsk(false)}>Đóng</Button>}
        />
      )}
    </>
  )
}
