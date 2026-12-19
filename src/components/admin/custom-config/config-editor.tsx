'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import { FormProvider, useForm, useWatch } from 'react-hook-form'
import type { Resolver } from 'react-hook-form'
import { z } from 'zod'
import { ChangeList } from '~/components/admin/documents/change-list'
import {
  adminFetch,
  Badge,
  Button,
  FormDialog,
  FormSection,
  isDeepEqual,
  PageHeader,
  RelativeTime,
  SelectField,
  TextareaField,
  TextField,
  toast,
  useDialogState,
  useDirtyGuard,
} from '~/components/admin/ui'
import {
  CONFIG_NOTE_MAX,
  NO_CHOICE,
  absentBoxes,
  boxTextsSchema,
  diffConfig,
  matchConfig,
  openBoxes,
  toBoxTexts,
  variantsOf,
} from '~/lib/app-config'
import type {
  AppConfig,
  BoxTexts,
  ConfigBox,
  ConfigVersion,
} from '~/lib/app-config'
import { stepUpShape } from '~/lib/auth-schema'
import { viErrorMap } from '~/lib/schema'

export interface ConfigEditorProps {
  config: AppConfig
  /** Newest first. The first one is what the app uses now */
  versions: ConfigVersion[]
  /** `…/custom-config/<config>`, for adminFetch */
  path: string
  environment: string
  actorEmail: string
  canPublish: boolean
}

interface Form {
  sets: BoxTexts[]
}

const SWITCH = [
  { value: 'true', label: 'Bật' },
  { value: 'false', label: 'Tắt' },
]

function Box({
  box,
  name,
  disabled,
}: {
  box: ConfigBox
  name: string
  disabled: boolean
}) {
  const { kind, unit, emptyMeans, options } = box
  const label = unit ? `${box.label} (${unit})` : box.label
  const help =
    [
      box.help,
      emptyMeans && kind !== 'boolean' && kind !== 'select'
        ? `Để trống: ${emptyMeans.toLowerCase()}.`
        : '',
    ]
      .filter(Boolean)
      .join(' ') || undefined
  const props = { name, label, help, disabled, required: emptyMeans === '' }
  if (kind === 'boolean' || kind === 'select') {
    return (
      <SelectField
        {...props}
        placeholder='Chọn một giá trị'
        options={[
          ...(emptyMeans ? [{ value: NO_CHOICE, label: emptyMeans }] : []),
          ...(kind === 'boolean' ? SWITCH : options),
        ]}
      />
    )
  }
  return (
    <TextField
      {...props}
      placeholder={emptyMeans || undefined}
      autoComplete='off'
    />
  )
}

const publishSchema = z.object({
  ...stepUpShape,
  note: z.string().trim().max(CONFIG_NOTE_MAX),
})

/** What each past version changed, from the one before it */
function History({
  config,
  versions,
  canReuse,
  onReuse,
}: {
  config: AppConfig
  versions: ConfigVersion[]
  canReuse: boolean
  onReuse: (version: ConfigVersion) => void
}) {
  return (
    <FormSection
      title='Các phiên bản'
      description='Mỗi lần xuất bản thêm một phiên bản. Không phiên bản nào bị sửa hay xoá từ đây.'
    >
      <ol className='grid gap-3'>
        {versions.map((version, index) => {
          const changes = diffConfig(
            config,
            versions[index + 1]?.value,
            version.value
          )
          const isReadable = matchConfig(config, version.value) !== 'broken'
          return (
            <li
              key={version.version}
              className='rounded-[10px] border border-border p-4'
            >
              <div className='flex flex-wrap items-center justify-between gap-2'>
                <div className='flex flex-wrap items-center gap-2'>
                  <span className='text-[14px] font-medium leading-5'>
                    Phiên bản {version.version}
                  </span>
                  {index === 0 && <Badge tone='success'>App đang dùng</Badge>}
                  {!isReadable && (
                    <Badge tone='warning'>Không khớp khai báo</Badge>
                  )}
                </div>
                {canReuse && index > 0 && isReadable && (
                  <Button size='sm' onClick={() => onReuse(version)}>
                    Dùng lại giá trị
                  </Button>
                )}
              </div>
              {version.createdAt && (
                <p className='adm-help mt-1'>
                  <RelativeTime value={version.createdAt} />
                </p>
              )}
              {version.note && (
                <p className='mt-2 whitespace-pre-line text-[13px] leading-5 [overflow-wrap:anywhere]'>
                  {version.note}
                </p>
              )}
              {changes.length > 0 && (
                <details className='mt-2'>
                  <summary className='adm-link cursor-pointer text-[13px] leading-5'>
                    {changes.length} thay đổi
                  </summary>
                  <div className='mt-3'>
                    <ChangeList changes={changes} byPlatform={false} />
                  </div>
                </details>
              )}
            </li>
          )
        })}
      </ol>
    </FormSection>
  )
}

/**
 * Edits the newest version of a configuration and publishes the result as the next one.
 * Nothing is kept as a draft: what is typed goes out, with a password, or is gone.
 */
export function ConfigEditor({
  config,
  versions,
  path,
  environment,
  actorEmail,
  canPublish,
}: ConfigEditorProps) {
  const router = useRouter()
  const latest = versions[0] ?? null
  const live = latest ? latest.value : config.initial
  const match = matchConfig(config, live)
  const opened = useMemo(() => openBoxes(config, live), [config, live])
  const initial = useMemo<Form>(
    () => ({ sets: opened.map((set) => toBoxTexts(config, set)) }),
    [config, opened]
  )
  const schema = useMemo(
    () => z.object({ sets: boxTextsSchema(config, opened) }),
    [config, opened]
  )
  const form = useForm<Form, unknown, { sets: unknown }>({
    resolver: zodResolver(schema, {
      errorMap: viErrorMap,
    }) as unknown as Resolver<Form, unknown, { sets: unknown }>,
    defaultValues: initial,
  })
  const texts = useWatch({ control: form.control, name: 'sets' })
  const isDirty = !isDeepEqual(texts, initial.sets)
  // Boxes filled in for a version that lacks them are worth publishing as they are
  const canReview = canPublish && (isDirty || match === 'partial')
  const dialog = useDialogState<{ value: unknown }>()
  useDirtyGuard(isDirty, { onDiscard: () => form.reset(initial) })
  const [formKey, setFormKey] = useState(0)

  const review = form.handleSubmit(({ sets }) => dialog.show({ value: sets }))
  const next = dialog.state?.value.value
  const changes =
    next === undefined ? [] : diffConfig(config, latest?.value, next)

  return (
    <>
      <PageHeader
        title={config.label}
        description={config.description}
        status={
          latest ? (
            <Badge tone='success'>Phiên bản {latest.version}</Badge>
          ) : (
            <Badge>Chưa có phiên bản nào</Badge>
          )
        }
        actions={
          canPublish && (
            <>
              {isDirty && (
                <Button
                  variant='ghost'
                  onClick={() => {
                    form.reset(initial)
                    setFormKey(formKey + 1)
                  }}
                >
                  Hoàn tác
                </Button>
              )}
              <Button
                variant='primary'
                disabled={!canReview}
                onClick={() => void review()}
              >
                Xem lại và xuất bản
              </Button>
            </>
          )
        }
      />
      {!latest && (
        <p className='adm-help mb-4'>
          Bảng {config.table} chưa có dòng nào. Các ô đang hiện giá trị có sẵn
          trong app.
        </p>
      )}
      {match === 'partial' && (
        <p className='adm-help mb-4'>
          Phiên bản này chưa có ô{' '}
          {absentBoxes(config, live)
            .map(({ label }) => label)
            .join(', ')}
          . Form điền sẵn giá trị app đang dùng khi thiếu ô đó, và xuất bản sẽ
          ghi giá trị ấy vào phiên bản mới.
        </p>
      )}
      {match === 'extra' && (
        <p role='alert' className='adm-help mb-4 text-[color:var(--warn)]'>
          Phiên bản này có giá trị chưa được khai báo. Xuất bản từ đây sẽ bỏ các
          giá trị đó: hãy thêm ô còn thiếu vào khai báo trước.
        </p>
      )}
      {match === 'broken' && latest && (
        <p role='alert' className='adm-help mb-4 text-[color:var(--warn)]'>
          Phiên bản này không khớp với khai báo, nên vài ô đang trống. Xuất bản
          sẽ ghi lại đủ các ô, hãy điền chúng trước.
        </p>
      )}
      <FormProvider {...form}>
        <form
          key={formKey}
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (canReview) void review(event)
          }}
        >
          {variantsOf(config).map((variant, index) => (
            <FormSection
              key={variant.key || 'all'}
              title={variant.label || 'Giá trị'}
            >
              <div className='grid items-start gap-5 sm:grid-cols-2'>
                {config.boxes.map((box) => (
                  <Box
                    key={box.key}
                    box={box}
                    name={`sets.${index}.${box.key}`}
                    disabled={!canPublish}
                  />
                ))}
              </div>
            </FormSection>
          ))}
          {/* Enter in a box reviews; the button itself is at the top */}
          <button type='submit' hidden />
        </form>
      </FormProvider>
      {versions.length > 0 && (
        <div className='mt-6'>
          <History
            config={config}
            versions={versions}
            canReuse={canPublish}
            onReuse={(version) => {
              form.reset(
                {
                  sets: openBoxes(config, version.value).map((set) =>
                    toBoxTexts(config, set)
                  ),
                },
                { keepDefaultValues: true }
              )
              setFormKey(formKey + 1)
              toast({
                title: `Đã điền giá trị của phiên bản ${version.version}`,
                description: 'Chưa có gì được xuất bản.',
              })
              window.scrollTo({ top: 0 })
            }}
          />
        </div>
      )}
      {dialog.state && (
        <FormDialog
          key={dialog.state.session}
          open={dialog.state.open}
          onClose={dialog.hide}
          size='lg'
          title={`Xuất bản lên ${environment}?`}
          description='Thành phiên bản mới nhất trong cơ sở dữ liệu của app, và app dùng ở lần đọc kế tiếp.'
          confirmLabel='Xuất bản'
          confirmAs={actorEmail}
          schema={publishSchema}
          initial={{ note: '', currentPassword: '' }}
          savedToast={null}
          canConfirm={() => changes.length > 0 || match !== 'same'}
          run={(body) =>
            adminFetch<{ version: string }>(path, {
              method: 'POST',
              body: {
                ...body,
                value: next,
                expectedVersion: latest?.version ?? null,
              },
            })
          }
          onDone={({ version }) => {
            toast({
              title: `Đã xuất bản phiên bản ${version}`,
              tone: 'success',
            })
            dialog.hide()
            router.refresh()
          }}
        >
          {changes.length > 0 ? (
            <ChangeList changes={changes} byPlatform={false} />
          ) : (
            <p className='adm-help'>Các ô đã khai báo không đổi giá trị nào.</p>
          )}
          {config.noteColumn && (
            <TextareaField
              name='note'
              label='Ghi chú'
              help='Vì sao đổi. Ghi chú nằm cùng phiên bản trong cơ sở dữ liệu của app.'
              rows={2}
            />
          )}
        </FormDialog>
      )}
    </>
  )
}
