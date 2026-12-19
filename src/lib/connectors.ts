import { z } from 'zod'
import { isCalendarDate } from './links'
import { expectedUpdatedAt, httpUrl } from './schema'

/**
 * Services a project connects to. A type says which boxes the form has and which
 * one is the secret. A module that needs another service adds its type here.
 */

export interface ConnectorField {
  key: string
  label: string
  help?: string
  placeholder?: string
  type: 'url' | 'text' | 'date'
  required: boolean
  /** A shape of its own, with the sentence shown when it does not fit */
  pattern?: { test: RegExp; message: string }
}

export interface ConnectorType {
  id: string
  label: string
  description: string
  /** An example of a name people would recognise later */
  nameExample: string
  fields: ConnectorField[]
  /** null where nothing secret may be given to this panel at all */
  secret: { label: string; help: string; multiline: boolean } | null
  /** Whether the server can ask the service if the secret works */
  canTest: boolean
  /** How long the service lets one live, counted from the day in that field */
  lifetime?: { from: string; maxDays: number }
}

export const APPLE_SIGN_IN = 'apple-sign-in'
/** Apple refuses a client secret valid for longer than 6 months */
export const APPLE_SECRET_MAX_DAYS = 182

const APPLE_ID = {
  test: /^[A-Z0-9]{10}$/,
  message: 'Gồm đúng 10 ký tự chữ in hoa hoặc số',
}

export const CONNECTOR_TYPES: ConnectorType[] = [
  {
    id: 'website',
    label: 'Website',
    description:
      'Một website lấy nội dung từ đây. Được báo ngay khi có nội dung mới, và mở được bản xem trước.',
    nameExample: 'Website Dol Dev Team',
    fields: [
      {
        key: 'url',
        label: 'Địa chỉ website',
        help: 'Địa chỉ khách đang dùng, không phải địa chỉ sẽ chuyển hướng.',
        placeholder: 'https://example.com',
        type: 'url',
        required: true,
      },
    ],
    secret: {
      label: 'Khoá chung với website',
      help: 'Cùng giá trị với biến CONTENT_SECRET của website.',
      multiline: false,
    },
    canTest: true,
  },
  {
    id: 'supabase',
    label: 'Supabase của app',
    description:
      'Nơi app giữ người dùng và dữ liệu của nó. Dùng cho người dùng app, buộc đăng xuất và dữ liệu app.',
    nameExample: 'Supabase của Dol Share',
    fields: [
      {
        key: 'url',
        label: 'Project URL',
        help: 'Trong Supabase: Settings > Data API.',
        placeholder: 'https://abcd1234.supabase.co',
        type: 'url',
        required: true,
      },
    ],
    secret: {
      label: 'Secret key',
      help: 'Trong Supabase: Settings > API Keys > Secret key. Không dùng publishable key.',
      multiline: false,
    },
    canTest: true,
  },
  {
    id: APPLE_SIGN_IN,
    label: 'Sign in with Apple',
    description:
      'Ghi lại hạn của client secret đăng nhập Apple để được nhắc trước khi nó hết hạn. Secret và tệp .p8 không lưu ở đây.',
    nameExample: 'Sign in with Apple',
    fields: [
      {
        key: 'servicesId',
        label: 'Services ID',
        help: 'Mã tạo ở Apple Developer > Identifiers > Services IDs.',
        placeholder: 'com.example.app.signin',
        type: 'text',
        required: true,
        pattern: {
          test: /^[A-Za-z0-9][A-Za-z0-9.-]{2,154}$/,
          message: 'Chỉ gồm chữ, số, dấu chấm và dấu gạch ngang',
        },
      },
      {
        key: 'teamId',
        label: 'Team ID',
        placeholder: 'ABCDE12345',
        type: 'text',
        required: false,
        pattern: APPLE_ID,
      },
      {
        key: 'keyId',
        label: 'Key ID',
        help: 'Nằm trong tên tệp AuthKey_XXXXXXXXXX.p8.',
        placeholder: 'ABCDE12345',
        type: 'text',
        required: false,
        pattern: APPLE_ID,
      },
      {
        key: 'issuedOn',
        label: 'Ngày tạo secret',
        type: 'date',
        required: false,
      },
    ],
    secret: null,
    canTest: false,
    lifetime: { from: 'issuedOn', maxDays: APPLE_SECRET_MAX_DAYS },
  },
  {
    id: 'credential',
    label: 'Khoá hoặc chứng chỉ khác',
    description:
      'Giữ một khoá và nhắc trước khi nó hết hạn, như khoá .p8 của Apple hay chứng chỉ ký app.',
    nameExample: 'Khoá .p8 của Apple',
    fields: [
      {
        key: 'issuer',
        label: 'Nơi cấp',
        help: 'Để biết vào đâu khi cần gia hạn.',
        placeholder: 'Apple Developer',
        type: 'text',
        required: false,
      },
    ],
    secret: {
      label: 'Nội dung khoá',
      help: 'Có thể để trống nếu chỉ cần nhắc ngày hết hạn.',
      multiline: true,
    },
    canTest: false,
  },
]

export function connectorType(id: string): ConnectorType | undefined {
  return CONNECTOR_TYPES.find((type) => type.id === id)
}

const CONFIG_VALUE_MAX = 500
export const SECRET_MAX_LENGTH = 20_000

const shape = {
  name: z.string().trim().min(1, 'Hãy đặt tên cho kết nối').max(80),
  environmentId: z.string().min(1).max(128).nullable(),
  config: z.record(z.string().max(CONFIG_VALUE_MAX).nullable()),
  /** Absent or null keeps the stored one: the browser never has it to send back */
  secret: z.string().max(SECRET_MAX_LENGTH).nullish(),
  expiresAt: z.string().datetime().nullable(),
}

interface ConnectorValues {
  type: string
  config: Record<string, string | null>
  secret?: string | null
  expiresAt: string | null
}

const DAY_MS = 86_400_000

/** Checks the boxes of the chosen type; unknown keys are refused, not stored */
function checkConfig(
  { type: typeId, config, secret, expiresAt }: ConnectorValues,
  context: z.RefinementCtx
): void {
  const type = connectorType(typeId)
  if (!type) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['type'],
      message: 'Loại kết nối này không có',
    })
    return
  }
  const known = new Map(type.fields.map((field) => [field.key, field]))
  for (const key of Object.keys(config)) {
    if (!known.has(key)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['config', key],
        message: 'Có trường không được phép',
      })
    }
  }
  for (const field of type.fields) {
    const value = config[field.key]?.trim()
    const issue = (message: string) =>
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['config', field.key],
        message,
      })
    if (!value) {
      if (field.required) issue('Hãy nhập nội dung này')
    } else if (field.type === 'url' && !httpUrl.safeParse(value).success) {
      issue('Địa chỉ phải bắt đầu bằng http:// hoặc https://')
    } else if (field.type === 'date' && !isCalendarDate(value)) {
      issue('Ngày này không có trên lịch')
    } else if (field.pattern && !field.pattern.test.test(value)) {
      issue(field.pattern.message)
    }
  }
  const refuse = (path: string, message: string) =>
    context.addIssue({ code: z.ZodIssueCode.custom, path: [path], message })
  if (type.secret === null && secret?.trim()) {
    refuse('secret', 'Không lưu bí mật nào cho loại kết nối này')
  }
  const start = type.lifetime && config[type.lifetime.from]?.trim()
  if (type.lifetime && start && isCalendarDate(start) && expiresAt) {
    const days = (Date.parse(expiresAt) - Date.parse(start)) / DAY_MS
    // The end is the last second of a day, in whichever time zone the person is
    if (days <= 0 || days > type.lifetime.maxDays + 1.5) {
      refuse(
        'expiresAt',
        `Ngày hết hạn phải sau ngày tạo, và không quá ${type.lifetime.maxDays} ngày`
      )
    }
  }
}

export const newConnectorSchema = z
  .object({ type: z.string().min(1).max(40), ...shape })
  .strict()
  .superRefine(checkConfig)

export type ConnectorForm = z.input<typeof newConnectorSchema>

/** The type is sent to check the boxes; changing it is refused by the server */
export const connectorUpdateSchema = z
  .object({ type: z.string().min(1).max(40), expectedUpdatedAt, ...shape })
  .strict()
  .superRefine(checkConfig)

/** Long enough to renew an Apple key without hurrying */
const WARN_DAYS = 30

export type ExpiryState = 'none' | 'ok' | 'soon' | 'expired'

export function expiryState(
  expiresAt: string | null,
  now: number = Date.now()
): { state: ExpiryState; days: number | null } {
  if (!expiresAt) return { state: 'none', days: null }
  const days = Math.ceil((Date.parse(expiresAt) - now) / DAY_MS)
  if (days <= 0) return { state: 'expired', days }
  return { state: days <= WARN_DAYS ? 'soon' : 'ok', days }
}
