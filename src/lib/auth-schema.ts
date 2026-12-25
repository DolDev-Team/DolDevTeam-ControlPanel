import { z } from 'zod'
import { PLATFORM_SCOPES } from './platforms'
import { expectedUpdatedAt } from './schema'

/**
 * Operator forms, shared by the browser and the route handlers. Importing schema.ts
 * installs the Vietnamese error map.
 */

export const PASSWORD_MIN_LENGTH = 10
export const PASSWORD_MAX_LENGTH = 256

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Hãy nhập email')
  .email()
  .max(254)

/** A new password. Login accepts any length, so an old password still works */
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH)
  .max(PASSWORD_MAX_LENGTH)

/** A password being checked rather than chosen */
const givenPassword = z
  .string()
  .min(1, 'Hãy nhập mật khẩu')
  .max(PASSWORD_MAX_LENGTH)

export const loginSchema = z.object({
  email: emailSchema,
  password: givenPassword,
  remember: z.boolean().default(false),
})

export type LoginForm = z.input<typeof loginSchema>

/** What every dangerous action carries: a stolen session alone is not enough */
export const stepUpShape = { currentPassword: givenPassword }

export const adminNameSchema = z.string().trim().min(1).max(100)

/** One role, and where it applies. No project means all of them */
export const assignmentSchema = z
  .object({
    role: z.string().min(1, 'Hãy chọn vai trò').max(160),
    projectId: z.string().min(1).max(128).nullable(),
    platforms: z.enum(PLATFORM_SCOPES),
  })
  .strict()

export type AssignmentInput = z.output<typeof assignmentSchema>

/** The same role twice in one place says nothing new, and hides which one counts */
export const assignmentList = z
  .array(assignmentSchema)
  .max(50)
  .superRefine((rows, context) => {
    const seen = new Set<string>()
    rows.forEach((row, index) => {
      const key = [row.role, row.projectId, row.platforms].join('|')
      if (seen.has(key)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: [index, 'role'],
          message: 'Vai trò này đã được gán ở cùng phạm vi',
        })
      }
      seen.add(key)
    })
  })

export const newOperatorSchema = z
  .object({
    ...stepUpShape,
    email: emailSchema,
    name: adminNameSchema,
    isOwner: z.boolean(),
    assignments: assignmentList,
  })
  .strict()

export const operatorChangesSchema = z
  .object({
    ...stepUpShape,
    expectedUpdatedAt,
    name: adminNameSchema.optional(),
    isOwner: z.boolean().optional(),
    isActive: z.boolean().optional(),
    assignments: assignmentList.optional(),
  })
  .strict()

export const roleSchema = z
  .object({
    name: z.string().trim().min(1, 'Hãy đặt tên vai trò').max(60),
    description: z.string().trim().max(200).nullish(),
    permissions: z
      .array(z.string().min(1).max(80))
      .min(1, 'Hãy chọn ít nhất một quyền')
      .max(200),
  })
  .strict()

export const newRoleSchema = roleSchema.extend(stepUpShape).strict()

export const roleChangesSchema = roleSchema
  .extend({ ...stepUpShape, expectedUpdatedAt })
  .strict()

/** A body with nothing but the step-up password */
export const stepUpSchema = z.object(stepUpShape).strict()

/** A Supabase access token as pasted. It travels in a header, so no spaces or accents */
const accessTokenSchema = z
  .string()
  .trim()
  .min(1, 'Hãy dán access token')
  .max(512)
  .regex(/^[\x21-\x7e]+$/, 'Token không có khoảng trắng hay chữ có dấu')

export const accessTokenFormSchema = z
  .object({ ...stepUpShape, accessToken: accessTokenSchema })
  .strict()

/** Running the pending SQL. No token means the one the panel already has */
export const migrateSchema = z
  .object({
    ...stepUpShape,
    accessToken: accessTokenSchema.optional(),
    remember: z.boolean().default(false),
  })
  .strict()

/**
 * The Tài khoản form. A new password needs the current one; a new name does not,
 * because it grants nothing.
 */
export const accountSchema = z
  .object({
    name: adminNameSchema.optional(),
    currentPassword: givenPassword.optional(),
    newPassword: passwordSchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.newPassword && !value.currentPassword) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['currentPassword'],
        message: 'Hãy nhập mật khẩu hiện tại',
      })
    }
    if (value.newPassword && value.newPassword === value.currentPassword) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['newPassword'],
        message: 'Mật khẩu mới phải khác mật khẩu hiện tại',
      })
    }
  })
