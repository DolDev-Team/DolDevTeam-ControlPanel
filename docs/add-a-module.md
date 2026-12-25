# Thêm một module

Một module là một *loại tính năng*: cấu hình từ xa, thông báo, license… Viết một lần, rồi mọi app bật hoặc tắt nó trong **Cài đặt project > Module**.

**Trước khi viết module, hãy chắc là bạn cần nó.** Thêm app, nền tảng, môi trường, khoá hay kết nối đều làm trên giao diện. Thêm một ô vào cấu hình có sẵn chỉ là thêm một field vào manifest của module đó.

Với app dùng Supabase, ba việc sau cũng **không cần viết module**, chỉ cần khai báo trên giao diện:

| Cần | Dùng |
|---|---|
| Xem, sửa một bảng của app | **Dữ liệu app > Khai báo bảng** |
| Sửa cấu hình mà app đọc từ một bảng có phiên bản của nó | **Cấu hình riêng > Khai báo cấu hình** |
| Quản lý tài khoản Supabase Auth của app | Bật **Người dùng app** và thêm kết nối |

Một app khác có cấu trúc giống nhau nhiều lần thì thêm mẫu điền sẵn vào `templates.ts` của `src/modules/app-data/` hoặc `src/modules/custom-config/`. Mẫu chỉ là dữ liệu, và test kiểm tra mọi mẫu đều xuất bản được.

## Cách nhanh: module gồm các ô nhập

Khai báo các ô, phần còn lại có sẵn: form, giá trị chung và ghi đè theo hệ điều hành, kiểm tra ở máy chủ, nháp, xuất bản, lịch sử, khôi phục, phân quyền, nhật ký, đường API, dòng trong thanh bên và trong ô Tìm nhanh.

**1.** Tạo `src/modules/support-info/manifest.ts`:

```ts
import { fieldsDocument } from '../types'
import type { ModuleManifest } from '../types'

const contact = fieldsDocument({
  key: 'contact',
  label: 'Liên hệ hỗ trợ',
  fields: [
    {
      key: 'helpUrl',
      label: 'Trang trợ giúp',
      help: 'Mở khi người dùng bấm Trợ giúp trong app.',
      type: 'url',
      placeholder: 'https://example.com/help',
    },
    { key: 'showChat', label: 'Hiện nút chat', type: 'boolean' },
  ],
})

export const supportInfo: ModuleManifest = {
  id: 'support-info',
  name: 'Hỗ trợ',
  description: 'Nơi người dùng tìm trợ giúp trong app.',
  icon: 'sliders',
  actions: ['read', 'write', 'publish'],
  documents: [contact],
}
```

**2.** Thêm nó vào `MODULES` trong `src/modules/registry.ts`:

```ts
export const MODULES: ModuleManifest[] = [remoteConfig, supportInfo]
```

**3.** Thêm màn hình của nó trong `src/modules/pages.tsx`. `DocumentsModulePage` vẽ được mọi module kiểu này:

```ts
'support-info': DocumentsModulePage,
```

**4.** Chạy `bun test` và `bun run type-check`. Có test báo nếu thiếu bước 3, trùng id hay đặt tên sai.

**5.** Bật module cho project trong **Cài đặt project > Module**. Không cần đổi cơ sở dữ liệu.

### Các kiểu ô

| `type` | Tuỳ chọn |
|---|---|
| `text` | `maxLength`, `placeholder` |
| `url` | `placeholder`; chỉ nhận `http://` và `https://` |
| `integer`, `number` | `min`, `max`, `unit` |
| `boolean` | |
| `select` | `options: { value, label }[]` |
| `datetime` | Lưu giờ UTC dạng ISO, người sửa nhập theo giờ máy mình |
| `version` | `1.2` hoặc `1.2.3`; so sánh bằng `src/lib/versions.ts` |
| `percentage` | Số nguyên từ 0 đến 100 |

Điều một ô không tự kiểm tra được, như giờ kết thúc phải sau giờ bắt đầu, đặt ở `rules` của `fieldsDocument`. Nó kiểm tra trên giá trị mà **từng nền tảng** thật sự nhận.

Kiểu mới thêm vào `FieldDef` và `fieldSchema` trong `src/lib/fields.ts`, và cách vẽ trong `src/components/admin/documents/config-field.tsx`.

### Những thứ không đổi được về sau

- **`id` của module** nằm trong địa chỉ trang, tên quyền và cơ sở dữ liệu.
- **`key` của document và field** là tên app đọc. Đổi tên là app đã phát hành không thấy giá trị nữa. Cần tên khác thì thêm ô mới và giữ ô cũ tới khi không còn bản app nào dùng.

Bỏ một field khỏi manifest thì trang quản trị không hiện nó nữa, và giá trị của nó biến mất khỏi app ở **lần xuất bản kế tiếp**, không có dòng nào báo trước. Vì vậy chỉ bỏ khi không còn bản app nào đọc nó. Các bản trong lịch sử vẫn khôi phục được.

### Quyền

`actions` quyết định những ô nào hiện trong phần sửa vai trò. `read` là xem, `write` là sửa nháp, `publish` là xuất bản và khôi phục, `support` dành cho thao tác với người dùng app, `data` dành cho sửa dữ liệu trong cơ sở dữ liệu của app. Vai trò Admin, Developer, Support và Viewer tự có quyền tương ứng ở module mới; riêng `data` chỉ Admin có. Vai trò tự tạo thì không: chủ sở hữu phải tích thêm.

### Icon mới

Thêm tên vào `ModuleIcon` trong `src/modules/types.ts`, rồi chọn icon lucide cho tên đó trong `src/components/admin/shell/icons.ts`. TypeScript báo nếu thiếu một trong hai.

## Cách nhanh thứ hai: module gồm nội dung

Khi thứ cần quản lý là chữ hai ngôn ngữ, ảnh hay danh sách, dùng `contentDocument` thay cho `fieldsDocument`. Nó không có giá trị theo hệ điều hành; phần còn lại giống hệt: form, kiểm tra ở máy chủ, nháp, xuất bản, lịch sử, phân quyền. Module **Nội dung website** (`src/modules/website/`) làm hoàn toàn bằng cách này, nên đọc nó làm mẫu.

```ts
const faq = contentDocument({
  key: 'faq',
  label: 'Câu hỏi thường gặp',
  tabs: [
    {
      id: 'all',
      label: 'Câu hỏi',
      sections: [
        {
          title: 'Câu hỏi',
          fields: [
            {
              type: 'list',
              key: 'items',
              label: 'Câu hỏi',
              itemLabel: 'Câu hỏi',
              of: {
                type: 'group',
                key: '',
                label: 'Câu hỏi',
                fields: [
                  { type: 'localized', key: 'q', label: 'Hỏi', required: true },
                  {
                    type: 'localized',
                    key: 'a',
                    label: 'Trả lời',
                    required: true,
                    multiline: true,
                  },
                ],
              },
            },
          ],
        },
      ],
    },
  ],
  empty: { items: [] },
})
```

| `type` | Giá trị lưu lại |
|---|---|
| `text` | Chuỗi. `format`: `email`, `url`, `contact`, `date`, `datetime`, `version`, `percentage`; hoặc `pattern` của riêng bạn |
| `localized` | `{ vi, en }`. `markup` cho tiêu đề có chữ nghiêng và xuống dòng |
| `image` | Địa chỉ ảnh, chọn từ thư viện của project hoặc tải lên. `sized` lưu kèm chiều rộng và cao |
| `boolean`, `select`, `choices` | Đúng hoặc sai, một lựa chọn, nhiều lựa chọn |
| `group` | Các ô con |
| `list` | Danh sách kéo thả được. Dùng `pageList` khi mỗi dòng là một thứ có tên và cần trang riêng để sửa, như từng dự án |
| `references` | Id của các dòng trong một danh sách khác cùng document |
| `links` | Không lưu gì: chỉ hiện các địa chỉ để sao chép |

- `empty` là thứ form mở ra khi chưa ai lưu gì. Đặt đúng nội dung mà nơi đọc đang có sẵn, và đừng để thiếu: không cho xuất bản một bản giống hệt nó.
- `rules` dành cho điều một ô không tự kiểm tra được, như hai dòng trùng địa chỉ.
- `lock` trên một ô hay một danh sách chặn việc đổi hoặc xoá thứ đã phát hành. Giao diện khoá ô lại kèm lý do, và máy chủ cũng từ chối.
- `isInternal: true` dành cho thứ chỉ admin đọc, như khai báo bảng của một app. Document vẫn có nháp, lịch sử và khôi phục, nhưng không bao giờ ra tệp công khai.
- `refuse` từ chối một thay đổi tuỳ người đang sửa, cho điều mà quyền không nói được, như phần chỉ chủ sở hữu được đổi.
- `titleKey` trên một danh sách gấp từng dòng lại và gọi tên dòng bằng ô đó, cho dòng có nhiều ô.
- `contentLayer: 'base'` dành cho nội dung mà mọi nền tảng cùng đọc, như cờ tính năng và thông báo trong app. Bỏ trống thì nội dung thuộc về web.
- Trang riêng của module đặt cạnh các document bằng `extra`, như trang **Kết nối website** trong `src/modules/website/page.tsx`.

Kiểu ô mới thêm vào `ContentField` trong `src/lib/content-fields.ts`, và cách vẽ trong `src/components/admin/documents/content-field.tsx`. TypeScript báo mọi chỗ còn thiếu.

## Khi giá trị không phải là các ô nhập

Ví dụ: danh sách flag có luật nhắm đối tượng. Viết `DocumentDef` của riêng bạn thay cho hai hàm trên:

- `schema`: zod kiểm tra giá trị ở máy chủ, và form dùng lại chính nó.
- `empty`: giá trị khi chưa ai lưu gì.
- `read(value)`: đọc giá trị đã lưu, kể cả giá trị do bản code cũ ghi. Không được ném lỗi, và bỏ qua những gì code không còn dùng, để bản cũ vẫn khôi phục được.
- `changes(before, after)`: từng dòng thay đổi bằng lời, cùng `layer` là nền tảng chịu ảnh hưởng. Hộp xuất bản và lịch sử hiện các dòng này, và **quyền theo nền tảng kiểm tra trên `layer`**. Thiếu một thay đổi ở đây là người chỉ có quyền Mobile sửa được phần của Desktop, nên hãy viết test cho hàm này.

Rồi viết trang của nó: một hàm nhận `ModulePageProps` và đăng ký trong `src/modules/pages.tsx`. Trang không cần tự kiểm tra quyền xem, vì route chung đã kiểm tra. Xem `src/modules/documents-page.tsx` làm mẫu. Nháp, xuất bản, lịch sử và khôi phục vẫn dùng chung.

## Khi module cần bảng riêng

Ví dụ: thiết bị, license, nhật ký gửi thông báo. Những thứ này không phải cấu hình, nên không dùng document.

1. Thêm tệp số kế tiếp, như `src/server/db/migrations/0003_<tên>.ts`, và đăng ký trong `index.ts` cạnh đó. Chép đúng tệp đó sang repo website rồi cập nhật mã băm trong `tests/schema-hash.test.ts` ở cả hai bên. Tên bảng bắt đầu bằng `cp_`, có `project_id ... on delete cascade`, và đi qua `secureTables`. Không sửa migration đã chạy.
2. Khai báo bảng và cột trong `src/server/db/types.ts` và `tables.ts`. Test so phần này với bảng thật mà migration tạo ra.
3. Viết phần đọc ghi trong `src/server/repositories/`.
4. Route API dùng `projectRoute` với quyền của module, như `permission: 'devices.support'`, và gọi `audit` cho mọi thay đổi.
5. Nơi sửa dữ liệu của một nền tảng phải gọi `requireLayers([platform])`.

Sau khi triển khai bản có migration mới, trang quản trị hiện thông báo kèm đoạn SQL cần chạy.

## Khi module cần dữ liệu của app

App dùng Supabase thì không gọi `fetch` tới nó trong module. `src/server/app-backend/` giữ mọi thứ cần có:

1. Route API dùng `appRoute({ module, action, schema, stepUp: true }, …)` trong `route.ts`. Nó kiểm tra quyền, module đang bật, quyền trên mọi nền tảng, rồi mở kết nối của đúng môi trường và đưa vào `backend`. Ghi nhật ký bằng `auditApp`.
2. Trang gọi `openAppBackend`, bọc trong `attempt(…)`. App không trả lời thì trang hiện `AppProblem` với lý do, không hỏng cả trang.
3. Thêm câu trả lời lỗi mới của Supabase vào `BY_CODE` trong `client.ts`, để người dùng đọc được bằng tiếng Việt. Không đưa nguyên văn câu trả lời của app ra màn hình hay nhật ký: nó có thể chứa dữ liệu của một người.
4. Test chạy với app giả lập trong `scripts/app-emulator.ts`, một Postgres thật trong bộ nhớ cùng phần PostgREST và Supabase Auth mà trang quản trị dùng tới. Yêu cầu loại mới thì thêm vào đó.

## Nơi đọc nhận giá trị thế nào

Không phải làm gì thêm: xuất bản xong, giá trị nằm ở `documents["<id module>"]["<key document>"].value` trong tệp của môi trường. Xem [phần 5 của kiến trúc](architecture.md). Tệp này công khai, nên bí mật phải đặt ở kết nối, không đặt trong document. Document `isInternal` không có trong tệp.

## Dịch vụ bên ngoài

Module cần gọi dịch vụ khác (FCM, RevenueCat, Sentry…) thì thêm loại kết nối vào `CONNECTOR_TYPES` trong `src/lib/connectors.ts`. Form, mã hoá bí mật và nhắc ngày hết hạn có sẵn; thứ có thời hạn tối đa thì khai báo `lifetime`. Cách kiểm tra kết nối viết trong `src/server/connector-check.ts`.
