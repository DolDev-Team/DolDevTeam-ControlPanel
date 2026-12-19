# Admin kit

Import everything from `~/components/admin/ui`, in client and server components alike; the barrel contains no `server-only` code. This folder holds the primitives (button, field, dialog and so on) and the form behaviour described here. Design rules live in `src/styles/admin.css`.

## A complete form

```tsx
'use client'

import { FormProvider } from 'react-hook-form'
import {
  adminFetch,
  FormSection,
  PageHeader,
  SaveBar,
  TextField,
  useAdminForm,
} from '~/components/admin/ui'

export function ExampleForm({ slug, initial, updatedAt }: Props) {
  const f = useAdminForm({
    schema,
    initial,
    updatedAt,
    draftKey: `example:${slug}`,
    save: (value, { expectedUpdatedAt }) =>
      adminFetch<{ updatedAt: string }>(`/projects/${slug}/example`, {
        method: 'PATCH',
        body: { ...value, expectedUpdatedAt },
      }),
  })

  return (
    <FormProvider {...f.form}>
      <form onSubmit={f.submit} noValidate>
        <PageHeader title='Ví dụ' savedAt={f.savedAt} />
        <FormSection title='Thông tin'>
          <TextField name='name' label='Tên' layout='row' required />
        </FormSection>
        <SaveBar {...f.saveBar} />
      </form>
    </FormProvider>
  )
}
```

The page checks the person, reads the data and passes it down, so the page stays async and the form stays sync. `src/components/admin/projects/settings/general-tab.tsx` is a real one.

That is all a form has to write. `useAdminForm` and `SaveBar` bring: zod validation with Vietnamese messages, the save bar, ⌘S / Ctrl+S, the 409 dialog, re-login on 401, the dirty guard, drafts, `router.refresh()` after a save and a success toast. `SaveBar` draws the conflict dialog and the draft banner, so it must always be rendered, inside the `<form>`. The bar is always on the page, with a quiet button until something changes. `saveLabel` names the button. `hideWhenClean` keeps the bar away until there is work to save: in a dialog, whose footer has the buttons, and on a tab that shows a list.

`FormSection` is already a card, so do not wrap it in `Card`. Sections in a row space themselves, so do not put them in a grid with a gap.

## A form in a dialog

`FormDialog` is a form that opens over a list, and the way every dangerous action is confirmed. It takes `schema`, `initial`, `run` and `onDone`, and keeps every refusal of the server inside the dialog. With `confirmAs={email}` it asks for that person's own password, in the schema's `currentPassword` (`stepUpShape` in `~/lib/auth-schema`). Mount it through `useDialogState`, which gives each opening a fresh form and keeps the content through the exit animation:

```tsx
const action = useDialogState<Action>()
// ...
{
  action.state?.value.kind === 'rename' && (
    <FormDialog
      key={action.state.session}
      open={action.state.open}
      onClose={action.hide}
      onDone={action.hide}
      title='Đổi tên'
      confirmLabel='Đổi tên'
      schema={schema}
      initial={{ name: row.name }}
      run={(value, expected) => save(value, expected ?? row.updatedAt)}
    >
      <TextField name='name' label='Tên' required />
    </FormDialog>
  )
}
```

After deleting a row, call `focusMainAfterDialog()`: the button that opened the dialog is gone. `asInlineFailure(error)` does the same keeping-inside for a section that is not a dialog.

## useAdminForm

| Option                               | Meaning                                                                                                               |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `schema`                             | The shared zod schema, the same one the route uses                                                                    |
| `initial`, `updatedAt`               | Server values and their concurrency token. `null` for a section with no row or for a new record                       |
| `save(value, { expectedUpdatedAt })` | Receives the parsed values. Returns `{ updatedAt }`. Let `AdminApiError` propagate: the hook knows what to do with it |
| `draftKey`                           | Turns on drafts. `'project:<id>'`. Leave it out on forms holding passwords                                            |
| `tabOfField(path)`                   | Which tab a field lives on, for error counts and the jump. Called with `''` for the first tab                         |
| `tabLabels`                          | `{ content: 'Nội dung' }`, for the sentence 'Còn 2 lỗi ở tab Nội dung'. Without it, tab values are shown as they are  |
| `defaultTab`                         | Overrides `tabOfField('')`                                                                                            |
| `onSaved(value, result)`             | After a successful save, for example to redirect a create form                                                        |
| `savedToast`                         | The toast after a save. Default 'Đã lưu thay đổi'; `null` shows none. A function gets the values: `Đã thêm ${name}`   |

Returns `form`, `submit`, `saving`, `dirty`, `savedAt`, `reset`, `activeTab`, `setActiveTab`, `tabErrors`, `errorSummary`, `saveBar`, `conflict`.

What happens on a failed save:

- `conflict` (409): dialog 'Hậu vừa cập nhật lúc 22:31' with Tải lại (takes the new version through `router.refresh()`) and Ghi đè.
- `fieldErrors`: set on the fields through the same path as local errors, including the tab jump. `fieldErrors.root` shows in the save bar.
- Anything else: a short toast, with the full sentence in the save bar. The form keeps everything.

A save first waits for fields still holding text the form has not got, such as an address still being checked (`pending-fields.ts`; the image field uses it). If one refuses, the save stops, its tab opens, that field takes focus and the save bar says why. Hoàn tác, Tải lại and restoring a draft let go of that text too, through the field's `discard`.

## Tabs

```tsx
const f = useAdminForm({
  // ...
  tabOfField: (path) => (path.startsWith('platforms') ? 'platforms' : 'info'),
  tabLabels: { info: 'Thông tin', platforms: 'Nền tảng' },
})

<Tabs
  value={f.activeTab}
  onValueChange={f.setActiveTab}
  items={[
    { value: 'info', label: 'Thông tin', errorCount: f.tabErrors.info },
    { value: 'platforms', label: 'Nền tảng', errorCount: f.tabErrors.platforms },
  ]}
>
  <TabPanel value='info'>...</TabPanel>
  <TabPanel value='platforms'>...</TabPanel>
</Tabs>
```

An invalid save goes to the first error in page order: its tab opens, its field takes focus. Nothing else is needed, as long as every field is drawn by a kit component or has `name` or `data-field` matching its path.

Tabs that hold separate forms, rather than parts of one, use `useTabParam(tabs)`: it keeps the open tab in the address as `?tab=`.

## Fields

All need `FormProvider` around them.

- `TextField`, `TextareaField`, `SelectField`, `SwitchField`: `name` is the dotted form path. `layout='row'` is the settings row.
- On a field the schema lets be null, pass `emptyAs='null'` so that clearing it returns the form to clean.
- `RepeatableField`: works for objects (`name={`roles.${i}.role`}`) and plain strings (`name={`ids.${i}`}`). `renderItem` draws one row by index. `itemLabel='Vai trò'` names the rows 'Vai trò 1'. For rows with many fields pass `titleOf`: each row is then named by it and folded until opened, and a new row or one with an error opens by itself.
- `writeListValue(form, name, next)`: writes a whole list from your own widget. A plain `setValue` with an empty list leaves `isDirty` stale.
- `LocalizedField`: one text in Vietnamese and English, with `below` for a preview such as `TitlePreview`.
- `SortableList`: rows people drag by a grip, or move with its buttons. It holds no form values: `onReorder` gets the ids in their new order.
- `ImageField` in `../media/image-field.tsx` takes an address, an upload or a pick from the project's library. It needs a `MediaProvider` above it, which the content editor has.
- Structured content does not draw these by hand: describe it with `contentDocument` and `../documents/content-field.tsx` picks the field. See `docs/add-a-module.md`.
- `PasswordField` has the show button and the right autocomplete. `required={false}` where leaving it empty keeps the old one. `Checkbox` is the bare box with its label.
- `SlugField` in `../projects/slug-field.tsx` follows a name until someone writes a code of their own.

## Calling the API without a form

```tsx
const revisions = await adminFetch<RevisionView[]>(`${path}/revisions`)
await adminFetch(`/projects/${slug}`, {
  method: 'PATCH',
  body: { isArchived: true, expectedUpdatedAt },
})
```

Paths are relative to `/api/admin`. Failures throw `AdminApiError` with `status`, `code`, `message` (Vietnamese, safe to show), `fieldErrors` and `details`. Use `errorMessage(error)` when the value may be anything. Non-JSON answers and lost connections become the same error type. A 401 waits for the re-login dialog and retries once; pass `retryOn401: false` on calls that must not do that.

## Guarding work outside useAdminForm

```tsx
const { requestLeave } = useDirtyGuard(dirty, { onSave, onDiscard })
```

Clicks on `<a>` and Back are caught for you, so links need no change, including `next/link`. New tabs, ⌘-clicks, downloads and same-page anchors pass through. `requestLeave(() => router.push(...))` is for navigation from code, and `guardLeave(run)` is the same for code with no form of its own, such as logging out. A jump of several steps from the browser's history menu passes the guard, and the work comes back as a draft. The dialog is drawn by `ReloginProvider`, which `AdminShell` renders; `useAdminForm` already calls this hook.

Lưu in the dialog on a form that creates stays on the way to where the person was going. Its `onSaved` checks `isSavingToLeave()` and opens the new record's editor only when the save came from the form's own button.

`useDraft(key, value, dirty)` returns `{ draft, dismiss, clear }`; `value` may be a function to avoid re-rendering on every key. Stored keys hold the signed-in person's id, set by `<DraftScope userId>` from the panel layout, so a page outside it stores nothing. An explicit logout calls `forgetAllDrafts()`, and other open tabs stop writing as well; a 401 does not, because keeping the form through a re-login is what drafts are for. Any login calls `resumeDrafts(userId)`, which starts them again in the tabs of that account.

## Keyboard and text

- Any Enter handler you write: `if (isComposingEnter(event)) return`, or Telex loses the syllable.
- Print shortcuts with `useShortcutLabel('S')` in components, so server and client agree. `shortcutLabel` is for event handlers.
- `RelativeTime value={iso}`: '3 phút trước', exact time in a tooltip.

## Long lists

Searching, filtering and paging all live in the address, so a view can be shared and Back works. The page reads them on the server:

- `SearchForm` puts the words in `?q=`, back on the first page. `keep` is the rest of the address, such as the environment.
- `QueryFilters` is a row of selects, one query parameter each. `anyLabel` is the choice that filters nothing.
- `Pager` draws nothing when all fits on one page. `href(page)` keeps the search and the filters. A page past the end shows an `EmptyState` with the way back, not an empty table.

## Primitives worth knowing

- `Field` hands `id`, `aria-invalid`, `aria-describedby` and `aria-required` to `Input`, `Textarea`, `Select` and `Switch`: write `<Field label='Tên' error={error}><Input /></Field>`.
- `Button` defaults to `type='button'`, so a submit button needs `type='submit'`. `loading` keeps focus and blocks clicks; add `keepLabel` to show the label beside the spinner. `IconButton` defaults to `ghost`.
- `ConfirmDialog` stays open and locked while `onConfirm` runs, closes when it resolves, and shows the thrown `Error.message` inline when it rejects. Only throw what is safe to show; `AdminApiError` is. It is built on the same Radix dialog as `Dialog`: do not import `@radix-ui/react-alert-dialog`, whose separate copy cannot pause the dialog behind it, so focus would stay there. `tone='quiet'` is the secondary button for giving up typed work.
- `EmptyState` draws the brand plate. `headingLevel={1}` where it is all the page has, as on a 404.
- `DataTableColumn` `width` sets a column in px from md up. With any width set the table stops sizing to its content, so long text truncates and the actions column can never leave the frame.
- `Dialog` and `ConfirmDialog` give focus back to what opened them. A `Menu` item may open a dialog, and a `Select` works inside one.
- `Menu`: an `href` under `/admin` uses `next/link`; any other opens a new tab.
- `PageHeader` `savedAt` takes an ISO string: '22:31' today, '22:31, 03/11' on other days.
- `toast({ title, description, tone })`: `tone` is `default`, `success` or `danger`. A danger toast stays 10 seconds, others 4. Something people must act on belongs on the page instead, as a failed connection test shows its reason in its row.

## Words

One term per thing, everywhere in the admin:

| Say                                               | Not                                                                |
| ------------------------------------------------- | ------------------------------------------------------------------ |
| Xoá, Huỷ (like hoá, khoá)                         | The older way to place the tone mark. `tests/source.test.ts` looks |
| Sao chép, Đã sao chép                             | Chép                                                               |
| Phiên đăng nhập                                   | Phiên làm việc                                                     |
| Người vận hành, for who signs in here             | Admin, which is one of the roles                                   |
| Người dùng app, for who uses an app               | Người dùng alone                                                   |
| Xuất bản, Bản nháp, Khôi phục                     | Publish, Draft, Rollback                                           |
| Môi trường, Nền tảng, Khoá, Kết nối               | Environment, Platform, Key, Connector                              |
| Lấy lại, Bỏ đi, for work kept on this device only | Bản nháp, which is what the server keeps                           |
| Hãy nhập …, Hãy chọn …, for a required field      | Không được để trống, Trường này là bắt buộc                        |
| Đã thêm X after a create, Đã xoá X after a delete | Đã lưu thay đổi, for a create                                      |

Project, Module, Staging and Production stay as they are: that is what people here call them.

A guard over typed work says the same in both places: 'Ở lại' and a secondary 'Bỏ thay đổi' (`tone='quiet'` on `ConfirmDialog`).

## Rules for pages

- Every page under `(panel)` begins with `await requireAdmin(...)` or `await requireProject(...)`, and a test checks it. A layout is not a guard: it does not run again when moving between pages.
- No `loading.tsx` under `(panel)`, and a test fails if one appears. It would turn the guard's 307 into a 200 and a wrong address's 404 into a 200. `NavigationBoundary` shows `SkeletonPage` when moving between pages; a full page load waits for the data instead.
- The shell keeps every panel page in one 920 px column, grids and tables included. Do not widen it.
- The page reads the data and passes it to sync components. Client components go in `src/components/admin/<area>/`.
- A list is a `DataTable` with one '…' `Menu` per row, whose label names the row. No inline edit and delete buttons.
- One brand fill per view: the add button is primary where the list is the whole page, secondary in a tab.
- What someone may not change stays visible and disabled, with one sentence saying why. What they may not see is left out, and its address is a 404.
- Navigation from code goes through `requestLeave`, or `navigateThroughGuard(href, push)` from `~/components/admin/shell/navigate` where no guard hook is at hand.
- The ⌘K palette links to `/admin/p/<slug>/settings?tab=<tab>`: a tab renamed there has to be renamed in `shell/palette.ts`.
- `useAdminForm` reads `?field=<path>` on load: it opens that field's tab and focuses it. The path must match the field's `name`; a page's own tabs still need `?tab=`.
- Admin CSS goes in `src/styles/admin.css` with the `adm-` prefix. Portals render outside `.admin-root`, so tokens sit on `.admin-root, .admin-portal`.
