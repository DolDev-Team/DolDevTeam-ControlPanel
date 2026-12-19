import { z } from 'zod'
import { isComparableTimestamp } from './timestamps'

/**
 * Vietnamese wording for every zod issue, installed globally on import. A message
 * given in a schema always wins over these.
 */
export const viErrorMap: z.ZodErrorMap = (issue, { data }) => {
  switch (issue.code) {
    case z.ZodIssueCode.invalid_type:
      return {
        message:
          issue.received === 'undefined' || issue.received === 'null'
            ? 'Hãy nhập nội dung này'
            : issue.received === 'nan'
            ? 'Hãy nhập một số'
            : 'Giá trị không đúng kiểu',
      }
    case z.ZodIssueCode.too_small:
      if (issue.type === 'string') {
        return {
          message:
            issue.minimum === 1 || (typeof data === 'string' && !data.trim())
              ? 'Hãy nhập nội dung này'
              : `Cần ít nhất ${issue.minimum} ký tự`,
        }
      }
      if (issue.type === 'array') {
        return { message: `Cần ít nhất ${issue.minimum} mục` }
      }
      return { message: `Giá trị phải từ ${issue.minimum} trở lên` }
    case z.ZodIssueCode.too_big:
      if (issue.type === 'string') {
        return { message: `Tối đa ${issue.maximum} ký tự` }
      }
      if (issue.type === 'array') {
        return { message: `Tối đa ${issue.maximum} mục` }
      }
      return { message: `Giá trị không được vượt quá ${issue.maximum}` }
    case z.ZodIssueCode.invalid_string:
      return {
        message:
          issue.validation === 'email'
            ? 'Email không hợp lệ'
            : 'Không đúng định dạng',
      }
    case z.ZodIssueCode.invalid_enum_value:
    case z.ZodIssueCode.invalid_literal:
    case z.ZodIssueCode.invalid_union:
    case z.ZodIssueCode.invalid_union_discriminator:
      return { message: 'Giá trị không nằm trong danh sách cho phép' }
    case z.ZodIssueCode.unrecognized_keys:
      return { message: 'Có trường không được phép' }
    case z.ZodIssueCode.invalid_date:
      return { message: 'Ngày không hợp lệ' }
    case z.ZodIssueCode.not_multiple_of:
      return { message: `Giá trị phải là bội số của ${issue.multipleOf}` }
    default:
      return { message: 'Giá trị không hợp lệ' }
  }
}

z.setErrorMap(viErrorMap)

/** Longer than any timestamp a database can print */
const TIMESTAMP_MAX_LENGTH = 64

/** The updated_at a form was loaded with: the server compares it before a save */
export const expectedUpdatedAt = z
  .string()
  .max(TIMESTAMP_MAX_LENGTH)
  .refine(isComparableTimestamp, { message: 'Không đúng định dạng' })

/** Browsers drop tabs and newlines and read a backslash as a slash */
const UNSAFE_URL_CHARS = /[\u0000-\u001f\u007f\\]/
const URL_MAX_LENGTH = 2048

/** True only for a real http(s) URL with no embedded credentials */
export function isHttpUrl(value: string): boolean {
  if (UNSAFE_URL_CHARS.test(value) || !/^https?:\/\//i.test(value)) return false
  try {
    const url = new URL(value)
    return Boolean(url.hostname) && !url.username && !url.password
  } catch {
    return false
  }
}

/** A web address someone types in a form */
export const httpUrl = z.string().trim().max(URL_MAX_LENGTH).refine(isHttpUrl, {
  message: 'Địa chỉ phải bắt đầu bằng http:// hoặc https://',
})
