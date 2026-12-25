import { describe, expect, test } from 'bun:test'
import {
  countUnder,
  dropReferences,
  readView,
  viewLabel,
  viewOfField,
  writeView,
} from '~/components/admin/documents/content-view'
import {
  contentSchema,
  diffContent,
  emptyObject,
  itemTitle,
  keepUnknown,
  lockedIssues,
  objectSchema,
  pageList,
  readObject,
} from '~/lib/content-fields'
import type {
  ContentField,
  ContentObject,
  ContentTab,
} from '~/lib/content-fields'
import { isCalendarDate, isContactUrl, isImageRef } from '~/lib/links'

/** A document with one of everything */

const people = pageList({
  key: 'people',
  label: 'Người',
  itemLabel: 'Người',
  pages: {
    titleKey: 'name',
    lock: (live) => (live.kept === true ? 'đang được giữ.' : null),
    tabs: [
      {
        id: 'main',
        label: 'Chính',
        sections: [
          {
            title: 'Chính',
            fields: [
              {
                type: 'text',
                key: 'name',
                label: 'Tên',
                required: true,
                lock: (live) => (live.kept === true ? 'Tên đã khoá' : null),
              },
              { type: 'boolean', key: 'kept', label: 'Giữ' },
            ],
          },
        ],
      },
      {
        id: 'more',
        label: 'Thêm',
        sections: [
          {
            title: 'Thêm',
            fields: [
              {
                type: 'references',
                key: 'skills',
                label: 'Kỹ năng',
                to: 'skills',
              },
            ],
          },
        ],
      },
    ],
  },
})

const skills = pageList({
  key: 'skills',
  label: 'Kỹ năng',
  itemLabel: 'Kỹ năng',
  pages: {
    titleKey: 'title',
    tabs: [
      {
        id: 'main',
        label: 'Chính',
        sections: [
          {
            title: 'Chính',
            fields: [{ type: 'text', key: 'title', label: 'Tên' }],
          },
        ],
      },
    ],
  },
})

const intro: ContentField[] = [
  { type: 'localized', key: 'title', label: 'Tiêu đề', required: true },
  { type: 'image', key: 'photo', label: 'Ảnh', sized: true },
  {
    type: 'choices',
    key: 'days',
    label: 'Ngày',
    options: [
      { value: 'mon', label: 'Thứ Hai' },
      { value: 'tue', label: 'Thứ Ba' },
    ],
  },
  {
    type: 'list',
    key: 'steps',
    label: 'Các bước',
    itemLabel: 'Bước',
    of: { type: 'text', key: '', label: 'Nội dung', required: true },
  },
]

const tabs: ContentTab[] = [
  { id: 'intro', label: 'Mở đầu', sections: [{ title: 'A', fields: intro }] },
  {
    id: 'people',
    label: 'Người',
    sections: [{ title: 'B', fields: [people, skills] }],
  },
]
const fields = [...intro, people, skills]

const value = (change: ContentObject = {}): ContentObject => ({
  ...emptyObject(fields),
  title: { vi: 'Chào', en: '' },
  ...change,
})
const person = (id: string, change: ContentObject = {}) => ({
  id,
  name: id.toUpperCase(),
  kept: false,
  skills: [],
  ...change,
})

describe('addresses in content', () => {
  test.each([
    'javascript:alert(1)',
    'data:image/svg+xml,<svg onload=alert(1)>',
    '//evil.example/x.png',
    '/\\evil.example/x.png',
    'https://user:pw@evil.example',
    '/api/revalidate',
    '/media/../api/x',
    '/%61pi/x',
    '/a\tb.png',
    'relative.png',
    '',
  ])('an image is never %j', (address) => {
    expect(isImageRef(address)).toBe(false)
  })

  test('an image is a web address or a file of the website', () => {
    expect(isImageRef('https://example.com/x.png')).toBe(true)
    expect(isImageRef('/icons/swift.svg')).toBe(true)
  })

  test('a contact link is an address, an email or a phone number', () => {
    for (const good of ['https://x.io', 'mailto:a@x.io', 'tel:+84 900 000']) {
      expect(isContactUrl(good)).toBe(true)
    }
    for (const bad of ['mailto:a@x.io?bcc=b@x.io', 'tel:abc', 'sms:+84900']) {
      expect(isContactUrl(bad)).toBe(false)
    }
  })

  test('a date is one on the calendar', () => {
    expect(isCalendarDate('2028-02-29')).toBe(true)
    expect(isCalendarDate('2026-02-29')).toBe(false)
    expect(isCalendarDate('2026-1-1')).toBe(false)
  })
})

describe('reading', () => {
  test('anything stored comes back whole, in the shape of today', () => {
    expect(readObject(fields, null)).toEqual(emptyObject(fields))
    expect(
      readObject(fields, {
        title: 'một chữ',
        photo: { url: '/a.png', width: '10' },
        days: ['tue', 'gone', 'mon'],
        steps: [1, 'hai'],
        people: [{ name: 'A' }, 'rác'],
        old: 'không còn',
        ['__proto__']: { x: 1 },
      })
    ).toEqual({
      title: { vi: '', en: '' },
      photo: { url: '/a.png', width: 0, height: 0 },
      days: ['mon', 'tue'],
      steps: ['', 'hai'],
      people: [person('item-1', { name: 'A' }), person('item-2', { name: '' })],
      skills: [],
    })
  })

  test('what was read is read the same again', () => {
    const once = readObject(fields, { people: [{ name: 'A' }], days: ['tue'] })
    expect(readObject(fields, once)).toEqual(once)
  })
})

describe('keeping what no field describes', () => {
  const shop: ContentField[] = [
    {
      type: 'group',
      key: 'page',
      label: 'Trang',
      fields: [
        { type: 'localized', key: 'title', label: 'Tiêu đề' },
        { type: 'image', key: 'photo', label: 'Ảnh', sized: true },
      ],
    },
    {
      type: 'list',
      key: 'links',
      label: 'Liên kết',
      itemLabel: 'Liên kết',
      of: {
        type: 'group',
        key: '',
        label: 'Liên kết',
        fields: [
          {
            type: 'select',
            key: 'place',
            label: 'Nơi',
            options: [
              { value: 'play', label: 'Play' },
              { value: 'web', label: 'Web' },
            ],
          },
          { type: 'text', key: 'url', label: 'Địa chỉ' },
        ],
      },
    },
    {
      type: 'choices',
      key: 'days',
      label: 'Ngày',
      options: [
        { value: 'mon', label: 'Thứ Hai' },
        { value: 'tue', label: 'Thứ Ba' },
      ],
    },
    people,
  ]
  const photo = { url: '/a.png', width: 1, height: 1 }
  const link = (place: string, url: string, extra: ContentObject = {}) => ({
    place,
    url,
    ...extra,
  })
  const stored = {
    page: {
      title: { vi: 'Chào', en: 'Hi', ja: 'やあ' },
      photo: { ...photo, blur: 'xyz' },
      tone: 'calm',
    },
    links: [
      link('play', '/play', { note: 1 }),
      link('steam', '/steam', { note: 2 }),
      link('web', '/web', { note: 3 }),
    ],
    days: ['mon', 'sun'],
    people: [person('a', { age: 30 }), person('b', { age: 40 })],
    tags: ['x'],
  }
  /** The stored value after a trip through a form that changes it */
  const saved = (change: (form: any) => void = () => undefined): any => {
    const form = structuredClone(readObject(shop, stored))
    change(form)
    return keepUnknown(shop, stored, form)
  }

  test('nothing is lost when nothing was changed', () => {
    expect(saved()).toEqual(stored)
    expect(keepUnknown(shop, null, readObject(shop, stored))).toEqual(
      readObject(shop, stored)
    )
  })

  test('a change stays, next to what was not shown', () => {
    const next = saved((form) => {
      form.page.title.vi = 'Xin chào'
      form.days = ['tue']
      form.people = [form.people[1], { ...form.people[0], name: 'An' }]
    })
    expect(next.page).toEqual({
      ...stored.page,
      title: { ...stored.page.title, vi: 'Xin chào' },
    })
    expect(next.days).toEqual(['tue', 'sun'])
    expect(next.people).toEqual([
      person('b', { age: 40 }),
      person('a', { name: 'An', age: 30 }),
    ])
  })

  test('what belonged to a row or a picture goes with it', () => {
    const next = saved((form) => {
      form.page.photo = { ...photo, url: '/b.png' }
      form.people = [form.people[1], person('new')]
      form.links = [form.links[2], form.links[0]]
    })
    expect(next.page.photo).toEqual({ ...photo, url: '/b.png' })
    expect(next.people).toEqual([person('b', { age: 40 }), person('new')])
    // Moved, and the one between them deleted
    expect(next.links).toEqual([stored.links[2], stored.links[0]])
  })

  test('an edited row without an id keeps its choice, not its other fields', () => {
    const edited = saved((form) => {
      form.links[1].url = '/new'
    })
    expect(edited.links).toEqual([
      stored.links[0],
      link('steam', '/new'),
      stored.links[2],
    ])
    const chosen = saved((form) => {
      form.links[1].place = 'web'
    })
    expect(chosen.links[1]).toEqual(link('web', '/steam'))
  })

  test('an older version only fills in fields, and never undoes a choice', () => {
    const draft = readObject(shop, {
      ...stored,
      links: [link('play', '/steam')],
    })
    const next = keepUnknown(shop, stored, draft, {
      fields: true,
      options: false,
    })
    expect(next).toMatchObject({ tags: ['x'], days: ['mon'] })
    expect((next.links as ContentObject[])[0].place).toBe('play')
  })
})

describe('checking', () => {
  const schema = objectSchema(fields)
  const problems = (change: ContentObject) => {
    const result = schema.safeParse(value(change))
    return result.success
      ? {}
      : Object.fromEntries(
          result.error.issues.map((issue) => [
            issue.path.join('.'),
            issue.message,
          ])
        )
  }

  test('text is trimmed and composed', () => {
    const parsed = schema.parse(
      value({ title: { vi: ' Vie\u0323\u0302t ', en: '' } })
    )
    expect(parsed.title).toEqual({ vi: 'Việt', en: '' })
  })

  test('every problem names its place', () => {
    expect(problems({})).toEqual({})
    expect(
      problems({
        title: { vi: ' ', en: '' },
        photo: { url: '/a.png', width: 0, height: 0 },
        steps: ['một', ''],
        people: [person('a'), person('b', { name: '' })],
      })
    ).toEqual({
      title: 'Hãy nhập ít nhất một ngôn ngữ',
      photo: 'Không đọc được kích thước của ảnh này, hãy chọn lại ảnh',
      'steps.1': 'Hãy nhập nội dung này',
      'people.1.name': 'Hãy nhập nội dung này',
    })
  })

  test('two rows with one id, an unknown field and an unknown choice', () => {
    expect(problems({ people: [person('a'), person('a')] })).toEqual({
      people: 'Có hai mục trùng mã, hãy xoá một mục rồi thêm lại',
    })
    expect(schema.safeParse(value({ extra: 1 })).success).toBe(false)
    expect(Object.keys(problems({ days: ['sun'] }))).toEqual(['days'])
  })

  test('a pattern matches the whole text, also across lines', () => {
    const id = contentSchema({
      type: 'text',
      key: 'id',
      label: 'Mã',
      pattern: { test: /^pub-\d{16}$/, message: 'Sai mã' },
    })
    expect(id.safeParse('pub-1234567890123456').success).toBe(true)
    expect(id.safeParse('pub-1234567890123456\nx, y').success).toBe(false)
  })
})

describe('what changed', () => {
  const lines = (before: ContentObject, after: ContentObject) =>
    diffContent(fields, value(before), value(after)).map(
      ({ label, before: old, after: next }) => `${label}: ${old} → ${next}`
    )

  test('texts by language, and nothing for equal versions', () => {
    expect(lines({}, {})).toEqual([])
    expect(lines({}, { title: { vi: 'Chào', en: 'Hi' } })).toEqual([
      'Tiêu đề (Tiếng Anh): Để trống → Hi',
    ])
  })

  test('a row put in the middle is one line, not all that follow', () => {
    expect(lines({ steps: ['a', 'c'] }, { steps: ['a', 'b', 'c'] })).toEqual([
      'Các bước › Bước 2: Chưa có → b',
    ])
    expect(
      lines({ steps: ['a', 'b', 'c'] }, { steps: ['a', 'x', 'c'] })
    ).toEqual(['Các bước › Bước 2: b → x'])
  })

  test('rows with a name: added, deleted, renamed and moved', () => {
    expect(
      lines(
        { people: [person('a'), person('b'), person('c')] },
        {
          people: [person('d'), person('c'), person('a', { name: 'An' })],
        }
      )
    ).toEqual([
      'Người › B: Đang có → Đã xoá',
      'Người › D: Chưa có → Thêm mới',
      'Người › An › Tên: A → An',
      'Người › Thứ tự: A, C → C, An',
    ])
  })

  test('references read as names', () => {
    const list = [{ id: 's1', title: 'Swift' }]
    expect(
      lines(
        { skills: list, people: [person('a')] },
        { skills: list, people: [person('a', { skills: ['s1', 'gone'] })] }
      )
    ).toEqual(['Người › A › Kỹ năng: Để trống → Swift, Mục không còn'])
  })

  test('a difference no field describes still gives a line', () => {
    expect(
      diffContent(fields, value({ odd: 1 }), value({ odd: 2 }))
    ).toHaveLength(1)
  })
})

describe('locks', () => {
  const live = value({ people: [person('a', { kept: true }), person('b')] })

  test('go by what is published, not by the draft', () => {
    expect(
      lockedIssues(
        fields,
        live,
        value({ people: [person('a', { name: 'Khác' }), person('b')] })
      )
    ).toEqual([{ path: 'people.0.name', message: 'Tên đã khoá' }])
    expect(
      lockedIssues(fields, live, value({ people: [person('b')] }))
    ).toEqual([{ path: 'people', message: 'Không xoá được A: đang được giữ.' }])
  })

  test('leave everything else alone', () => {
    expect(
      lockedIssues(
        fields,
        live,
        value({ people: [person('c'), person('a', { kept: true })] })
      )
    ).toEqual([])
  })
})

describe('where an error is shown', () => {
  test('a field of a row opens that row, on its tab', () => {
    expect(viewOfField(tabs, 'title.vi')).toBe('intro')
    expect(viewOfField(tabs, 'people')).toBe('people')
    expect(viewOfField(tabs, 'people.2.skills.0')).toBe('people:people:2:more')
    expect(viewOfField(tabs, 'unknown')).toBe('intro')
  })

  test('a view survives being written as text', () => {
    for (const view of [
      { tab: 'intro', item: null },
      { tab: 'people', item: { list: 'people', index: 3, tab: 'more' } },
    ]) {
      expect(readView(writeView(view))).toEqual(view)
    }
  })

  test('the save bar names the row and its tab', () => {
    const current = value({ people: [person('a', { name: '' })] })
    expect(viewLabel(tabs, 'intro', current)).toBe('Mở đầu')
    expect(viewLabel(tabs, 'people:people:0:more', current)).toBe(
      'Người 1 › Thêm'
    )
    expect(itemTitle(people, current.people, 4)).toBe('Người 5')
  })

  test('a tab counts the errors of its rows, not of its neighbour', () => {
    const errors = { people: 1, 'people:people:0:main': 2, peoples: 4 }
    expect(countUnder(errors, 'people')).toBe(3)
  })

  test('deleting a row forgets it where others pointed at it', () => {
    expect(
      dropReferences(
        fields,
        value({
          people: [person('a', { skills: ['s1', 's2'] }), person('b')],
        }),
        'skills',
        's1'
      )
    ).toEqual([{ path: 'people.0.skills', next: ['s2'] }])
  })
})
