import { configSchema } from '~/lib/app-config'
import type { AppConfig, ConfigBox, ConfigKind } from '~/lib/app-config'
import { IDENTIFIER_RULE, isAppIdentifier } from '~/lib/app-tables'
import type {
  ContentField,
  ContentIssue,
  ContentObject,
} from '~/lib/content-fields'
import { pageList } from '~/lib/content-fields'
import { repeated, rowsOf, text, textOf } from '../makers'
import { contentDocument } from '../types'
import type { ModuleManifest } from '../types'

/**
 * Configuration an app already reads from its own database, one row per version. What
 * the form has, and where a new version goes, is declared here: an app with plans or
 * limits of its own needs no code in this panel.
 */

/** Names in JSON the app reads, with no way to reach an object's own machinery */
const JSON_KEY = {
  test: /^(?!__)[A-Za-z_][A-Za-z0-9_-]{0,62}$/,
  message: 'Tên chỉ gồm chữ không dấu, số, dấu gạch ngang và gạch dưới',
}
const NUMBER = {
  test: /^-?\d{1,15}(?:\.\d{1,6})?$/,
  message: 'Hãy nhập một số, phần thập phân sau dấu chấm',
}

const KINDS: { value: ConfigKind; label: string }[] = [
  { value: 'integer', label: 'Số nguyên' },
  { value: 'number', label: 'Số thập phân' },
  { value: 'boolean', label: 'Bật hoặc tắt' },
  { value: 'select', label: 'Một trong vài giá trị' },
  { value: 'text', label: 'Chữ' },
]

const BOX_FIELDS: ContentField[] = [
  text('key', 'Tên trong JSON', {
    required: true,
    pattern: JSON_KEY,
    placeholder: 'maxDevices',
    help: 'App đọc đúng tên này. Đổi tên thì bản app đã phát hành không thấy giá trị nữa.',
  }),
  text('label', 'Tên hiển thị', { required: true, maxLength: 80 }),
  text('help', 'Giải thích', { multiline: true, maxLength: 300 }),
  { type: 'select', key: 'kind', label: 'Kiểu', options: KINDS },
  text('emptyMeans', 'Để trống nghĩa là', {
    maxLength: 60,
    placeholder: 'Không giới hạn',
    help: 'Có nội dung thì ô này được để trống, và app nhận null. Không điền thì ô bắt buộc nhập.',
  }),
  text('unit', 'Đơn vị khi nhập', { maxLength: 20, placeholder: 'MB/s' }),
  text('scale', 'Nhân với khi lưu', {
    pattern: NUMBER,
    placeholder: '1048576',
    help: 'Nhập MB mà app đọc byte thì điền 1048576. Để trống thì lưu đúng số đã nhập. Có nhân thì kết quả được làm tròn thành số nguyên.',
  }),
  text('min', 'Nhỏ nhất', { pattern: NUMBER, help: 'Theo đơn vị khi nhập.' }),
  text('max', 'Lớn nhất', { pattern: NUMBER, help: 'Theo đơn vị khi nhập.' }),
  {
    type: 'list',
    key: 'options',
    label: 'Các giá trị được chọn',
    help: 'Chỉ dùng cho kiểu "Một trong vài giá trị".',
    itemLabel: 'Giá trị',
    of: {
      type: 'group',
      key: '',
      label: 'Giá trị',
      fields: [
        text('value', 'Giá trị lưu', { required: true, maxLength: 200 }),
        text('label', 'Tên hiển thị', { required: true, maxLength: 80 }),
      ],
    },
  },
]

const configs = pageList({
  key: 'configs',
  label: 'Các cấu hình',
  itemLabel: 'Cấu hình',
  max: 30,
  pages: {
    titleKey: 'label',
    tabs: [
      {
        id: 'config',
        label: 'Cấu hình',
        sections: [
          {
            title: 'Cách hiện',
            fields: [
              text('label', 'Tên hiển thị', { required: true, maxLength: 80 }),
              text('key', 'Mã trong địa chỉ trang', {
                required: true,
                pattern: {
                  test: /^[a-z][a-z0-9-]{0,39}$/,
                  message: 'Mã chỉ gồm chữ thường, số và dấu gạch ngang',
                },
                placeholder: 'han-muc-goi',
              }),
              text('description', 'Cấu hình này đổi gì', {
                multiline: true,
                maxLength: 400,
                help: 'Nói rõ bao lâu thì app nhận bản mới.',
              }),
            ],
          },
          {
            title: 'Nơi app đọc',
            description:
              'Một bảng trong cơ sở dữ liệu của app, mỗi dòng là một phiên bản. Xuất bản là thêm một dòng: không dòng cũ nào bị sửa.',
            fields: [
              text('table', 'Tên bảng', {
                required: true,
                pattern: IDENTIFIER_RULE,
                placeholder: 'app_configs',
              }),
              text('versionColumn', 'Cột số phiên bản', {
                required: true,
                pattern: IDENTIFIER_RULE,
                placeholder: 'version',
                help: 'Cơ sở dữ liệu tự tăng số này. App dùng dòng có số lớn nhất.',
              }),
              text('valueColumn', 'Cột chứa cấu hình', {
                required: true,
                pattern: IDENTIFIER_RULE,
                placeholder: 'config',
                help: 'Cột kiểu jsonb.',
              }),
              text('noteColumn', 'Cột ghi chú', { pattern: IDENTIFIER_RULE }),
              text('timeColumn', 'Cột giờ tạo', { pattern: IDENTIFIER_RULE }),
            ],
          },
          {
            title: 'Khi chưa có phiên bản nào',
            fields: [
              text('initial', 'Giá trị app đang dùng', {
                multiline: true,
                help: 'JSON giống một phiên bản, đủ mọi ô. Form mở ra với các giá trị này, và lấy từ đây ô nào phiên bản đang dùng chưa có. Để trống nếu không biết.',
              }),
            ],
          },
        ],
      },
      {
        id: 'boxes',
        label: 'Các ô nhập',
        sections: [
          {
            title: 'Vị trí trong JSON',
            fields: [
              text('path', 'Nằm dưới', {
                pattern: {
                  test: /^(?!__)[A-Za-z_][A-Za-z0-9_-]*(?:\.(?!__)[A-Za-z_][A-Za-z0-9_-]*){0,4}$/,
                  message: 'Các tên nối nhau bằng dấu chấm, như tiers hoặc a.b',
                },
                placeholder: 'tiers',
                help: 'Để trống nếu các ô nằm ngay ngoài cùng.',
              }),
              {
                type: 'list',
                key: 'variants',
                label: 'Lặp lại cho từng',
                help: 'Dùng khi mỗi gói, mỗi vùng… có cùng các ô với giá trị riêng. Để trống nếu chỉ có một bộ.',
                itemLabel: 'Mục',
                titleKey: 'label',
                max: 20,
                of: {
                  type: 'group',
                  key: '',
                  label: 'Mục',
                  fields: [
                    text('key', 'Tên trong JSON', {
                      required: true,
                      pattern: JSON_KEY,
                      placeholder: 'free',
                    }),
                    text('label', 'Tên hiển thị', {
                      required: true,
                      maxLength: 80,
                    }),
                  ],
                },
              },
            ],
          },
          {
            title: 'Các ô',
            description:
              'Phải đủ mọi giá trị app đọc: một phiên bản mới chỉ có đúng những ô này.',
            fields: [
              {
                type: 'list',
                key: 'boxes',
                label: 'Các ô',
                itemLabel: 'Ô',
                titleKey: 'label',
                min: 1,
                max: 60,
                of: { type: 'group', key: '', label: 'Ô', fields: BOX_FIELDS },
              },
            ],
          },
        ],
      },
    ],
    summary: (item) => ({
      badges: [{ label: textOf(item.table) || 'Chưa có bảng' }],
    }),
  },
})

function parseJson(value: unknown): unknown {
  try {
    return JSON.parse(textOf(value))
  } catch {
    return undefined
  }
}

const numberOr = <T>(value: unknown, fallback: T): number | T =>
  textOf(value) === '' ? fallback : Number(value)

function toBox(value: ContentObject): ConfigBox {
  const kind = value.kind as ConfigKind
  const isNumber = kind === 'integer' || kind === 'number'
  return {
    key: textOf(value.key),
    label: textOf(value.label),
    help: textOf(value.help),
    kind,
    unit: isNumber ? textOf(value.unit) : '',
    scale: isNumber ? numberOr(value.scale, 1) : 1,
    min: isNumber ? numberOr(value.min, null) : null,
    max: isNumber ? numberOr(value.max, null) : null,
    emptyMeans: textOf(value.emptyMeans),
    options: rowsOf(value, 'options').map((option) => ({
      value: textOf(option.value),
      label: textOf(option.label),
    })),
  }
}

function toConfig(row: ContentObject): AppConfig {
  return {
    id: textOf(row.id),
    key: textOf(row.key),
    label: textOf(row.label),
    description: textOf(row.description),
    table: textOf(row.table),
    versionColumn: textOf(row.versionColumn),
    valueColumn: textOf(row.valueColumn),
    noteColumn: textOf(row.noteColumn),
    timeColumn: textOf(row.timeColumn),
    path: textOf(row.path).split('.').filter(Boolean),
    variants: rowsOf(row, 'variants').map((variant) => ({
      key: textOf(variant.key),
      label: textOf(variant.label),
    })),
    boxes: rowsOf(row, 'boxes').map(toBox),
    initial: parseJson(row.initial),
  }
}

/** Rules no single box can check */
function checkConfigs(
  value: ContentObject,
  issue: (found: ContentIssue) => void
): void {
  const rows = rowsOf(value, 'configs')
  for (const index of repeated(rows.map(({ key }) => textOf(key)))) {
    issue({ path: `configs.${index}.key`, message: 'Mã này đã được dùng' })
  }
  rows.forEach((row, index) => {
    const at = (path: string) => `configs.${index}.${path}`
    const before = `configs.${index}`
    let isSound = true
    const refuse = (path: string, message: string) => {
      isSound = false
      issue({ path, message })
    }
    if (textOf(row.table) !== '' && !isAppIdentifier(textOf(row.table))) {
      refuse(at('table'), 'Tên bắt đầu bằng cp_ là của trang quản trị')
    }
    const COLUMNS = ['versionColumn', 'valueColumn', 'noteColumn', 'timeColumn']
    for (const column of repeated(COLUMNS.map((key) => textOf(row[key])))) {
      refuse(at(COLUMNS[column]), 'Cột này đã dùng cho việc khác ở trên')
    }
    for (const key of ['variants', 'boxes']) {
      const keys = rowsOf(row, key).map((item) => textOf(item.key))
      for (const position of repeated(keys)) {
        refuse(
          `${before}.${key}.${position}.key`,
          'Tên này đã được dùng ở trên'
        )
      }
    }
    rowsOf(row, 'boxes').forEach((box, position) => {
      const path = (key: string) => `${before}.boxes.${position}.${key}`
      const { kind, min, max, scale, options } = toBox(box)
      if (kind === 'select' && options.length === 0) {
        refuse(path('options'), 'Hãy thêm các giá trị')
      }
      if (min !== null && max !== null && min > max) {
        refuse(path('max'), 'Số lớn nhất phải từ số nhỏ nhất trở lên')
      }
      if (!(scale > 0)) refuse(path('scale'), 'Số nhân phải lớn hơn 0')
    })
    // Not worth asking before the boxes it is checked against make sense
    if (textOf(row.initial) === '' || !isSound) return
    const config = toConfig(row)
    if (config.initial === undefined) {
      refuse(at('initial'), 'JSON chưa đúng cú pháp')
      return
    }
    const parsed = configSchema(config).safeParse(config.initial)
    if (!parsed.success) {
      const [{ path, message }] = parsed.error.issues
      refuse(
        at('initial'),
        `Không khớp với các ô đã khai báo${
          path.length > 0 ? ` ở ${path.join('.')}` : ''
        }: ${message}`
      )
    }
  })
}

export const schemasDocument = contentDocument({
  key: 'schemas',
  label: 'Khai báo cấu hình',
  description:
    'Những cấu hình app đọc từ cơ sở dữ liệu của chính nó, và form để sửa từng cấu hình.',
  isInternal: true,
  tabs: [
    {
      id: 'configs',
      label: 'Các cấu hình',
      sections: [
        {
          title: 'Các cấu hình',
          description:
            'Cho app đã có sẵn bảng cấu hình riêng. App mới nên đọc module Cấu hình từ xa.',
          fields: [configs],
        },
      ],
    },
  ],
  empty: { configs: [] },
  rules: checkConfigs,
})

/** The declared configurations, ready to use */
export function readConfigs(value: unknown): AppConfig[] {
  return rowsOf(schemasDocument.read(value), 'configs')
    .map(toConfig)
    .filter(
      ({ table, versionColumn, valueColumn, noteColumn, timeColumn, boxes }) =>
        boxes.length > 0 &&
        isAppIdentifier(table) &&
        [versionColumn, valueColumn, noteColumn, timeColumn]
          .filter((name, index) => index < 2 || name !== '')
          .every((name) => IDENTIFIER_RULE.test.test(name))
    )
}

export const customConfig: ModuleManifest = {
  id: 'custom-config',
  name: 'Cấu hình riêng',
  description:
    'Xuất bản phiên bản mới cho cấu hình mà app đọc từ cơ sở dữ liệu của nó.',
  icon: 'gauge',
  actions: ['read', 'write', 'publish'],
  documents: [schemasDocument],
}
