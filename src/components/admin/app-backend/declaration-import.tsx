'use client'

import { Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useFormState } from 'react-hook-form'
import {
  adminFetch,
  Button,
  Card,
  Checkbox,
  Dialog,
  errorMessage,
  Field,
  Menu,
  Textarea,
  toast,
} from '~/components/admin/ui'
import { cleanRows, mergeRows, parseRows } from '~/lib/declarations'
import type { ContentObject } from '~/lib/content-fields'
import { findDocument } from '~/modules/registry'
import type { DocumentDef } from '~/modules/types'
import type { DocumentState } from '~/server/repositories/documents'

export interface DeclarationTemplate {
  id: string
  label: string
  description: string
  rows: ContentObject[]
}

export interface DeclarationImportProps {
  moduleId: string
  documentKey: string
  /** The list of the document that rows go into */
  listKey: string
  /** The text that tells two rows apart: a table's name, a configuration's code */
  nameKey: string
  /** What a row is called in a sentence: 'bảng' */
  noun: string
  /** `…/env/<env>`, for adminFetch */
  api: string
  templates: DeclarationTemplate[]
  /** Answers `{ tables: [...] }`, read from the app itself. null: nothing to read */
  readPath: string | null
}

interface Offer {
  title: string
  description: string
  rows: ContentObject[]
}

const textOf = (value: unknown) => (typeof value === 'string' ? value : '')

/** Which of some rows to add. The ones already declared cannot be picked again */
function PickDialog({
  open,
  onClose,
  offer,
  nameKey,
  taken,
  onPick,
}: {
  open: boolean
  onClose: () => void
  offer: Offer
  nameKey: string
  taken: string[]
  onPick: (rows: ContentObject[]) => Promise<void>
}) {
  const isTaken = (row: ContentObject) => taken.includes(textOf(row[nameKey]))
  const available = offer.rows.flatMap((row, index) =>
    isTaken(row) ? [] : [index]
  )
  // The only one there is needs no picking
  const [picked, setPicked] = useState<number[]>(
    available.length === 1 ? available : []
  )
  const [saving, setSaving] = useState(false)
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !saving) onClose()
      }}
      size='lg'
      title={offer.title}
      description={offer.description}
      footer={
        <>
          <Button variant='ghost' onClick={onClose} disabled={saving}>
            Huỷ
          </Button>
          <Button
            variant='primary'
            loading={saving}
            disabled={picked.length === 0}
            onClick={() => {
              setSaving(true)
              void onPick(picked.map((index) => offer.rows[index])).finally(
                () => setSaving(false)
              )
            }}
          >
            Thêm {picked.length > 0 ? picked.length : ''} vào bản nháp
          </Button>
        </>
      }
    >
      <div className='grid gap-3'>
        {available.length > 1 && (
          <Button
            size='sm'
            className='justify-self-start'
            onClick={() =>
              setPicked(picked.length === available.length ? [] : available)
            }
          >
            {picked.length === available.length
              ? 'Bỏ chọn tất cả'
              : 'Chọn tất cả'}
          </Button>
        )}
        {offer.rows.map((row, index) => (
          <Checkbox
            key={`${textOf(row[nameKey])}-${index}`}
            checked={isTaken(row) || picked.includes(index)}
            disabled={isTaken(row) || saving}
            onCheckedChange={(next) =>
              setPicked(
                next
                  ? [...picked, index]
                  : picked.filter((other) => other !== index)
              )
            }
            label={textOf(row.label) || textOf(row[nameKey])}
            help={
              isTaken(row)
                ? `${textOf(row[nameKey])} · Đã khai báo`
                : [textOf(row[nameKey]), textOf(row.description)]
                    .filter(Boolean)
                    .join(' · ')
            }
          />
        ))}
      </div>
    </Dialog>
  )
}

function PasteDialog({
  open,
  onClose,
  noun,
  listKey,
  onRead,
}: {
  open: boolean
  onClose: () => void
  noun: string
  listKey: string
  onRead: (rows: ContentObject[]) => void
}) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string>()
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      size='lg'
      title='Dán khai báo'
      description={`JSON chép từ project khác bằng “Sao chép khai báo”. Bạn chọn ${noun} nào được thêm ở bước sau.`}
      footer={
        <>
          <Button variant='ghost' onClick={onClose}>
            Huỷ
          </Button>
          <Button
            variant='primary'
            onClick={() => {
              const rows = parseRows(text, listKey)
              if (rows) onRead(rows)
              else setError(`Không đọc được ${noun} nào trong nội dung này`)
            }}
          >
            Đọc nội dung
          </Button>
        </>
      }
    >
      <Field label='JSON' error={error} required>
        <Textarea
          rows={10}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setError(undefined)
          }}
        />
      </Field>
    </Dialog>
  )
}

/**
 * Starts a declaration from something that exists: a template, the app's own database,
 * or another project. Rows are added to the draft, which is read, changed and published
 * like any other. It sits in the form of that draft, so it can wait for unsaved edits:
 * they and the new rows would otherwise write over each other.
 */
export function DeclarationImport({
  moduleId,
  documentKey,
  listKey,
  nameKey,
  noun,
  api,
  templates,
  readPath,
}: DeclarationImportProps) {
  const router = useRouter()
  const { isDirty } = useFormState()
  const path = `${api}/documents/${moduleId}/${documentKey}`
  const definition = findDocument(moduleId, documentKey) as DocumentDef
  const [busy, setBusy] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [offer, setOffer] = useState<{
    session: number
    open: boolean
    taken: string[]
    value: Offer
  } | null>(null)

  const readDraft = async () => {
    const state = await adminFetch<DocumentState>(path)
    const draft = definition.read(state.draft) as ContentObject
    return { state, rows: (draft[listKey] ?? []) as ContentObject[] }
  }

  /** Runs one step, and says so when it fails: nothing here has a form to show it in */
  const attempt = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
    } catch (error) {
      toast({
        title: 'Chưa làm được',
        description: errorMessage(error),
        tone: 'danger',
      })
    } finally {
      setBusy(false)
    }
  }

  const propose = (value: Offer) =>
    attempt(async () => {
      const { rows } = await readDraft()
      setOffer({
        session: (offer?.session ?? 0) + 1,
        open: true,
        taken: rows.map((row) => textOf(row[nameKey])),
        value,
      })
    })

  const add = (picked: ContentObject[]) =>
    attempt(async () => {
      // Read again: the draft may have changed while the list was open
      const { state, rows } = await readDraft()
      const merged = mergeRows(rows, picked, nameKey, () => crypto.randomUUID())
      await adminFetch(path, {
        method: 'PUT',
        body: {
          value: definition.read({ [listKey]: merged }),
          expectedUpdatedAt: state.updatedAt,
        },
      })
      setOffer((current) => current && { ...current, open: false })
      toast({
        title: `Đã thêm ${picked.length} ${noun} vào bản nháp`,
        description: 'Xem lại rồi xuất bản để bắt đầu dùng.',
        tone: 'success',
      })
      router.refresh()
    })

  const copy = () =>
    attempt(async () => {
      const { rows } = await readDraft()
      await navigator.clipboard.writeText(
        JSON.stringify({ [listKey]: cleanRows(rows) }, null, 2)
      )
      toast({ title: 'Đã sao chép khai báo', tone: 'success' })
    })

  return (
    <Card className='mb-6'>
      <div className='flex flex-wrap items-center gap-3'>
        <p className='adm-help min-w-0 flex-1 basis-60'>
          {isDirty
            ? 'Lưu hoặc hoàn tác thay đổi trước, rồi mới lấy thêm khai báo được.'
            : `Không cần gõ từng ô: lấy khai báo từ mẫu${
                readPath ? ', từ Supabase của app' : ''
              } hoặc từ project khác, rồi sửa lại.`}
        </p>
        <Menu
          trigger={
            <Button loading={busy} keepLabel disabled={isDirty}>
              <Plus aria-hidden strokeWidth={1.75} />
              Lấy khai báo
            </Button>
          }
          items={[
            ...(readPath
              ? [
                  {
                    label: 'Đọc từ Supabase của app',
                    onSelect: () =>
                      void attempt(async () => {
                        const { tables } = await adminFetch<{
                          tables: ContentObject[]
                        }>(readPath)
                        await propose({
                          title: 'Bảng trong cơ sở dữ liệu của app',
                          description:
                            'Chọn bảng cần dùng. Bảng thêm từ đây bắt đầu ở chế độ chỉ xem: bạn đặt tên, ẩn cột và mở quyền sửa sau.',
                          rows: tables,
                        })
                      }),
                  },
                ]
              : []),
            ...templates.map(({ label, description, rows }) => ({
              label: `Mẫu ${label}`,
              onSelect: () =>
                void propose({ title: `Mẫu ${label}`, description, rows }),
            })),
            { label: 'Dán khai báo', onSelect: () => setPasting(true) },
            'separator',
            { label: 'Sao chép khai báo', onSelect: () => void copy() },
          ]}
        />
      </div>
      <PasteDialog
        key={pasting ? 'open' : 'closed'}
        open={pasting}
        onClose={() => setPasting(false)}
        noun={noun}
        listKey={listKey}
        onRead={(rows) => {
          setPasting(false)
          void propose({
            title: 'Khai báo vừa dán',
            description: `Chọn ${noun} cần thêm vào bản nháp.`,
            rows,
          })
        }}
      />
      {offer && (
        <PickDialog
          key={offer.session}
          open={offer.open}
          onClose={() => setOffer({ ...offer, open: false })}
          offer={offer.value}
          nameKey={nameKey}
          taken={offer.taken}
          onPick={add}
        />
      )}
    </Card>
  )
}
