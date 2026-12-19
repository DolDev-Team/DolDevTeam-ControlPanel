import { z } from 'zod'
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

export const newProjectSchema = z
  .object({
    name: projectName,
    slug: slugSchema,
    description,
    iconUrl,
    platforms: platformList,
    environments: environmentList,
    modules: moduleIds,
  })
  .strict()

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
  })
  .strict()
