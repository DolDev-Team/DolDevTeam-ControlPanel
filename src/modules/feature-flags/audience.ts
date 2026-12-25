import type {
  ContentField,
  ContentIssue,
  ContentObject,
} from '~/lib/content-fields'
import { PLATFORMS, PLATFORM_LABELS } from '~/lib/platforms'
import { versionOrder } from '~/lib/versions'
import { text } from '../makers'

/** Who gets a flag or a message: the same questions, asked the same way */
export const AUDIENCE_FIELDS: ContentField[] = [
  {
    type: 'choices',
    key: 'platforms',
    label: 'Nền tảng',
    options: PLATFORMS.map((value) => ({
      value,
      label: PLATFORM_LABELS[value],
    })),
    help: 'Không chọn ô nào là mọi nền tảng. Nội dung về thanh toán ngoài App Store thì phải bỏ iOS ra, vì Apple cấm.',
  },
  text('minVersion', 'Từ phiên bản', {
    format: 'version',
    placeholder: '1.2.0',
    help: 'App cũ hơn không nhận. Để trống thì không giới hạn.',
  }),
  text('maxVersion', 'Đến phiên bản', {
    format: 'version',
    placeholder: '1.9.0',
    help: 'Tính cả phiên bản này. App mới hơn không nhận. Để trống thì không giới hạn.',
  }),
  text('rollout', 'Tỉ lệ người dùng (%)', {
    format: 'percentage',
    placeholder: '100',
    help: 'Từ 0 đến 100. Tăng dần thì người đã nhận vẫn giữ nguyên. Để trống là tất cả.',
  }),
]

/** Refuses a range of versions no app can be in */
export function checkAudience(
  row: ContentObject,
  at: (key: string) => string,
  issue: (found: ContentIssue) => void
): void {
  const order = versionOrder(row.minVersion, row.maxVersion)
  if (order !== null && order > 0) {
    issue({
      path: at('maxVersion'),
      message: 'Không được thấp hơn phiên bản bắt đầu',
    })
  }
}
