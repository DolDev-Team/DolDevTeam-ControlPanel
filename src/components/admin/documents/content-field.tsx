'use client'

import { Check, Copy } from 'lucide-react'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useController, useFormContext, useWatch } from 'react-hook-form'
import { ImageField } from '~/components/admin/media/image-field'
import { useMedia } from '~/components/admin/media/media-context'
import { StoredImage } from '~/components/admin/media/stored-image'
import {
  Checkbox,
  Field,
  IconButton,
  Input,
  LocalizedField,
  RepeatableField,
  Select,
  TextareaField,
  TitleMarkupHint,
  TitlePreview,
  initialFieldValue,
  toast,
  useFieldError,
} from '~/components/admin/ui'
import { emptyContent, itemTitle } from '~/lib/content-fields'
import type {
  BooleanContent,
  ChoicesContent,
  ContentField,
  ContentObject,
  LinksContent,
  ListContent,
  LocalizedContent,
  ReferencesContent,
  SelectContent,
  TextContent,
} from '~/lib/content-fields'
import { DateTimeInput } from './config-field'

export interface ContentScopeValue {
  /** The fields at the top of the document, where references find their list */
  fields: ContentField[]
  /** The row being edited, as it is published now. Set inside a list with pages */
  live?: ContentObject
}

const ContentScope = createContext<ContentScopeValue>({ fields: [] })

export const ContentScopeProvider = ContentScope.Provider

interface InputProps<T extends ContentField> {
  field: T
  name: string
  /** Inside a row that is one value: the row's own heading names it */
  labelHidden: boolean
}

/** A line of text does not get easier to read by being as wide as the page */
function Narrow({ children }: { children: ReactNode }) {
  return <div className='max-w-[560px]'>{children}</div>
}

/** Select refuses an empty value, and '' is what nothing chosen stores */
const NONE = '~'

function TextInput({ field, name, labelHidden }: InputProps<TextContent>) {
  const { live } = useContext(ContentScope)
  const { register, getValues } = useFormContext()
  const error = useFieldError(name)
  const reason = live && field.lock?.(live)
  if (field.multiline) {
    return (
      <TextareaField
        name={name}
        label={field.label}
        help={field.help}
        required={field.required}
        placeholder={field.placeholder}
      />
    )
  }
  if (field.format === 'datetime') {
    return (
      <Narrow>
        <Field
          label={field.label}
          labelHidden={labelHidden}
          help={reason ?? field.help}
          error={error}
          required={field.required}
        >
          <DateTimeInput name={name} empty='' disabled={Boolean(reason)} />
        </Field>
      </Narrow>
    )
  }
  return (
    <Narrow>
      <Field
        label={field.label}
        labelHidden={labelHidden}
        help={reason ?? field.help}
        error={error}
        required={field.required}
      >
        <Input
          type={field.format === 'date' ? 'date' : 'text'}
          inputMode={
            field.format === 'email' || field.format === 'url'
              ? field.format
              : field.format === 'percentage'
              ? 'numeric'
              : undefined
          }
          placeholder={field.placeholder}
          autoComplete='off'
          readOnly={Boolean(reason)}
          defaultValue={initialFieldValue(getValues(name))}
          {...register(name)}
        />
      </Field>
    </Narrow>
  )
}

/** Both languages of a title the way the website sets them */
function TitlePreviews({ name }: { name: string }) {
  const [vi, en]: unknown[] = useWatch({ name: [`${name}.vi`, `${name}.en`] })
  const texts = [vi, en].map((text) => (typeof text === 'string' ? text : ''))
  if (texts.every((text) => text.trim() === '')) return null
  return (
    <div className='grid gap-3 sm:grid-cols-2'>
      {texts.map((text, index) => (
        <div
          key={index}
          lang={index === 0 ? 'vi' : 'en'}
          className='min-w-0 rounded-[10px] bg-background px-3 py-2'
        >
          <TitlePreview value={text || texts[1 - index]} />
        </div>
      ))}
    </div>
  )
}

function LocalizedInput({
  field,
  name,
  labelHidden,
}: InputProps<LocalizedContent>) {
  return (
    <LocalizedField
      name={name}
      label={field.label}
      labelHidden={labelHidden}
      help={field.markup ? <TitleMarkupHint /> : field.help}
      multiline={field.multiline}
      required={field.required}
      below={field.markup ? <TitlePreviews name={name} /> : undefined}
    />
  )
}

function BooleanInput({ field, name }: InputProps<BooleanContent>) {
  const { field: control } = useController({ name })
  const error = useFieldError(name)
  return (
    <div data-field={name}>
      <Checkbox
        checked={control.value === true}
        onCheckedChange={control.onChange}
        label={field.label}
        help={field.help}
      />
      {error && <p className='adm-error mt-1'>{error}</p>}
    </div>
  )
}

function SelectInput({ field, name, labelHidden }: InputProps<SelectContent>) {
  const { field: control } = useController({ name })
  const error = useFieldError(name)
  const value = String(control.value ?? '')
  return (
    <Narrow>
      <Field
        label={field.label}
        labelHidden={labelHidden}
        help={field.help}
        error={error}
      >
        <div data-field={name}>
          <Select
            value={value === '' ? NONE : value}
            onValueChange={(next) =>
              control.onChange(next === NONE ? '' : next)
            }
            options={[
              ...(field.none === undefined
                ? []
                : [{ value: NONE, label: field.none }]),
              ...field.options.map((option) => ({
                value: option.value,
                label: option.label,
              })),
            ]}
          />
        </div>
      </Field>
    </Narrow>
  )
}

/** A set of boxes under one question, announced as one group */
function BoxGroup({
  name,
  label,
  help,
  children,
}: {
  name: string
  label: string
  help?: ReactNode
  children: ReactNode
}) {
  const error = useFieldError(name)
  return (
    <fieldset data-field={name} className='adm-field'>
      <legend className='adm-label mb-1.5'>{label}</legend>
      <div className='grid gap-x-6 gap-y-3 sm:grid-cols-2'>{children}</div>
      {help && <p className='adm-help'>{help}</p>}
      {error && <p className='adm-error'>{error}</p>}
    </fieldset>
  )
}

function ChoicesInput({ field, name }: InputProps<ChoicesContent>) {
  const { field: control } = useController({ name })
  const chosen = control.value as string[]
  return (
    <BoxGroup name={name} label={field.label} help={field.help}>
      {field.options.map(({ value, label, help }) => (
        <Checkbox
          key={value}
          label={label}
          help={help}
          checked={chosen.includes(value)}
          onCheckedChange={(checked) =>
            // In the order of the options, as the server stores them
            control.onChange(
              field.options
                .map((option) => option.value)
                .filter((option) =>
                  option === value ? checked : chosen.includes(option)
                )
            )
          }
        />
      ))}
    </BoxGroup>
  )
}

function ReferencesInput({ field, name }: InputProps<ReferencesContent>) {
  const { fields } = useContext(ContentScope)
  const { field: control } = useController({ name })
  const chosen = control.value as string[]
  const list = fields.find(
    (candidate): candidate is ListContent =>
      candidate.type === 'list' && candidate.key === field.to
  )
  const items = useWatch({ name: field.to }) as ContentObject[]
  if (!list) return null
  const names = new Map(
    items.map((item, index) => [item.id, itemTitle(list, item, index)])
  )
  const order = chosen.map((id) => names.get(id) ?? 'Mục không còn')
  return (
    <BoxGroup
      name={name}
      label={field.label}
      help={
        order.length > 0
          ? `${field.help ?? ''} ${order.join(', ')}.`
          : field.help
      }
    >
      {items.map((item, index) => {
        const id = String(item.id)
        const image = list.pages?.summary?.(item).image
        return (
          <Checkbox
            key={id}
            label={
              <span className='inline-flex items-center gap-2'>
                {image !== undefined && (
                  <StoredImage url={image} className='h-5 w-5 rounded-[4px]' />
                )}
                {itemTitle(list, item, index)}
              </span>
            }
            checked={chosen.includes(id)}
            onCheckedChange={(checked) =>
              control.onChange(
                checked
                  ? [...chosen, id]
                  : chosen.filter((other) => other !== id)
              )
            }
          />
        )
      })}
    </BoxGroup>
  )
}

const COPIED_MS = 2000

function CopyButton({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const Icon = copied ? Check : Copy
  return (
    <IconButton
      size='sm'
      label={copied ? 'Đã sao chép' : `Sao chép ${label}`}
      onClick={() => {
        navigator.clipboard.writeText(text).then(
          () => {
            setCopied(true)
            clearTimeout(timer.current)
            timer.current = setTimeout(() => setCopied(false), COPIED_MS)
          },
          () =>
            toast({
              title: 'Trình duyệt không cho sao chép tự động',
              description: 'Hãy chọn địa chỉ rồi sao chép bằng bàn phím.',
            })
        )
      }}
    >
      <Icon aria-hidden strokeWidth={1.75} />
    </IconButton>
  )
}

/** Addresses made from the values around them, to copy somewhere else */
function LinksView({ field, parent }: { field: LinksContent; parent: string }) {
  const { siteOrigin } = useMedia()
  const siblings = useWatch({ name: parent }) as ContentObject
  return (
    <div className='adm-field'>
      <span className='adm-label'>{field.label}</span>
      <ul className='grid gap-2'>
        {field.links(siblings).map(({ label, path }) => {
          const address = `${siteOrigin ?? ''}${path}`
          return (
            <li
              key={label}
              className='flex items-center gap-3 rounded-[10px] border border-border py-1.5 pl-3 pr-1.5'
            >
              <span className='min-w-0 flex-1 text-[13px] leading-5'>
                <span className='block text-muted-foreground'>{label}</span>
                <span className='block [overflow-wrap:anywhere]'>
                  {address}
                </span>
              </span>
              <CopyButton label={label} text={address} />
            </li>
          )
        })}
      </ul>
      {field.help && <p className='adm-help'>{field.help}</p>}
      {siteOrigin === null && (
        <p className='adm-help'>
          Kết nối website để thấy địa chỉ đầy đủ, có cả tên miền.
        </p>
      )}
    </div>
  )
}

function ListInput({ field, name }: InputProps<ListContent>) {
  return (
    <RepeatableField
      name={name}
      label={field.label}
      help={field.help}
      itemLabel={field.itemLabel}
      addLabel={`Thêm ${field.itemLabel.toLocaleLowerCase('vi')}`}
      newItem={() => structuredClone(emptyContent(field.of))}
      titleOf={
        field.titleKey
          ? (item, index) => itemTitle(field, item, index)
          : undefined
      }
      min={field.min}
      max={field.max}
      renderItem={(index) => (
        <ContentInput field={field.of} name={`${name}.${index}`} labelHidden />
      )}
    />
  )
}

/**
 * One field of structured content, drawn from its description. `name` is its path in
 * the form; for links, which hold nothing, that of the object around them. A list with
 * pages is drawn by the editor instead, as it takes the page.
 */
export function ContentInput({
  field,
  name,
  labelHidden = false,
}: {
  field: ContentField
  name: string
  labelHidden?: boolean
}) {
  const shared = { name, labelHidden }
  switch (field.type) {
    case 'text':
      return <TextInput field={field} {...shared} />
    case 'localized':
      return <LocalizedInput field={field} {...shared} />
    case 'image':
      return (
        <ImageField
          name={name}
          label={field.label}
          labelHidden={labelHidden}
          help={field.help}
          required={field.required}
          sized={field.sized}
        />
      )
    case 'boolean':
      return <BooleanInput field={field} {...shared} />
    case 'select':
      return <SelectInput field={field} {...shared} />
    case 'choices':
      return <ChoicesInput field={field} {...shared} />
    case 'references':
      return <ReferencesInput field={field} {...shared} />
    case 'links':
      return <LinksView field={field} parent={name} />
    case 'list':
      return <ListInput field={field} {...shared} />
    case 'group':
      return <ContentFields fields={field.fields} parent={name} />
  }
}

/** Fields of one object, under the path of that object: '' is the document itself */
export function ContentFields({
  fields,
  parent,
}: {
  fields: ContentField[]
  parent: string
}) {
  const pathOf = (key: string) => (parent === '' ? key : `${parent}.${key}`)
  return (
    <div className='grid gap-5'>
      {fields.map((field) =>
        field.type === 'links' ? (
          <ContentInput key={field.label} field={field} name={parent} />
        ) : (
          <ContentInput
            key={field.key}
            field={field}
            name={pathOf(field.key)}
          />
        )
      )}
    </div>
  )
}
