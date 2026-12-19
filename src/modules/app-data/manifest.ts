import type {
  ContentField,
  ContentIssue,
  ContentObject,
} from '~/lib/content-fields'
import { pageList } from '~/lib/content-fields'
import {
  COLUMN_KIND_LABELS,
  COLUMN_KINDS,
  IDENTIFIER_RULE,
  isAppIdentifier,
} from '~/lib/app-tables'
import type { AppColumn, AppColumnKind, AppTable } from '~/lib/app-tables'
import { stableJson } from '~/lib/objects'
import { contentDocument } from '../types'
import type { ModuleManifest } from '../types'
import { repeated, rowsOf, text, textOf } from '../makers'

/**
 * Which tables of an app's database people may open here, and what is in them. Adding a
 * table, or a whole app, is filling in this form: no code knows any of their names.
 */

const COLUMN_FLAGS = [
  {
    value: 'key',
    label: 'Khoá của dòng',
    help: 'Giống khoá chính trong cơ sở dữ liệu. Khoá nhiều cột thì đánh dấu đủ các cột.',
  },
  { value: 'list', label: 'Hiện trong danh sách' },
  { value: 'nullable', label: 'Được để trống' },
  { value: 'fixed', label: 'Không sửa được sau khi thêm' },
  {
    value: 'user',
    label: 'Là ID người dùng app',
    help: 'Nối bảng này với trang của từng người dùng.',
  },
  {
    value: 'users-list',
    label: 'Hiện cạnh người dùng app',
    help: 'Chỉ dùng được khi mỗi người dùng có nhiều nhất một dòng.',
  },
]

const COLUMN_FIELDS: ContentField[] = [
  text('name', 'Tên cột', {
    required: true,
    pattern: IDENTIFIER_RULE,
    placeholder: 'user_id',
    help: 'Đúng như trong cơ sở dữ liệu, kể cả chữ hoa.',
  }),
  text('label', 'Tên hiển thị', { required: true, maxLength: 80 }),
  {
    type: 'select',
    key: 'kind',
    label: 'Kiểu',
    options: COLUMN_KINDS.map((value) => ({
      value,
      label: COLUMN_KIND_LABELS[value],
    })),
  },
  {
    type: 'choices',
    key: 'flags',
    label: 'Tính chất',
    options: COLUMN_FLAGS,
  },
  {
    type: 'select',
    key: 'fill',
    label: 'Khi thêm dòng mà để trống',
    none: 'Báo là chưa nhập',
    options: [
      { value: 'database', label: 'Cơ sở dữ liệu tự điền' },
      { value: 'panel', label: 'Trang quản trị tự tạo ID hoặc giờ hiện tại' },
    ],
  },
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
  text('maxLength', 'Số ký tự tối đa', {
    pattern: {
      test: /^[1-9]\d{0,4}$/,
      message: 'Hãy nhập một số nguyên dương',
    },
    help: 'Chỉ dùng cho kiểu "Chữ".',
  }),
  text('help', 'Giải thích dưới ô nhập', { multiline: true, maxLength: 300 }),
]

const tables = pageList({
  key: 'tables',
  label: 'Các bảng',
  itemLabel: 'Bảng',
  max: 100,
  pages: {
    titleKey: 'label',
    tabs: [
      {
        id: 'table',
        label: 'Bảng',
        sections: [
          {
            title: 'Bảng trong cơ sở dữ liệu',
            fields: [
              text('name', 'Tên bảng', {
                required: true,
                pattern: IDENTIFIER_RULE,
                placeholder: 'orders',
                help: 'Đúng như trong schema public của Supabase. Bảng phải cấp quyền cho service_role.',
              }),
              text('orderBy', 'Sắp theo cột', {
                pattern: IDENTIFIER_RULE,
                help: 'Để trống thì sắp theo khoá.',
              }),
              {
                type: 'select',
                key: 'direction',
                label: 'Thứ tự',
                options: [
                  { value: 'desc', label: 'Mới nhất hoặc lớn nhất trước' },
                  { value: 'asc', label: 'Cũ nhất hoặc nhỏ nhất trước' },
                ],
              },
            ],
          },
          {
            title: 'Cách hiện',
            fields: [
              text('label', 'Tên hiển thị', { required: true, maxLength: 80 }),
              text('description', 'Bảng này chứa gì', { maxLength: 300 }),
              text('note', 'Lưu ý khi sửa', {
                multiline: true,
                maxLength: 600,
                help: 'App tự làm gì với các dòng này, để người sửa biết thay đổi có giữ được không.',
              }),
              text('deleteNote', 'Lưu ý khi xoá một dòng', {
                multiline: true,
                maxLength: 600,
                help: 'Hiện trong hộp thoại xác nhận xoá.',
              }),
            ],
          },
          {
            title: 'Được làm gì',
            description:
              'Không đánh dấu việc nào thì bảng chỉ xem được. Mọi thay đổi đều hỏi lại mật khẩu và được ghi vào Nhật ký.',
            fields: [
              {
                type: 'choices',
                key: 'operations',
                label: 'Việc cho phép',
                options: [
                  { value: 'insert', label: 'Thêm dòng' },
                  { value: 'update', label: 'Sửa dòng' },
                  { value: 'delete', label: 'Xoá dòng' },
                ],
              },
              {
                type: 'boolean',
                key: 'ownerOnly',
                label: 'Chỉ chủ sở hữu mở được',
                help: 'Cho bảng trao quyền hoặc chứa thứ nhạy cảm. Người khác cũng không sửa được khai báo của bảng này.',
              },
            ],
          },
        ],
      },
      {
        id: 'columns',
        label: 'Cột',
        sections: [
          {
            title: 'Cột',
            description:
              'Chỉ cột khai báo ở đây mới được đọc. Cột chứa bí mật thì đừng khai báo.',
            fields: [
              {
                type: 'list',
                key: 'columns',
                label: 'Các cột',
                itemLabel: 'Cột',
                titleKey: 'label',
                min: 1,
                max: 100,
                of: {
                  type: 'group',
                  key: '',
                  label: 'Cột',
                  fields: COLUMN_FIELDS,
                },
              },
            ],
          },
        ],
      },
    ],
    initial: { operations: [] },
    summary: (item) => ({
      badges: [
        { label: textOf(item.name) || 'Chưa có tên bảng' },
        ...(item.ownerOnly === true
          ? [{ label: 'Chỉ chủ sở hữu', tone: 'warning' as const }]
          : []),
      ],
    }),
  },
})

/** Rules no single box can check */
function checkTables(
  value: ContentObject,
  issue: (found: ContentIssue) => void
): void {
  const rows = rowsOf(value, 'tables')
  for (const index of repeated(rows.map(({ name }) => textOf(name)))) {
    issue({
      path: `tables.${index}.name`,
      message: 'Bảng này đã được khai báo ở trên',
    })
  }
  rows.forEach((row, index) => {
    const at = (path: string) => `tables.${index}.${path}`
    const name = textOf(row.name)
    if (name !== '' && !isAppIdentifier(name)) {
      issue({
        path: at('name'),
        message:
          'Tên bắt đầu bằng cp_ là của trang quản trị, không mở được ở đây',
      })
    }
    const columns = rowsOf(row, 'columns')
    const names = columns.map((column) => textOf(column.name))
    for (const column of repeated(names)) {
      issue({
        path: at(`columns.${column}.name`),
        message: 'Cột này đã được khai báo ở trên',
      })
    }
    const orderBy = textOf(row.orderBy)
    if (orderBy !== '' && !names.includes(orderBy)) {
      issue({ path: at('orderBy'), message: 'Cột này chưa được khai báo' })
    }
    const operations = row.operations as string[]
    const flagsOf = (column: ContentObject) => column.flags as string[]
    const keys = columns.filter((column) => flagsOf(column).includes('key'))
    const changesRows = operations.some((item) => item !== 'insert')
    if (changesRows && keys.length === 0) {
      issue({
        path: at('columns'),
        message: 'Muốn sửa hoặc xoá dòng thì phải có ít nhất một cột là khoá',
      })
    }
    if (
      columns.filter((column) => flagsOf(column).includes('user')).length > 1
    ) {
      issue({
        path: at('columns'),
        message: 'Chỉ một cột được là ID người dùng app',
      })
    }
    columns.forEach((column, position) => {
      const flags = flagsOf(column)
      const path = (key: string) => at(`columns.${position}.${key}`)
      if (column.kind === 'select' && rowsOf(column, 'options').length === 0) {
        issue({ path: path('options'), message: 'Hãy thêm các giá trị' })
      }
      if (flags.includes('key') && flags.includes('nullable')) {
        issue({ path: path('flags'), message: 'Cột khoá không được để trống' })
      }
      if (flags.includes('user') && column.kind !== 'uuid') {
        issue({
          path: path('kind'),
          message: 'ID người dùng app phải có kiểu UUID',
        })
      }
      const isOnlyKey = keys.length === 1 && flagsOf(keys[0]).includes('user')
      if (flags.includes('users-list') && !isOnlyKey) {
        issue({
          path: path('flags'),
          message:
            'Muốn hiện cạnh người dùng app thì khoá của bảng phải là một mình cột ID người dùng app',
        })
      }
      if (
        column.fill === 'panel' &&
        column.kind !== 'uuid' &&
        column.kind !== 'timestamp'
      ) {
        issue({
          path: path('fill'),
          message: 'Chỉ tự tạo được ID dạng UUID và ngày giờ',
        })
      }
    })
  })
}

/** A table for owners, in either version, is theirs to declare as well */
function ownerTables(value: ContentObject): Map<unknown, ContentObject> {
  return new Map(
    rowsOf(value, 'tables')
      .filter(({ ownerOnly }) => ownerOnly === true)
      .map((row) => [row.id, row])
  )
}

export const tablesDocument = contentDocument({
  key: 'tables',
  label: 'Khai báo bảng',
  description:
    'Những bảng trong cơ sở dữ liệu của app mà trang này mở được, và từng cột có gì.',
  isInternal: true,
  tabs: [
    {
      id: 'tables',
      label: 'Các bảng',
      sections: [
        {
          title: 'Các bảng',
          description:
            'Bảng không khai báo ở đây thì không ai mở được từ trang này.',
          fields: [tables],
        },
      ],
    },
  ],
  empty: { tables: [] },
  rules: checkTables,
  refuse: ({ isOwner }, before, after) => {
    if (isOwner) return null
    const isSame =
      stableJson([...ownerTables(before).values()]) ===
      stableJson([...ownerTables(after).values()])
    return isSame
      ? null
      : 'Chỉ chủ sở hữu sửa được khai báo của bảng dành cho chủ sở hữu'
  },
})

function toColumn(value: ContentObject): AppColumn {
  const flags = value.flags as string[]
  return {
    name: textOf(value.name),
    label: textOf(value.label),
    help: textOf(value.help),
    kind: value.kind as AppColumnKind,
    isKey: flags.includes('key'),
    nullable: flags.includes('nullable'),
    isFixed: flags.includes('fixed'),
    inList: flags.includes('list'),
    isUser: flags.includes('user'),
    inUsers: flags.includes('users-list'),
    fill: value.fill as AppColumn['fill'],
    maxLength: Number(value.maxLength) || null,
    options: rowsOf(value, 'options').map((option) => ({
      value: textOf(option.value),
      label: textOf(option.label),
    })),
  }
}

/**
 * The declared tables, ready to use. A name that would be refused today is left out
 * even if an older version of these rules let it through.
 */
export function readTables(value: unknown): AppTable[] {
  return rowsOf(tablesDocument.read(value), 'tables')
    .map((row) => {
      const operations = row.operations as string[]
      const columns = rowsOf(row, 'columns').map(toColumn)
      const hasKey = columns.some(({ isKey }) => isKey)
      return {
        id: textOf(row.id),
        name: textOf(row.name),
        label: textOf(row.label),
        description: textOf(row.description),
        note: textOf(row.note),
        deleteNote: textOf(row.deleteNote),
        ownerOnly: row.ownerOnly === true,
        canInsert: operations.includes('insert'),
        canUpdate: hasKey && operations.includes('update'),
        canDelete: hasKey && operations.includes('delete'),
        orderBy: textOf(row.orderBy),
        isDescending: row.direction === 'desc',
        columns,
      }
    })
    .filter(
      ({ name, columns }) =>
        isAppIdentifier(name) &&
        columns.length > 0 &&
        columns.every((column) => IDENTIFIER_RULE.test.test(column.name))
    )
}

export const appData: ModuleManifest = {
  id: 'app-data',
  name: 'Dữ liệu app',
  description: 'Xem và sửa các bảng trong cơ sở dữ liệu của app.',
  icon: 'table',
  actions: ['read', 'data', 'write', 'publish'],
  documents: [tablesDocument],
}
