import type { ContentObject } from '~/lib/content-fields'
import { pageList } from '~/lib/content-fields'
import { contentDocument } from '../types'
import type { ModuleManifest } from '../types'
import { apps } from './apps'
import defaults from './defaults.json'
import {
  eyebrow,
  localized,
  localizedRows,
  rowsOf,
  text,
  textOf,
  textRows,
  title,
} from './shared'

/**
 * Everything the public website of Dol Dev Team says. `defaults.json` is the text the
 * website ships with: it is what visitors see until a document is published, so it is
 * also what the forms open with.
 */

const VISIBLE = {
  type: 'boolean',
  key: 'published',
  label: 'Công khai trên website',
} as const

/** Whether a list row shows on the website, in its line of the list */
function visibility(item: ContentObject) {
  return item.published === true
    ? { label: 'Công khai', tone: 'success' as const }
    : { label: 'Đang ẩn' }
}

const handle = {
  pattern: {
    test: /^@?\w{1,50}$/,
    message: 'Tài khoản phải có dạng @ten_tai_khoan',
  },
  placeholder: '@ten_tai_khoan',
}

const brand = contentDocument({
  key: 'brand',
  label: 'Thương hiệu',
  description:
    'Tên, logo và cách website xuất hiện trên công cụ tìm kiếm và khi được chia sẻ.',
  tabs: [
    {
      id: 'all',
      label: 'Thương hiệu',
      sections: [
        {
          title: 'Thương hiệu',
          fields: [
            {
              type: 'group',
              key: 'brand',
              label: 'Thương hiệu',
              fields: [
                text('name', 'Tên thương hiệu', {
                  required: true,
                  help: 'Hiện ở thanh điều hướng, đầu trang chủ, chân trang và cuối tiêu đề các trang con.',
                }),
                {
                  type: 'image',
                  key: 'logo',
                  label: 'Logo',
                  required: true,
                  help: 'Hiện ở thanh điều hướng và phần Giới thiệu. Nên dùng ảnh vuông.',
                },
                localized('description', 'Mô tả ngắn', {
                  required: true,
                  multiline: true,
                  help: 'Đoạn dưới tiêu đề trang chủ và ở chân trang.',
                }),
                localized('tagline', 'Khẩu hiệu', {
                  help: 'Lưu sẵn để dùng sau, hiện chưa hiển thị ở trang nào.',
                }),
              ],
            },
          ],
        },
        {
          title: 'Tìm kiếm và chia sẻ',
          description:
            'Công cụ tìm kiếm và mạng xã hội đọc bản tiếng Anh; nếu bản đó trống sẽ dùng bản tiếng Việt.',
          fields: [
            {
              type: 'group',
              key: 'seo',
              label: 'Tìm kiếm và chia sẻ',
              fields: [
                localized('title', 'Tiêu đề trang chủ', {
                  required: true,
                  multiline: true,
                  help: 'Hiện trên tab trình duyệt và trong kết quả tìm kiếm.',
                }),
                localized('description', 'Mô tả', {
                  multiline: true,
                  help: 'Đoạn ngắn dưới tiêu đề trong kết quả tìm kiếm.',
                }),
                {
                  type: 'image',
                  key: 'ogImage',
                  label: 'Ảnh khi chia sẻ',
                  help: 'Khổ ngang 1200 × 630 là vừa nhất. Để trống sẽ dùng ảnh mặc định của website.',
                },
                text('twitterCreator', 'Tài khoản X của tác giả', handle),
                text('twitterSite', 'Tài khoản X của website', handle),
              ],
            },
          ],
        },
      ],
    },
  ],
  empty: defaults.brand,
})

const home = contentDocument({
  key: 'home',
  label: 'Trang chủ',
  description: 'Chữ ở từng phần của trang chủ, từ trên xuống.',
  tabs: [
    {
      id: 'all',
      label: 'Trang chủ',
      sections: [
        {
          title: 'Phần mở đầu',
          description:
            'Tên phía trên tiêu đề và đoạn mô tả bên dưới lấy từ phần Thương hiệu.',
          fields: [
            {
              type: 'group',
              key: 'hero',
              label: 'Phần mở đầu',
              fields: [
                title('title'),
                localized('primaryCta', 'Nút chính', {
                  required: true,
                  help: 'Dẫn tới trang Sản phẩm.',
                }),
                localized('secondaryCta', 'Nút phụ', {
                  required: true,
                  help: 'Dẫn tới phần Giới thiệu.',
                }),
              ],
            },
          ],
        },
        {
          title: 'Dự án',
          description:
            'Phần đầu của danh sách. Đoạn mô tả cũng hiện ở trang Sản phẩm. Từng dự án bên dưới được sửa ở mục Dự án.',
          fields: [
            {
              type: 'group',
              key: 'projects',
              label: 'Dự án',
              fields: [
                eyebrow(),
                title('title'),
                localized('description', 'Mô tả', { multiline: true }),
              ],
            },
          ],
        },
        {
          title: 'Giới thiệu',
          fields: [
            {
              type: 'group',
              key: 'about',
              label: 'Giới thiệu',
              fields: [
                eyebrow(),
                title('title'),
                localized('description', 'Mô tả', { multiline: true }),
                {
                  type: 'list',
                  key: 'principles',
                  label: 'Nguyên tắc',
                  help: 'Danh sách đánh số 01, 02, 03 theo đúng thứ tự này.',
                  itemLabel: 'Nguyên tắc',
                  of: {
                    type: 'group',
                    key: '',
                    label: 'Nguyên tắc',
                    fields: [
                      localized('title', 'Tên nguyên tắc', { required: true }),
                      localized('text', 'Nội dung', {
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
          title: 'Kêu gọi liên hệ',
          description: 'Email và địa chỉ bên cạnh lấy từ mục Nhà phát triển.',
          fields: [
            {
              type: 'group',
              key: 'contactCta',
              label: 'Kêu gọi liên hệ',
              fields: [
                eyebrow(),
                title('title'),
                localized('description', 'Mô tả', { multiline: true }),
                localized('primaryCta', 'Nút chính', {
                  required: true,
                  help: 'Mở ứng dụng email của khách.',
                }),
                localized('secondaryCta', 'Nút phụ', {
                  required: true,
                  help: 'Dẫn tới trang Liên hệ.',
                }),
              ],
            },
          ],
        },
      ],
    },
  ],
  empty: defaults.home,
})

const portfolio = contentDocument({
  key: 'portfolio',
  label: 'Portfolio',
  description:
    'Trang Portfolio: lời giới thiệu, các dự án đã làm và công nghệ.',
  tabs: [
    {
      id: 'projects',
      label: 'Dự án đã làm',
      sections: [
        {
          title: 'Dự án đã làm',
          fields: [
            pageList({
              key: 'projects',
              label: 'Dự án đã làm',
              itemLabel: 'Dự án',
              pages: {
                titleKey: 'title',
                summary: (item) => ({
                  image: textOf((item.imagePreviews as unknown[])[0]),
                  badges: [visibility(item)],
                }),
                tabs: [
                  {
                    id: 'all',
                    label: 'Dự án',
                    sections: [
                      {
                        title: 'Dự án',
                        fields: [
                          text('title', 'Tên dự án', { required: true }),
                          localized('techLabel', 'Vai trò', {
                            help: 'Dòng nhỏ cạnh tên, như Mobile Developer.',
                          }),
                          localized('overview', 'Giới thiệu', {
                            multiline: true,
                          }),
                          VISIBLE,
                        ],
                      },
                      {
                        title: 'Hình ảnh và công nghệ',
                        fields: [
                          {
                            type: 'list',
                            key: 'imagePreviews',
                            label: 'Ảnh',
                            itemLabel: 'Ảnh',
                            min: 1,
                            max: 30,
                            of: {
                              type: 'image',
                              key: '',
                              label: 'Ảnh',
                              required: true,
                            },
                          },
                          {
                            type: 'references',
                            key: 'technologyIds',
                            label: 'Công nghệ',
                            help: 'Hiện theo thứ tự đã chọn. Thêm công nghệ mới ở tab Công nghệ.',
                            to: 'technologies',
                          },
                        ],
                      },
                      {
                        title: 'Liên kết',
                        fields: [
                          text('url', 'Trang dự án', {
                            format: 'url',
                            placeholder: 'https://',
                          }),
                          text('repoUrl', 'Mã nguồn', {
                            format: 'url',
                            placeholder: 'https://github.com/',
                            help: 'Để trống thì website không hiện nút này.',
                          }),
                        ],
                      },
                    ],
                  },
                ],
              },
            }),
          ],
        },
      ],
    },
    {
      id: 'technologies',
      label: 'Công nghệ',
      sections: [
        {
          title: 'Công nghệ',
          fields: [
            pageList({
              key: 'technologies',
              label: 'Công nghệ',
              itemLabel: 'Công nghệ',
              pages: {
                titleKey: 'title',
                summary: (item) => ({ image: textOf(item.imageUrl) }),
                tabs: [
                  {
                    id: 'all',
                    label: 'Công nghệ',
                    sections: [
                      {
                        title: 'Công nghệ',
                        fields: [
                          text('title', 'Tên', {
                            required: true,
                            help: 'Hiện khi rê chuột lên biểu tượng và trên thẻ dự án.',
                          }),
                          {
                            type: 'image',
                            key: 'imageUrl',
                            label: 'Biểu tượng',
                            required: true,
                            help: 'Hiện ở cỡ 36 × 36 px. Nên dùng ảnh vuông, nền trong suốt.',
                          },
                          text('url', 'Trang giới thiệu', {
                            format: 'url',
                            placeholder: 'https://',
                          }),
                        ],
                      },
                    ],
                  },
                ],
              },
            }),
          ],
        },
      ],
    },
    {
      id: 'intro',
      label: 'Giới thiệu',
      sections: [
        {
          title: 'Đầu trang Portfolio',
          fields: [
            {
              type: 'group',
              key: 'intro',
              label: 'Đầu trang',
              fields: [
                title('title'),
                localized('bio', 'Lời giới thiệu', { multiline: true }),
                {
                  type: 'image',
                  key: 'avatar',
                  label: 'Ảnh đại diện',
                  required: true,
                },
              ],
            },
          ],
        },
      ],
    },
  ],
  previewPath: '/portfolio',
  empty: defaults.portfolio,
  rules: (value, issue) => {
    const known = new Set(rowsOf(value, 'technologies').map(({ id }) => id))
    rowsOf(value, 'projects').forEach((project, index) => {
      const ids = project.technologyIds as string[]
      if (ids.some((id) => !known.has(id))) {
        issue({
          path: `projects.${index}.technologyIds`,
          message: 'Có công nghệ không còn trong danh sách, hãy bỏ chọn nó',
        })
      }
    })
  },
})

const contact = contentDocument({
  key: 'contact',
  label: 'Liên hệ',
  description: 'Trang liên hệ và các biểu tượng mạng xã hội.',
  tabs: [
    {
      id: 'page',
      label: 'Trang liên hệ',
      sections: [
        {
          title: 'Trang liên hệ',
          description:
            'Email, điện thoại và địa chỉ trên trang này lấy từ mục Nhà phát triển.',
          fields: [
            {
              type: 'group',
              key: 'page',
              label: 'Trang liên hệ',
              fields: [
                title('title'),
                localized('description', 'Mô tả', { multiline: true }),
                localizedRows(
                  'checklist',
                  'Nên ghi gì trong email',
                  'Mục',
                  'Để team trả lời được ngay. Website đánh số theo thứ tự này.'
                ),
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'links',
      label: 'Mạng xã hội',
      sections: [
        {
          title: 'Mạng xã hội',
          fields: [
            pageList({
              key: 'links',
              label: 'Mạng xã hội',
              itemLabel: 'Liên kết',
              pages: {
                titleKey: 'title',
                initial: { published: true },
                summary: (item) => ({
                  image: textOf(item.imageUrl),
                  badges: [visibility(item)],
                }),
                tabs: [
                  {
                    id: 'all',
                    label: 'Liên kết',
                    sections: [
                      {
                        title: 'Liên kết',
                        fields: [
                          text('title', 'Tên', {
                            required: true,
                            help: 'Đọc lên cho người dùng trình đọc màn hình, thay cho biểu tượng.',
                          }),
                          text('url', 'Địa chỉ', {
                            required: true,
                            format: 'contact',
                            placeholder: 'https://',
                            help: 'Địa chỉ https:// đầy đủ, hoặc mailto:ten@mien.com, tel:+84…',
                          }),
                          {
                            type: 'image',
                            key: 'imageUrl',
                            label: 'Biểu tượng',
                            required: true,
                            help: 'Hiện ở cỡ 20 × 20 px. Nên dùng ảnh vuông, nền trong suốt.',
                          },
                          VISIBLE,
                        ],
                      },
                    ],
                  },
                ],
              },
            }),
          ],
        },
      ],
    },
  ],
  previewPath: '/contact',
  empty: defaults.contact,
})

const developer = contentDocument({
  key: 'developer',
  label: 'Nhà phát triển',
  description:
    'Thông tin in trên chân trang, trang liên hệ và các trang pháp lý. Phải khớp với hồ sơ trên Google Play Console và App Store Connect: sửa ở đây thì sửa cả ở đó.',
  tabs: [
    {
      id: 'all',
      label: 'Nhà phát triển',
      sections: [
        {
          title: 'Hồ sơ nhà phát triển',
          fields: [
            {
              type: 'group',
              key: 'developer',
              label: 'Nhà phát triển',
              fields: [
                text('name', 'Tên nhà phát triển', {
                  required: true,
                  help: 'Tên đang hiện trên trang cửa hàng của ứng dụng.',
                }),
                text('legalName', 'Tên pháp lý', {
                  required: true,
                  help: 'Cá nhân hoặc tổ chức chịu trách nhiệm về ứng dụng.',
                }),
                text('email', 'Email', {
                  required: true,
                  format: 'email',
                  help: 'Cũng là nơi người dùng gửi yêu cầu xoá tài khoản.',
                }),
                text('phone', 'Số điện thoại', {
                  placeholder: '+84',
                  help: 'Để trống thì website không hiện dòng này.',
                  pattern: {
                    test: /^[+0-9 ()-]{5,32}$/,
                    message: 'Số điện thoại không hợp lệ',
                  },
                }),
                text('address', 'Địa chỉ', { required: true }),
                text('governingLaw', 'Luật áp dụng', {
                  required: true,
                  help: 'Viết bằng tiếng Anh: câu trên trang là “These Terms are governed by …”.',
                }),
                text('country', 'Quốc gia', {
                  required: true,
                  help: 'Chưa in trên trang nào, giữ để đối chiếu với cửa hàng.',
                }),
                text('website', 'Website', {
                  required: true,
                  format: 'url',
                  placeholder: 'https://',
                  help: 'Tên miền khai báo trên cửa hàng. AdMob tìm app-ads.txt ở đó.',
                }),
                textRows('adMobPublisherIds', 'Mã nhà xuất bản AdMob', 'Mã', {
                  placeholder: 'pub-1234567890123456',
                  help: 'Lấy ở AdMob > Settings > Account information. Mỗi mã thành một dòng trong app-ads.txt.',
                  pattern: {
                    test: /^pub-\d{16}$/,
                    message: 'Mã phải có dạng pub-1234567890123456',
                  },
                }),
              ],
            },
          ],
        },
      ],
    },
  ],
  previewPath: '/contact',
  empty: defaults.developer,
})

export const website: ModuleManifest = {
  id: 'website',
  name: 'Nội dung website',
  description:
    'Mọi chữ, hình và dự án trên website chung của Dol Dev Team. Website nhận nội dung mới ngay sau khi bạn xuất bản.',
  icon: 'website',
  actions: ['read', 'write', 'publish'],
  documents: [apps, home, brand, portfolio, contact, developer],
}
