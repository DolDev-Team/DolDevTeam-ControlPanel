import type {
  ContentBadge,
  ContentIssue,
  ContentObject,
} from '~/lib/content-fields'
import { pageList } from '~/lib/content-fields'
import { endsTooEarly } from '~/lib/fields'
import { isPlainObject } from '~/lib/objects'
import { isHttpUrl } from '~/lib/schema'
import { AUDIENCE_FIELDS, checkAudience } from '../feature-flags/audience'
import { rowsOf, text, textOf } from '../makers'
import { contentDocument } from '../types'
import type { ModuleManifest } from '../types'

/** Schemes that run code, read the device's files or leave the connection open to others */
const REFUSED_SCHEMES = new Set([
  'about',
  'blob',
  'chrome',
  'content',
  'data',
  'file',
  'ftp',
  'http',
  'https',
  'intent',
  'javascript',
  'vbscript',
  'view-source',
  'ws',
  'wss',
])

/** What a button may open: a safe web page, or a place inside an app */
export function isActionUrl(value: string): boolean {
  if (/^https:/i.test(value)) return isHttpUrl(value)
  const scheme = /^([a-z][a-z0-9+.-]*):\/\/[^\s\\]+$/i.exec(value)?.[1]
  return scheme !== undefined && !REFUSED_SCHEMES.has(scheme.toLowerCase())
}

/** Where a message is in its life, going by its switch and its two dates */
export function messageBadge(
  message: ContentObject,
  now: Date = new Date()
): ContentBadge {
  if (message.enabled !== true) return { label: 'Tắt' }
  if (Date.parse(textOf(message.endsAt)) <= now.getTime()) {
    return { label: 'Đã hết hạn', tone: 'warning' }
  }
  return Date.parse(textOf(message.startsAt)) > now.getTime()
    ? { label: 'Đã lên lịch' }
    : { label: 'Đang bật', tone: 'success' }
}

/** Whether a text in two languages says nothing in either */
function isBlank(value: unknown): boolean {
  return (
    !isPlainObject(value) ||
    (textOf(value.vi).trim() === '' && textOf(value.en).trim() === '')
  )
}

const LANGUAGES_HELP =
  'App tiếng Việt hiện bản tiếng Việt, mọi ngôn ngữ khác hiện bản tiếng Anh. Thiếu một bản thì dùng bản còn lại.'

const items = pageList({
  key: 'items',
  label: 'Các thông báo',
  itemLabel: 'Thông báo',
  max: 100,
  pages: {
    titleKey: 'title',
    initial: { dismissible: true },
    summary: (message) => ({
      image: textOf(message.image) || undefined,
      badges: [messageBadge(message)],
    }),
    tabs: [
      {
        id: 'content',
        label: 'Nội dung',
        sections: [
          {
            title: 'Nội dung',
            fields: [
              {
                type: 'boolean',
                key: 'enabled',
                label: 'Bật',
                help: 'Tắt để soạn trước. App chỉ hiện thông báo đang bật và trong thời gian đã hẹn.',
              },
              {
                type: 'localized',
                key: 'title',
                label: 'Tiêu đề',
                maxLength: 120,
                help: LANGUAGES_HELP,
              },
              {
                type: 'localized',
                key: 'body',
                label: 'Nội dung',
                multiline: true,
                maxLength: 2000,
              },
              { type: 'image', key: 'image', label: 'Ảnh' },
            ],
          },
          {
            title: 'Nút bấm',
            description: 'Để trống cả hai ô thì thông báo không có nút.',
            fields: [
              {
                type: 'localized',
                key: 'actionLabel',
                label: 'Chữ trên nút',
                maxLength: 40,
              },
              text('actionUrl', 'Địa chỉ mở ra', {
                maxLength: 2048,
                placeholder: 'https:// hoặc dolshare://',
                help: 'Trang web bắt đầu bằng https://, hoặc đường dẫn mở một màn hình trong app.',
              }),
            ],
          },
        ],
      },
      {
        id: 'display',
        label: 'Lịch và cách hiện',
        sections: [
          {
            title: 'Thời gian',
            description: 'Theo giờ trên máy bạn.',
            fields: [
              text('startsAt', 'Bắt đầu lúc', {
                format: 'datetime',
                help: 'Để trống thì hiện ngay khi xuất bản.',
              }),
              text('endsAt', 'Kết thúc lúc', {
                format: 'datetime',
                help: 'Để trống thì hiện tới khi có người tắt.',
              }),
            ],
          },
          {
            title: 'Cách hiện',
            fields: [
              {
                type: 'select',
                key: 'style',
                label: 'Kiểu',
                options: [
                  { value: 'banner', label: 'Dải ngang' },
                  { value: 'popup', label: 'Hộp thoại' },
                  { value: 'fullscreen', label: 'Toàn màn hình' },
                ],
              },
              {
                type: 'select',
                key: 'frequency',
                label: 'Hiện lại',
                options: [
                  { value: 'once', label: 'Mỗi người một lần' },
                  { value: 'daily', label: 'Mỗi ngày một lần' },
                  { value: 'always', label: 'Mỗi lần mở app' },
                ],
              },
              {
                type: 'select',
                key: 'priority',
                label: 'Mức ưu tiên',
                help: 'Có nhiều thông báo cùng lúc thì mức cao hiện trước.',
                options: [
                  { value: 'normal', label: 'Bình thường' },
                  { value: 'high', label: 'Cao' },
                ],
              },
              {
                type: 'boolean',
                key: 'dismissible',
                label: 'Người dùng đóng được',
                help: 'Tắt thì thông báo ở lại tới khi hết hạn, nên hãy đặt giờ kết thúc.',
              },
            ],
          },
        ],
      },
      {
        id: 'audience',
        label: 'Đối tượng',
        sections: [
          {
            title: 'Ai nhận được',
            description: 'App phải thoả mọi điều kiện dưới đây.',
            fields: AUDIENCE_FIELDS,
          },
        ],
      },
    ],
  },
})

/** Rules no single box can check */
function checkMessages(
  value: ContentObject,
  issue: (found: ContentIssue) => void
): void {
  rowsOf(value, 'items').forEach((message, index) => {
    const at = (key: string) => `items.${index}.${key}`
    const refuse = (key: string, reason: string) =>
      issue({ path: at(key), message: reason })
    if (message.enabled === true) {
      if (isBlank(message.title)) {
        refuse('title', 'Thông báo đang bật phải có tiêu đề')
      }
      if (isBlank(message.body)) {
        refuse('body', 'Thông báo đang bật phải có nội dung')
      }
    }
    const url = textOf(message.actionUrl)
    if (url !== '' && !isActionUrl(url)) {
      refuse(
        'actionUrl',
        'Địa chỉ phải bắt đầu bằng https:// hoặc là đường dẫn của app, như dolshare://settings'
      )
    }
    if (url === '' && !isBlank(message.actionLabel)) {
      refuse('actionUrl', 'Nút này chưa có địa chỉ để mở')
    }
    if (url !== '' && isBlank(message.actionLabel)) {
      refuse('actionLabel', 'Nút này chưa có chữ')
    }
    // A path belongs to a website, and an app has none to look it up on
    if (textOf(message.image).startsWith('/')) {
      refuse('image', 'App cần địa chỉ đầy đủ của ảnh, bắt đầu bằng https://')
    }
    if (endsTooEarly(message.startsAt, message.endsAt)) {
      refuse('endsAt', 'Phải sau lúc bắt đầu')
    }
    checkAudience(message, at, issue)
  })
}

export const messages = contentDocument({
  key: 'messages',
  label: 'Thông báo',
  description:
    'Tin nhắn hiện khi người dùng mở app, có lịch và đúng đối tượng. App chỉ hiện khi đã gắn mã ở module Tích hợp.',
  contentLayer: 'base',
  tabs: [
    {
      id: 'messages',
      label: 'Thông báo',
      sections: [{ title: 'Các thông báo', fields: [items] }],
    },
  ],
  empty: { items: [] },
  rules: checkMessages,
})

export const announcements: ModuleManifest = {
  id: 'announcements',
  name: 'Thông báo trong app',
  description: 'Tin nhắn hiện trong app, có lịch và đúng đối tượng.',
  icon: 'megaphone',
  actions: ['read', 'write', 'publish'],
  documents: [messages],
}
