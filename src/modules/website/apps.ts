import type {
  ContentBadge,
  ContentIssue,
  ContentObject,
  ContentOption,
  ContentTab,
  LocalizedText,
} from '~/lib/content-fields'
import { pageList } from '~/lib/content-fields'
import { contentDocument } from '../types'
import defaults from './defaults.json'
import {
  localized,
  localizedRows,
  rowsOf,
  text,
  textOf,
  textRows,
} from './shared'

/**
 * Every project the team introduces: what its page says, where to get it, and what its
 * legal pages declare. The website prints legal text from here, so a wrong tick is a
 * wrong statement to a store.
 */

/** Where people get a project. The website has a name and an icon for each */
export const STORES: (ContentOption & { example: string })[] = [
  {
    value: 'google_play',
    label: 'Google Play',
    example: 'https://play.google.com/store/apps/details?id=…',
  },
  {
    value: 'app_store',
    label: 'App Store',
    example: 'https://apps.apple.com/app/id…',
  },
  {
    value: 'mac_app_store',
    label: 'Mac App Store',
    example: 'https://apps.apple.com/app/id…?mt=12',
  },
  {
    value: 'microsoft_store',
    label: 'Microsoft Store',
    example: 'https://apps.microsoft.com/detail/…',
  },
  { value: 'macos', label: 'Tải cho macOS', example: 'https://…/app.dmg' },
  {
    value: 'macos_intel',
    label: 'Tải cho macOS (Intel)',
    example: 'https://…/app-intel.dmg',
  },
  { value: 'windows', label: 'Tải cho Windows', example: 'https://…/app.exe' },
  { value: 'web', label: 'Mở trên web', example: 'https://…' },
]

/** Services the privacy policy can name. Their legal text is in the website's code */
const SERVICES: ContentOption[] = [
  { value: 'admob', label: 'Google AdMob', help: 'Hiển thị quảng cáo' },
  {
    value: 'firebase_analytics',
    label: 'Google Analytics for Firebase',
    help: 'Tìm hiểu cách ứng dụng được sử dụng',
  },
  {
    value: 'firebase_crashlytics',
    label: 'Firebase Crashlytics',
    help: 'Báo lỗi và theo dõi độ ổn định',
  },
  {
    value: 'firebase_auth',
    label: 'Firebase Authentication',
    help: 'Đăng nhập tài khoản',
  },
  {
    value: 'firebase_firestore',
    label: 'Cloud Firestore',
    help: 'Lưu và đồng bộ dữ liệu',
  },
  {
    value: 'firebase_messaging',
    label: 'Firebase Cloud Messaging',
    help: 'Gửi thông báo đẩy',
  },
  {
    value: 'google_sign_in',
    label: 'Google Sign-In',
    help: 'Đăng nhập bằng tài khoản Google',
  },
  {
    value: 'google_play_billing',
    label: 'Google Play Billing',
    help: 'Xử lý mua trong ứng dụng và gói đăng ký',
  },
  {
    value: 'revenuecat',
    label: 'RevenueCat',
    help: 'Quản lý mua trong ứng dụng và gói đăng ký',
  },
]

/** Projects whose legal pages are written by hand in the website's code */
const HAND_WRITTEN = ['dolshare']

const MATCH_STORES = 'Phải khớp với Google Play Console và App Store Connect.'
const IN_ENGLISH =
  'Trang pháp lý in bằng tiếng Anh, nên hãy viết bằng tiếng Anh.'

/**
 * Why the addresses of a project have to stay as they are. A store that was given one
 * rejects the app when it stops working, so from then on they neither change nor go.
 */
function addressLock(live: ContentObject): string | null {
  if (HAND_WRITTEN.includes(textOf(live.slug))) {
    return 'trang pháp lý của dự án này nằm trong mã nguồn của website.'
  }
  if (live.status === 'live') {
    return 'dự án đã phát hành, các cửa hàng đang giữ địa chỉ của nó.'
  }
  return live.keepLegalPages === true
    ? 'bản đang chạy có bật "Giữ trang pháp lý khi ẩn dự án".'
    : null
}

const path = (item: ContentObject) => `/apps/${textOf(item.slug)}`

const tabs: ContentTab[] = [
  {
    id: 'overview',
    label: 'Tổng quan',
    sections: [
      {
        title: 'Thông tin cơ bản',
        fields: [
          text('name', 'Tên dự án', { required: true }),
          text('slug', 'Đường dẫn', {
            required: true,
            maxLength: 64,
            help: 'Phần cuối của địa chỉ công khai: dol-share thành /apps/dol-share.',
            lock: (live) => {
              const reason = addressLock(live)
              return reason && `Không đổi được: ${reason}`
            },
            pattern: {
              test: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
              message: 'Chỉ dùng chữ thường không dấu, số và dấu gạch ngang',
            },
          }),
          localized('category', 'Danh mục'),
        ],
      },
      {
        title: 'Hiển thị trên website',
        fields: [
          {
            type: 'boolean',
            key: 'published',
            label: 'Công khai trên website',
            help: 'Tắt thì khách không thấy dự án này.',
          },
          {
            type: 'boolean',
            key: 'featured',
            label: 'Nổi bật ở trang chủ',
            help: 'Chỉ một dự án được nổi bật. Không chọn dự án nào thì dùng dự án đầu danh sách.',
          },
        ],
      },
    ],
  },
  {
    id: 'content',
    label: 'Nội dung',
    sections: [
      {
        title: 'Giới thiệu',
        description:
          'Cả ba ô cần ít nhất một ngôn ngữ trước khi dự án được công khai.',
        fields: [
          localized('headline', 'Tiêu đề chính', {
            multiline: true,
            help: 'Một câu nói rõ dự án làm gì. Hiện dưới tên dự án.',
          }),
          localized('shortDescription', 'Mô tả ngắn', {
            multiline: true,
            help: 'Hiện trên thẻ của dự án ở trang chủ.',
          }),
          localized('description', 'Mô tả đầy đủ', { multiline: true }),
        ],
      },
      {
        title: 'Chi tiết',
        fields: [
          localizedRows('features', 'Tính năng', 'Tính năng'),
          localizedRows('howItWorks', 'Cách dùng', 'Bước'),
          {
            type: 'list',
            key: 'faq',
            label: 'Câu hỏi thường gặp',
            itemLabel: 'Câu hỏi',
            of: {
              type: 'group',
              key: '',
              label: 'Câu hỏi',
              fields: [
                localized('question', 'Câu hỏi', { required: true }),
                localized('answer', 'Trả lời', {
                  required: true,
                  multiline: true,
                }),
              ],
            },
          },
        ],
      },
    ],
  },
  {
    id: 'images',
    label: 'Hình ảnh',
    sections: [
      {
        title: 'Biểu tượng và hình minh hoạ',
        fields: [
          {
            type: 'image',
            key: 'icon',
            label: 'Biểu tượng',
            help: 'Ảnh vuông, nền đặc.',
          },
          {
            type: 'select',
            key: 'visual',
            label: 'Hình minh hoạ',
            help: 'Hình vẽ sẵn trên trang chủ và trang dự án. Chỉ chọn khi đúng với dự án này.',
            none: 'Không có, dùng biểu tượng',
            options: [
              {
                value: 'local-transfer',
                label: 'Truyền tệp giữa hai thiết bị',
              },
            ],
          },
        ],
      },
      {
        title: 'Ảnh chụp màn hình',
        fields: [
          {
            type: 'list',
            key: 'screenshots',
            label: 'Ảnh',
            itemLabel: 'Ảnh',
            of: {
              type: 'group',
              key: '',
              label: 'Ảnh',
              fields: [
                {
                  type: 'image',
                  key: 'image',
                  label: 'Ảnh',
                  sized: true,
                  required: true,
                },
                localized('alt', 'Mô tả ảnh', {
                  help: 'Đọc lên cho người dùng trình đọc màn hình.',
                }),
              ],
            },
          },
        ],
      },
    ],
  },
  {
    id: 'release',
    label: 'Phát hành',
    sections: [
      {
        title: 'Nơi tải và sử dụng',
        fields: [
          {
            type: 'select',
            key: 'status',
            label: 'Trạng thái',
            help: 'Website chỉ hiện nút tải khi dự án đã phát hành và có địa chỉ bên dưới.',
            options: [
              { value: 'coming_soon', label: 'Sắp ra mắt' },
              { value: 'live', label: 'Đã phát hành' },
            ],
          },
          {
            type: 'list',
            key: 'stores',
            label: 'Nơi tải',
            help: 'Nơi chưa có địa chỉ vẫn được nêu tên trên trang, không có nút.',
            itemLabel: 'Nơi tải',
            max: STORES.length,
            of: {
              type: 'group',
              key: '',
              label: 'Nơi tải',
              fields: [
                {
                  type: 'select',
                  key: 'store',
                  label: 'Nơi',
                  options: STORES.map(({ value, label }) => ({ value, label })),
                },
                text('url', 'Địa chỉ', {
                  format: 'url',
                  placeholder: 'https://',
                }),
              ],
            },
          },
          text('releaseUrl', 'Bản cài mới nhất', {
            format: 'url',
            placeholder: 'https://…/latest.json',
            pattern: {
              test: /^https:\/\//,
              message: 'Địa chỉ phải bắt đầu bằng https://',
            },
            help: 'Tệp latest.json do lệnh phát hành của ứng dụng đẩy lên. Khi đọc được, website tự hiện nút tải bản mới nhất và coi dự án là đã phát hành.',
          }),
        ],
      },
      {
        title: 'Địa chỉ để dán vào cửa hàng',
        description:
          'Google Play Console và App Store Connect hỏi những địa chỉ này khi gửi ứng dụng lên.',
        fields: [
          {
            type: 'links',
            label: 'Địa chỉ',
            help: 'Chỉ mở được sau khi dự án đã công khai và xuất bản.',
            links: (item) => [
              { label: 'Trang giới thiệu', path: path(item) },
              {
                label: 'Chính sách quyền riêng tư',
                path: `${path(item)}/privacy-policy`,
              },
              { label: 'Điều khoản', path: `${path(item)}/terms` },
              { label: 'Xoá tài khoản', path: `${path(item)}/delete-account` },
            ],
          },
          {
            type: 'boolean',
            key: 'keepLegalPages',
            label: 'Giữ trang pháp lý khi ẩn dự án',
            help: 'Bật khi đã dán các địa chỉ trên vào cửa hàng. Đường dẫn của dự án cũng không đổi được nữa.',
          },
        ],
      },
    ],
  },
  {
    id: 'legal',
    label: 'Pháp lý',
    sections: [
      {
        title: 'Định danh và ngày chính sách',
        description: MATCH_STORES,
        fields: [
          text('packageName', 'Mã ứng dụng', {
            placeholder: 'com.example.app',
            help: 'Package name của Android hoặc Bundle ID của Apple. Để trống nếu không có.',
          }),
          text('policyUpdatedAt', 'Ngày cập nhật chính sách', {
            format: 'date',
            help: 'Ngày in trên các trang pháp lý. Đổi khi nội dung pháp lý đổi.',
          }),
        ],
      },
      {
        title: 'Khai báo',
        description: MATCH_STORES,
        fields: [
          { type: 'boolean', key: 'containsAds', label: 'Có quảng cáo' },
          {
            type: 'boolean',
            key: 'inAppPurchases',
            label: 'Có mua trong ứng dụng',
          },
          { type: 'boolean', key: 'requiresAccount', label: 'Cần tài khoản' },
          { type: 'boolean', key: 'targetsChildren', label: 'Dành cho trẻ em' },
        ],
      },
      {
        title: 'Dữ liệu thu thập',
        description: IN_ENGLISH,
        fields: [
          {
            type: 'list',
            key: 'collectedData',
            label: 'Loại dữ liệu',
            help: 'Không có dòng nào thì chính sách ghi rằng dự án không thu thập thông tin cá nhân.',
            itemLabel: 'Loại dữ liệu',
            of: {
              type: 'group',
              key: '',
              label: 'Loại dữ liệu',
              fields: [
                text('type', 'Dữ liệu', { required: true }),
                text('purpose', 'Dùng để làm gì', { required: true }),
                {
                  type: 'boolean',
                  key: 'optional',
                  label: 'Người dùng có thể không cung cấp',
                },
              ],
            },
          },
          {
            type: 'choices',
            key: 'thirdPartyServices',
            label: 'Dịch vụ bên thứ ba',
            options: SERVICES,
          },
          {
            type: 'list',
            key: 'permissions',
            label: 'Quyền trên thiết bị',
            itemLabel: 'Quyền',
            of: {
              type: 'group',
              key: '',
              label: 'Quyền',
              fields: [
                text('name', 'Tên quyền', { required: true }),
                text('reason', 'Lý do cần', { required: true }),
              ],
            },
          },
        ],
      },
      {
        title: 'Xoá tài khoản',
        description: `Chỉ hiện trên trang khi bật "Cần tài khoản". ${IN_ENGLISH}`,
        fields: [
          {
            type: 'group',
            key: 'accountDeletion',
            label: 'Xoá tài khoản',
            fields: [
              textRows('inAppSteps', 'Các bước xoá trong ứng dụng', 'Bước'),
              textRows('deletedData', 'Dữ liệu sẽ bị xoá', 'Dữ liệu'),
              {
                type: 'list',
                key: 'retainedData',
                label: 'Dữ liệu còn giữ lại',
                itemLabel: 'Dữ liệu',
                of: {
                  type: 'group',
                  key: '',
                  label: 'Dữ liệu',
                  fields: [
                    text('data', 'Dữ liệu', { required: true }),
                    text('reason', 'Lý do', { required: true }),
                    text('period', 'Giữ trong bao lâu', { required: true }),
                  ],
                },
              },
              text('processingTime', 'Thời gian xử lý', {
                help: 'Câu trên trang là "Your account and data will be deleted …", ví dụ: within 30 days.',
              }),
            ],
          },
        ],
      },
    ],
  },
]

function badges(item: ContentObject): ContentBadge[] {
  return [
    item.published === true
      ? { label: 'Công khai', tone: 'success' }
      : { label: 'Đang ẩn' },
    item.status === 'live'
      ? { label: 'Đã phát hành' }
      : { label: 'Sắp ra mắt' },
    ...(item.featured === true ? [{ label: 'Nổi bật' }] : []),
  ]
}

const PUBLISHED_NEEDS = ['headline', 'shortDescription', 'description']

function rules(
  value: ContentObject,
  issue: (found: ContentIssue) => void
): void {
  const slugs = new Set<string>()
  let featured = false
  rowsOf(value, 'items').forEach((item, index) => {
    const at = (path: string, message: string) =>
      issue({ path: `items.${index}.${path}`, message })
    const slug = textOf(item.slug)
    if (slug !== '' && slugs.has(slug)) {
      at('slug', 'Đường dẫn này đã có dự án khác dùng')
    }
    slugs.add(slug)
    if (item.featured === true) {
      if (featured) at('featured', 'Chỉ một dự án được nổi bật')
      featured = true
    }
    const stores = rowsOf(item, 'stores')
    const hasAddress =
      stores.some(({ url }) => url !== '') || textOf(item.releaseUrl) !== ''
    if (item.status === 'live' && !hasAddress) {
      at('stores', 'Dự án đã phát hành cần ít nhất một địa chỉ tải')
    }
    stores.forEach(({ store }, row) => {
      if (stores.findIndex((other) => other.store === store) < row) {
        at(`stores.${row}.store`, 'Nơi này đã có ở trên')
      }
    })
    if (item.published !== true) return
    for (const key of PUBLISHED_NEEDS) {
      const { vi, en } = item[key] as LocalizedText
      if (vi === '' && en === '') {
        at(key, 'Hãy nhập ít nhất một ngôn ngữ trước khi công khai')
      }
    }
  })
}

export const apps = contentDocument({
  key: 'apps',
  label: 'Dự án',
  description:
    'Mọi dự án team giới thiệu, theo thứ tự hiện trên website. Mỗi dự án có trang riêng và các trang pháp lý của nó.',
  tabs: [
    {
      id: 'list',
      label: 'Dự án',
      sections: [
        {
          title: 'Danh sách dự án',
          fields: [
            pageList({
              key: 'items',
              label: 'Dự án',
              itemLabel: 'Dự án',
              pages: {
                titleKey: 'name',
                tabs,
                path,
                lock: (live) => {
                  const reason = addressLock(live)
                  return (
                    reason &&
                    `${reason} Muốn ẩn, hãy tắt "Công khai trên website".`
                  )
                },
                summary: (item) => ({
                  image: textOf(item.icon),
                  badges: badges(item),
                }),
              },
            }),
          ],
        },
      ],
    },
  ],
  empty: defaults.apps,
  rules,
})
