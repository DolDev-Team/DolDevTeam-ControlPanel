import type { ContentObject } from '~/lib/content-fields'

/** Ready-made declarations, to start from: data only, like the ones of Dữ liệu app */

export interface ConfigTemplate {
  id: string
  label: string
  description: string
  configs: ContentObject[]
}

const MB = 1024 * 1024
const HOUR_MS = 60 * 60 * 1000

const plan = (
  speedPercent: number,
  maxBytesPerSecond: number | null,
  maxActiveDevices: number | null
) => ({
  speedPercent,
  maxBytesPerSecond,
  maxActiveDevices,
  activeWindowMs: 24 * HOUR_MS,
  allowRelay: false,
})

/**
 * The plan limits of Dol Share. Its website serves the newest row to apps already out
 * there and skips one whose shape it does not know, so the boxes are exactly what that
 * endpoint accepts, and a new box goes there first. Version 1 is inside the app: the
 * table starts at 2.
 */
const dolShare: ConfigTemplate = {
  id: 'dol-share',
  label: 'Dol Share',
  description:
    'Hạn mức của gói Free, Pro và Premium trong entitlement_configs.',
  configs: [
    {
      id: 'plan-limits',
      key: 'han-muc-goi',
      label: 'Hạn mức gói',
      description:
        'Tốc độ và số thiết bị của từng gói. App nhận bản mới ở lần kiểm tra gói kế tiếp, không cần cập nhật app.',
      table: 'entitlement_configs',
      versionColumn: 'version',
      valueColumn: 'config',
      noteColumn: 'note',
      timeColumn: 'created_at',
      path: 'tiers',
      variants: [
        { key: 'free', label: 'Free' },
        { key: 'pro', label: 'Pro' },
        { key: 'premium', label: 'Premium' },
      ],
      boxes: [
        {
          key: 'speedPercent',
          label: 'Tốc độ',
          help: 'Phần tốc độ thật của kết nối mà máy gửi được dùng. 100 là không giới hạn. Bản máy tính cũ chưa đọc ô này thì dùng giá trị có sẵn trong bản cài, cho tới khi được cập nhật.',
          kind: 'integer',
          unit: '%',
          min: '1',
          max: '100',
        },
        {
          key: 'maxBytesPerSecond',
          label: 'Tốc độ tối đa ở app cũ',
          help: 'Chỉ bản app dựng trước ngày 16/12/2026 dùng ô này. Bản mới hơn chỉ theo ô Tốc độ tính bằng %.',
          kind: 'number',
          unit: 'MB/s',
          scale: String(MB),
          min: '0.01',
          max: '10240',
          emptyMeans: 'Không giới hạn',
        },
        {
          key: 'maxActiveDevices',
          label: 'Ghép cặp tối đa',
          help: 'Số thiết bị khác nhau được ghép trong 24 giờ. Bản app hiện tại tự chặn ở 3 (Free) và 15 (Pro): hạ số này có tác dụng khi app có mạng, còn tăng thì phải chờ bản app mới.',
          kind: 'integer',
          unit: 'thiết bị',
          min: '1',
          max: '100000',
          emptyMeans: 'Không giới hạn',
        },
        {
          key: 'activeWindowMs',
          label: 'Cửa sổ thời gian',
          help: 'Một thiết bị đã ghép được tính trong bao lâu. Máy chủ của app đang cố định 24 giờ, nên đổi ô này chưa có tác dụng.',
          kind: 'number',
          unit: 'giờ',
          scale: String(HOUR_MS),
          min: '1',
          max: '720',
        },
        {
          key: 'allowRelay',
          label: 'Truyền qua máy chủ trung gian',
          help: 'App hiện luôn coi là tắt, dù chọn gì ở đây.',
          kind: 'boolean',
        },
      ],
      initial: JSON.stringify(
        {
          tiers: {
            free: plan(35, 5 * MB, 3),
            pro: plan(65, null, 15),
            premium: plan(100, null, null),
          },
        },
        null,
        2
      ),
    },
  ],
}

export const CONFIG_TEMPLATES: ConfigTemplate[] = [dolShare]
