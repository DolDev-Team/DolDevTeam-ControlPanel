import { endsTooEarly } from '~/lib/fields'
import type { FieldDef } from '~/lib/fields'
import { isHttpUrl } from '~/lib/schema'
import { versionOrder } from '~/lib/versions'
import { fieldsDocument } from '../types'
import type { ModuleManifest } from '../types'

const NEEDS_CODE = 'App chỉ làm theo khi đã gắn mã ở module Tích hợp.'
const ENGLISH_HELP =
  'Dùng cho mọi ngôn ngữ khác tiếng Việt. Để trống thì app dùng bản tiếng Việt.'
const HTTPS_ONLY = 'Địa chỉ phải bắt đầu bằng https://'

/** A text of the app in both languages, as two boxes */
function bilingual(
  key: string,
  label: string,
  options: { maxLength: number; multiline?: boolean; help?: string }
): FieldDef[] {
  return [
    {
      type: 'text',
      key: `${key}Vi`,
      label: `${label} (tiếng Việt)`,
      ...options,
    },
    {
      type: 'text',
      key: `${key}En`,
      label: `${label} (tiếng Anh)`,
      ...options,
      help: ENGLISH_HELP,
    },
  ]
}

/** Whether an address was filled in that is a web address, only not a safe one */
function isPlainHttp(value: unknown): boolean {
  return (
    typeof value === 'string' && isHttpUrl(value) && !/^https:/i.test(value)
  )
}

/** Closing an app for a while, now or on a schedule */
export const maintenance = fieldsDocument({
  key: 'maintenance',
  label: 'Bảo trì',
  description: `Tạm đóng app khi máy chủ đang sửa. ${NEEDS_CODE}`,
  fields: [
    {
      type: 'boolean',
      key: 'enabled',
      label: 'Chế độ bảo trì',
      help: 'Bật thì app hiện màn hình bảo trì thay cho nội dung. Máy mất mạng quá một giờ sẽ bỏ qua, để không ai bị khoá khi đang ngoại tuyến.',
    },
    {
      type: 'datetime',
      key: 'startsAt',
      label: 'Bắt đầu lúc',
      help: 'Theo giờ trên máy bạn. Để trống thì bắt đầu ngay khi xuất bản.',
    },
    {
      type: 'datetime',
      key: 'endsAt',
      label: 'Kết thúc lúc',
      help: 'Tới giờ này app tự mở lại. Để trống thì kéo dài tới khi có người tắt.',
    },
    ...bilingual('title', 'Tiêu đề', { maxLength: 120 }),
    ...bilingual('message', 'Nội dung', {
      maxLength: 1000,
      multiline: true,
      help: 'Nói rõ vì sao và khi nào dùng lại được.',
    }),
    {
      type: 'url',
      key: 'statusUrl',
      label: 'Trang tình trạng',
      placeholder: 'https://',
      help: 'App hiện nút mở trang này. Để trống thì không có nút.',
    },
  ],
  rules: ({ startsAt, endsAt, statusUrl }, issue) => {
    if (endsTooEarly(startsAt, endsAt)) {
      issue({ key: 'endsAt', message: 'Phải sau lúc bắt đầu' })
    }
    if (isPlainHttp(statusUrl)) issue({ key: 'statusUrl', message: HTTPS_ONLY })
  },
})

/** Kept as text, as the app reads it. Fifteen digits still compare exactly */
const BUILD = {
  type: 'text',
  pattern: {
    test: /^(?:0|[1-9]\d{0,14})$/,
    message: 'Số build phải là một số nguyên',
  },
  placeholder: '120',
} as const

/** Asking for a newer version, or refusing to run without one */
export const update = fieldsDocument({
  key: 'update',
  label: 'Cập nhật',
  description: `Gợi ý hoặc bắt buộc người dùng lên bản mới. ${NEEDS_CODE}`,
  fields: [
    {
      type: 'version',
      key: 'minVersion',
      label: 'Phiên bản tối thiểu',
      placeholder: '1.2.0',
      help: 'App cũ hơn phải cập nhật mới dùng tiếp được. Chỉ đặt khi bản này đã tải được trên cửa hàng. Để trống thì không bắt buộc ai.',
    },
    {
      ...BUILD,
      key: 'minBuild',
      label: 'Số build tối thiểu',
      help: 'Chỉ so khi app đúng bằng phiên bản tối thiểu, dành cho phiên bản phát hành hai lần. Thường để trống.',
    },
    {
      type: 'version',
      key: 'latestVersion',
      label: 'Phiên bản mới nhất',
      placeholder: '1.3.0',
      help: 'App cũ hơn được gợi ý cập nhật và vẫn dùng tiếp được. Để trống thì không gợi ý.',
    },
    {
      ...BUILD,
      key: 'latestBuild',
      label: 'Số build mới nhất',
      help: 'Chỉ so khi app đúng bằng phiên bản mới nhất. Thường để trống.',
    },
    {
      type: 'url',
      key: 'storeUrl',
      label: 'Nơi tải bản mới',
      placeholder: 'https://',
      help: 'Mỗi nền tảng một địa chỉ, điền ở tab của nền tảng đó. Thiếu địa chỉ thì người dùng không có nút để cập nhật.',
    },
    ...bilingual('message', 'Lời nhắn', {
      maxLength: 1000,
      multiline: true,
      help: 'Bản mới có gì. Để trống thì app dùng câu có sẵn.',
    }),
  ],
  rules: (values, issue) => {
    const { minVersion, latestVersion, minBuild, latestBuild } = values
    const order = versionOrder(minVersion, latestVersion)
    if (order !== null && order > 0) {
      issue({
        key: 'minVersion',
        message: 'Không được cao hơn phiên bản mới nhất',
      })
    }
    if (order === 0 && Number(minBuild) > Number(latestBuild)) {
      issue({
        key: 'minBuild',
        message: 'Không được cao hơn số build mới nhất',
      })
    }
    if (minBuild !== undefined && minVersion === undefined) {
      issue({ key: 'minVersion', message: 'Số build cần đi cùng phiên bản' })
    }
    if (latestBuild !== undefined && latestVersion === undefined) {
      issue({ key: 'latestVersion', message: 'Số build cần đi cùng phiên bản' })
    }
    if (isPlainHttp(values.storeUrl)) {
      issue({ key: 'storeUrl', message: HTTPS_ONLY })
    }
  },
})

export const appControl: ModuleManifest = {
  id: 'app-control',
  name: 'Điều khiển app',
  description: 'Bảo trì và bắt buộc cập nhật, theo từng hệ điều hành.',
  icon: 'power',
  actions: ['read', 'write', 'publish'],
  documents: [maintenance, update],
}
