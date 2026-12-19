'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useFormContext } from 'react-hook-form'
import { z } from 'zod'
import { ExpiryBadge } from '~/components/admin/projects/expiry-badge'
import {
  adminFetch,
  Button,
  Field,
  FormDialog,
  FormSection,
  formatExact,
  Input,
  TextField,
  useFieldError,
} from '~/components/admin/ui'
import { APPLE_SECRET_DEFAULT_DAYS, addDays, formatDay } from '~/lib/apple'
import { APPLE_SECRET_MAX_DAYS, APPLE_SIGN_IN } from '~/lib/connectors'
import { isCalendarDate } from '~/lib/links'
import type { Connector } from '~/server/repositories/connectors'

const pad = (value: number) => String(value).padStart(2, '0')

/** The calendar day it is here, where the person is */
function today(): string {
  const now = new Date()
  return [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join(
    '-'
  )
}

const day = z
  .string()
  .min(1, 'Hãy chọn ngày')
  .refine(isCalendarDate, 'Ngày này không có trên lịch')

const renewalSchema = z
  .object({
    servicesId: z.string().trim().min(1, 'Hãy nhập Services ID'),
    issuedOn: day,
    expiresOn: day,
    keyId: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^(?:[A-Z0-9]{10})?$/, 'Gồm đúng 10 ký tự chữ hoặc số'),
  })
  .superRefine(({ issuedOn, expiresOn }, context) => {
    if (!isCalendarDate(issuedOn) || !isCalendarDate(expiresOn)) return
    const last = addDays(issuedOn, APPLE_SECRET_MAX_DAYS)
    if (expiresOn <= issuedOn || expiresOn > last) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expiresOn'],
        message: `Ngày hết hạn phải sau ngày tạo, và không quá ${formatDay(
          last
        )}`,
      })
    }
  })

/** The issue day, which moves the expiry along until someone sets that themselves */
function DayFields() {
  const { register, setValue, formState } = useFormContext()
  const issuedError = useFieldError('issuedOn')
  const expiresError = useFieldError('expiresOn')
  const isExpirySet = Boolean(formState.dirtyFields.expiresOn)
  return (
    <div className='grid items-start gap-5 sm:grid-cols-2'>
      <Field label='Ngày tạo' required error={issuedError}>
        <Input
          type='date'
          max={today()}
          {...register('issuedOn', {
            onChange: (event: { target: { value: string } }) => {
              if (isExpirySet) return
              setValue(
                'expiresOn',
                addDays(event.target.value, APPLE_SECRET_DEFAULT_DAYS)
              )
            },
          })}
        />
      </Field>
      <Field
        label='Ngày hết hạn'
        required
        error={expiresError}
        help={`Công cụ của Supabase tạo secret dùng ${APPLE_SECRET_DEFAULT_DAYS} ngày.`}
      >
        <Input type='date' {...register('expiresOn')} />
      </Field>
    </div>
  )
}

/**
 * When the client secret runs out, and the button that records a new one. It asks for
 * dates and ids only: there is no box a secret could be pasted into.
 */
export function AppleSecret({
  connector,
  servicesId,
  path,
  canManage,
}: {
  connector: Connector | null
  /** To start from, when none is recorded yet */
  servicesId: string | null
  /** `/projects/<slug>/connectors`, for adminFetch */
  path: string
  canManage: boolean
}) {
  const router = useRouter()
  const [session, setSession] = useState(0)
  const [open, setOpen] = useState(false)
  const keyId = connector?.config.keyId
  const issuedOn = connector?.config.issuedOn
  const start = today()

  return (
    <FormSection
      title='Hạn của client secret'
      description='Trang Tổng quan nhắc trước 30 ngày. Chỉ ghi ngày và mã, không ghi secret.'
      aside={
        canManage && (
          <Button
            variant='primary'
            onClick={() => {
              setSession(session + 1)
              setOpen(true)
            }}
          >
            Đã tạo lại secret
          </Button>
        )
      }
    >
      {connector?.expiresAt ? (
        <div className='flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] leading-5'>
          <span className='font-medium' suppressHydrationWarning>
            Hết hạn {formatExact(new Date(connector.expiresAt)).split(', ')[1]}
          </span>
          <ExpiryBadge expiresAt={connector.expiresAt} />
          <span className='text-[13px] text-muted-foreground'>
            {[
              issuedOn && `Tạo ngày ${formatDay(issuedOn)}`,
              keyId && `Key ID ${keyId}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
      ) : (
        <p className='adm-help'>
          Chưa ghi lần nào. Sau khi tạo secret, hoặc nếu đang có secret còn hạn,
          hãy ghi lại để được nhắc.
        </p>
      )}
      <FormDialog
        key={session}
        open={open}
        onClose={() => setOpen(false)}
        title='Ghi lại client secret mới'
        description='Không dán secret hay nội dung tệp .p8 vào đây. Trang quản trị chỉ cần biết khi nào nó hết hạn.'
        confirmLabel='Ghi lại'
        schema={renewalSchema}
        initial={{
          servicesId: connector?.config.servicesId ?? servicesId ?? '',
          issuedOn: start,
          expiresOn: addDays(start, APPLE_SECRET_DEFAULT_DAYS),
          keyId: keyId ?? '',
        }}
        savedToast='Đã ghi lại hạn mới'
        run={(value) => {
          const body = {
            type: APPLE_SIGN_IN,
            name: connector?.name ?? 'Sign in with Apple',
            environmentId: connector?.environmentId ?? null,
            config: {
              ...connector?.config,
              servicesId: value.servicesId,
              keyId: value.keyId || null,
              issuedOn: value.issuedOn,
            },
            // The whole of the last day counts, as it does for other connections
            expiresAt: new Date(`${value.expiresOn}T23:59:59`).toISOString(),
          }
          return connector
            ? adminFetch(`${path}/${connector.id}`, {
                method: 'PATCH',
                body: { ...body, expectedUpdatedAt: connector.updatedAt },
              })
            : adminFetch(path, { method: 'POST', body })
        }}
        onDone={() => {
          setOpen(false)
          router.refresh()
        }}
      >
        <DayFields />
        <TextField
          name='keyId'
          label='Key ID'
          autoComplete='off'
          placeholder='ABCDE12345'
          help='10 ký tự trong tên tệp AuthKey_XXXXXXXXXX.p8.'
        />
        <TextField
          name='servicesId'
          label='Services ID'
          required
          autoComplete='off'
        />
      </FormDialog>
    </FormSection>
  )
}
