import { z } from 'zod'
import { stepUpShape } from './auth-schema'
import { slugify } from './fold'
import { PLATFORMS } from './platforms'
import { expectedUpdatedAt, httpUrl } from './schema'

/** Forms of a project, shared by the browser and the route handlers */

const SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

export const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(SLUG, 'Chỉ dùng chữ thường không dấu, số và dấu gạch ngang')

/** A slug people can accept as it is. Empty when the name has nothing usable */
export function suggestSlug(name: string): string {
  return slugify(name)
    .replace(/^[^a-z]+/, '')
    .slice(0, 40)
    .replace(/-+$/, '')
}

const projectName = z.string().trim().min(1, 'Hãy nhập tên project').max(80)
const description = z.string().trim().max(300).nullish()
const iconUrl = httpUrl.nullish()

export const platformSchema = z.enum(PLATFORMS)

/** A bundle id, package name or domain, as the store or the web knows it */
const identifier = z
  .string()
  .trim()
  .max(200)
  .regex(/^[A-Za-z0-9][\w.-]*$/, 'Chỉ dùng chữ, số, dấu chấm và gạch ngang')
  .nullish()

const platformInput = z
  .object({
    platform: platformSchema,
    identifier,
    storeUrl: httpUrl.nullish(),
  })
  .strict()

export type PlatformInput = z.output<typeof platformInput>

const platformList = z
  .array(platformInput)
  .min(1, 'Hãy chọn ít nhất một nền tảng')
  .max(PLATFORMS.length)
  .refine(
    (rows) => new Set(rows.map((row) => row.platform)).size === rows.length,
    { message: 'Mỗi nền tảng chỉ chọn một lần' }
  )

export const environmentInput = z
  .object({
    key: z
      .string()
      .trim()
      .min(2)
      .max(24)
      .regex(SLUG, 'Chỉ dùng chữ thường không dấu, số và dấu gạch ngang'),
    name: z.string().trim().min(1, 'Hãy nhập tên môi trường').max(40),
    isProtected: z.boolean(),
  })
  .strict()

export type EnvironmentInput = z.output<typeof environmentInput>

/** Staging first: opening a project lands where a mistake reaches nobody */
export const DEFAULT_ENVIRONMENTS: EnvironmentInput[] = [
  { key: 'staging', name: 'Staging', isProtected: false },
  { key: 'production', name: 'Production', isProtected: true },
]

const environmentList = z
  .array(environmentInput)
  .min(1, 'Cần ít nhất một môi trường')
  .max(10)
  .superRefine((rows, context) => {
    rows.forEach((row, index) => {
      if (rows.findIndex((other) => other.key === row.key) < index) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index, 'key'],
          message: 'Mã này đã có ở môi trường khác',
        })
      }
    })
  })

const moduleIds = z.array(z.string().min(1).max(40)).max(50)

/** Where the Supabase project of an app comes from. `later` connects nothing */
export const SUPABASE_SOURCES = ['later', 'account', 'paste'] as const
export type SupabaseSource = (typeof SUPABASE_SOURCES)[number]

/** https, or this machine while developing */
function isSupabaseAddress(value: string): boolean {
  if (!httpUrl.safeParse(value).success) return false
  const { protocol, hostname } = new URL(value)
  return protocol === 'https:' || ['localhost', '127.0.0.1'].includes(hostname)
}

/**
 * One Supabase project for one environment: picked from the account, or its address and
 * Secret key pasted. What the chosen way does not use is dropped, so a key typed and
 * then abandoned is never sent.
 */
const supabaseInput = z
  .object({
    source: z.enum(SUPABASE_SOURCES),
    /** The key of the environment it serves: one, never all of them in silence */
    environment: z.string().max(40),
    ref: z.string().trim().max(40).nullish(),
    url: z.string().trim().max(500).nullish(),
    secret: z.string().trim().max(4000).nullish(),
    /** Also declare every table, read only, so Dữ liệu app opens right away */
    readTables: z.boolean(),
  })
  .strict()
  .superRefine((value, context) => {
    const issue = (path: string, message: string) =>
      context.addIssue({ code: z.ZodIssueCode.custom, path: [path], message })
    if (value.source === 'later') return
    if (!value.environment) issue('environment', 'Hãy chọn một môi trường')
    if (value.source === 'account') {
      if (!value.ref) issue('ref', 'Hãy chọn một project Supabase')
      return
    }
    if (!value.url) issue('url', 'Hãy nhập Project URL')
    else if (!isSupabaseAddress(value.url)) {
      issue('url', 'Địa chỉ phải bắt đầu bằng https://')
    }
    if (!value.secret) issue('secret', 'Hãy nhập Secret key')
    else if (value.secret.startsWith('sb_publishable_')) {
      issue('secret', 'Đây là publishable key. Hãy dùng Secret key')
    }
  })
  .transform((value) => ({
    ...value,
    ref: value.source === 'account' ? value.ref ?? null : null,
    url: value.source === 'paste' ? value.url ?? null : null,
    secret: value.source === 'paste' ? value.secret ?? null : null,
  }))

export type SupabaseForm = z.input<typeof supabaseInput>
export type SupabaseInput = z.output<typeof supabaseInput>

/** The boxes before anyone typed in them */
export function emptySupabase(
  source: SupabaseSource,
  environments: { key: string }[]
): SupabaseForm {
  const keys = environments.map(({ key }) => key)
  return {
    source,
    environment: keys.includes('production') ? 'production' : keys[0] ?? '',
    ref: null,
    url: null,
    secret: null,
    readTables: true,
  }
}

/** Connects a project that exists already. The address says which environment */
export const provisionSchema = z
  .object({ ...stepUpShape, supabase: supabaseInput })
  .strict()
  .refine(({ supabase }) => supabase.source !== 'later', {
    path: ['supabase', 'source'],
    message: 'Hãy chọn cách nối',
  })

export type ProvisionForm = z.input<typeof provisionSchema>
export type ProvisionRequest = z.output<typeof provisionSchema>

export const newProjectSchema = z
  .object({
    name: projectName,
    slug: slugSchema,
    description,
    iconUrl,
    platforms: platformList,
    environments: environmentList,
    modules: moduleIds,
    supabase: supabaseInput.optional(),
    /** Asked for only when a Supabase project is connected along the way */
    currentPassword: z.string().max(256).optional(),
  })
  .strict()
  .superRefine(({ supabase, environments, currentPassword }, context) => {
    if (!supabase || supabase.source === 'later') return
    const issue = (path: string[], message: string) =>
      context.addIssue({ code: z.ZodIssueCode.custom, path, message })
    if (!environments.some(({ key }) => key === supabase.environment)) {
      issue(['supabase', 'environment'], 'Hãy chọn một môi trường')
    }
    if (!currentPassword) issue(['currentPassword'], 'Hãy nhập mật khẩu')
  })

export type NewProjectForm = z.input<typeof newProjectSchema>
export type NewProject = z.output<typeof newProjectSchema>

/** The general tab. The slug is not here: shipped apps remember it */
export const projectInfoSchema = z
  .object({ name: projectName, description, iconUrl })
  .strict()

export const projectUpdateSchema = projectInfoSchema
  .partial()
  .extend({
    expectedUpdatedAt,
    modules: moduleIds.optional(),
    isArchived: z.boolean().optional(),
  })
  .strict()

export const platformsUpdateSchema = z
  .object({ platforms: platformList, expectedUpdatedAt })
  .strict()

export const newEnvironmentSchema = environmentInput

export const environmentUpdateSchema = z
  .object({
    name: environmentInput.shape.name.optional(),
    isProtected: z.boolean().optional(),
    currentPassword: z.string().max(256).optional(),
    expectedUpdatedAt,
  })
  .strict()

export const CLIENT_KEY_KINDS = ['public', 'server'] as const
export type ClientKeyKind = (typeof CLIENT_KEY_KINDS)[number]

export const newClientKeySchema = z
  .object({
    environmentId: z.string().min(1).max(128),
    kind: z.enum(CLIENT_KEY_KINDS),
    name: z.string().trim().min(1, 'Hãy đặt tên để nhận ra khoá này').max(60),
    // Only a server key asks for it
    currentPassword: z.string().max(256).optional(),
  })
  .strict()
