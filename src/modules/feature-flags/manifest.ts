import type {
  ContentBadge,
  ContentIssue,
  ContentObject,
} from '~/lib/content-fields'
import { pageList } from '~/lib/content-fields'
import { repeated, rowsOf, text, textOf } from '../makers'
import { contentDocument } from '../types'
import type { ModuleManifest } from '../types'
import { AUDIENCE_FIELDS, checkAudience } from './audience'

/** Whether a value meant as JSON is broken. Anything else is plain text */
function isBrokenJson(value: string): boolean {
  if (!/^[{[]/.test(value)) return false
  try {
    JSON.parse(value)
    return false
  } catch {
    return true
  }
}

/** What a flag does as it stands, and whether its code should be gone by now */
export function flagBadges(
  flag: ContentObject,
  now: Date = new Date()
): ContentBadge[] {
  const removeBy = textOf(flag.removeBy)
  const isOverdue = removeBy !== '' && removeBy < now.toISOString().slice(0, 10)
  return [
    flag.enabled === true
      ? { label: 'Đang bật', tone: 'success' }
      : { label: 'Tắt' },
    ...(isOverdue
      ? [{ label: 'Quá hạn gỡ', tone: 'warning' } satisfies ContentBadge]
      : []),
  ]
}

const items = pageList({
  key: 'items',
  label: 'Các cờ',
  itemLabel: 'Cờ',
  max: 200,
  pages: {
    titleKey: 'key',
    summary: (flag) => ({ badges: flagBadges(flag) }),
    tabs: [
      {
        id: 'all',
        label: 'Cờ',
        sections: [
          {
            title: 'Cờ',
            fields: [
              text('key', 'Tên cờ', {
                required: true,
                maxLength: 64,
                placeholder: 'newCheckout',
                pattern: {
                  test: /^[a-z][a-zA-Z0-9_.-]{0,63}$/,
                  message:
                    'Bắt đầu bằng chữ thường, chỉ gồm chữ không dấu, số và các dấu _ . -',
                },
                help: 'App đọc cờ bằng tên này. Đổi tên thì app đã phát hành không còn thấy cờ nữa.',
              }),
              text('description', 'Cờ này làm gì', {
                multiline: true,
                maxLength: 500,
              }),
              {
                type: 'boolean',
                key: 'enabled',
                label: 'Bật',
                help: 'Tắt thì không ai nhận được, kể cả máy thử.',
              },
              text('value', 'Giá trị kèm theo', {
                multiline: true,
                maxLength: 10_000,
                help: 'Không bắt buộc. Chữ, số, hoặc JSON nếu bắt đầu bằng { hay [.',
              }),
            ],
          },
          {
            title: 'Ai nhận được',
            description: 'App phải thoả mọi điều kiện dưới đây.',
            fields: [
              ...AUDIENCE_FIELDS,
              {
                type: 'list',
                key: 'testers',
                label: 'Máy thử',
                itemLabel: 'Mã máy',
                max: 200,
                help: 'Mã cài đặt của những máy luôn nhận cờ, dù tỉ lệ là bao nhiêu. Tệp cấu hình ai cũng đọc được, nên đừng điền email hay số điện thoại.',
                of: text('', 'Mã máy', { required: true, maxLength: 200 }),
              },
            ],
          },
          {
            title: 'Dọn dẹp',
            description: 'Cờ cũ để lại làm code khó đọc. Hẹn ngày gỡ từ đầu.',
            fields: [
              text('owner', 'Người phụ trách', {
                maxLength: 120,
                help: 'Tên người hoặc nhóm. Tên này cũng nằm trong tệp cấu hình công khai.',
              }),
              text('removeBy', 'Gỡ khỏi code trước ngày', { format: 'date' }),
            ],
          },
        ],
      },
    ],
  },
})

/** Rules no single box can check */
function checkFlags(
  value: ContentObject,
  issue: (found: ContentIssue) => void
): void {
  const flags = rowsOf(value, 'items')
  for (const index of repeated(flags.map(({ key }) => textOf(key)))) {
    issue({
      path: `items.${index}.key`,
      message: 'Đã có cờ khác mang tên này',
    })
  }
  flags.forEach((flag, index) => {
    const at = (key: string) => `items.${index}.${key}`
    if (isBrokenJson(textOf(flag.value))) {
      issue({
        path: at('value'),
        message:
          'JSON này chưa đúng. Kiểm tra dấu phẩy, dấu ngoặc và dấu nháy kép',
      })
    }
    checkAudience(flag, at, issue)
  })
}

export const flags = contentDocument({
  key: 'flags',
  label: 'Cờ tính năng',
  description:
    'Bật, tắt hoặc mở dần một tính năng mà không cần phát hành bản mới. App chỉ làm theo khi đã gắn mã ở module Tích hợp.',
  contentLayer: 'base',
  tabs: [
    {
      id: 'flags',
      label: 'Cờ tính năng',
      sections: [{ title: 'Các cờ', fields: [items] }],
    },
  ],
  empty: { items: [] },
  rules: checkFlags,
})

export const featureFlags: ModuleManifest = {
  id: 'feature-flags',
  name: 'Cờ tính năng',
  description:
    'Bật, tắt hoặc mở dần một tính năng mà không cần phát hành bản mới.',
  icon: 'flag',
  actions: ['read', 'write', 'publish'],
  documents: [flags],
}
