# Cho app đọc cấu hình từ trang quản trị

App đọc **một tệp JSON công khai** cho mỗi môi trường. Trang quản trị ghi tệp đó mỗi lần xuất bản, app chỉ đọc. Trang quản trị có ngừng thì app vẫn chạy.

Mở project, chọn môi trường, vào **Tích hợp**: ở đó có địa chỉ của tệp, lệnh tải mã đọc cấu hình và mã mẫu đã điền sẵn địa chỉ. Module Tích hợp chưa hiện thì bật nó trong **Cài đặt project > Module**.

## Nối một app

1. Tải `dol-config.ts` vào app. Tệp này không cần gói nào, và **không sửa trong tệp**: có bản mới thì tải đè lên.

   ```sh
   curl -fsSL -o src/lib/dol-config.ts https://<trang quản trị>/sdk/dol-config.ts
   ```

2. Chép mã mẫu của loại app đó từ trang Tích hợp.
3. Bản thử dùng địa chỉ của Staging, bản phát hành dùng địa chỉ của Production.
4. Xuất bản thử một thay đổi. App thấy nó trong khoảng một phút sau lần đọc kế tiếp.

Bản app đã phát hành trước khi có mã này thì không nghe theo trang quản trị được.

## Dùng

```ts
import { createDolConfig } from './dol-config'

const dol = createDolConfig({
  url: 'https://….supabase.co/storage/v1/object/public/cp-config/v1/<khoá công khai>.json',
  platform: 'ios',
  version: '1.4.0',
  build: 42,
  installId,
  language: () => i18n.language,
  storage: AsyncStorage,
})

const stop = dol.subscribe(redraw)
await dol.load()
```

| Tuỳ chọn | Ý nghĩa |
|---|---|
| `url` | Địa chỉ trên trang Tích hợp |
| `platform` | `ios`, `android`, `macos`, `windows` hoặc `web` |
| `version` | Phiên bản người dùng thấy, như `1.4.0` |
| `build` | Số build, là số nguyên. Bỏ trống thì chỉ so phiên bản |
| `installId` | Mã ngẫu nhiên tạo một lần cho mỗi lần cài và giữ lại. Dùng để mở dần theo phần trăm |
| `language` | Mã ngôn ngữ, hoặc hàm trả về nó khi app cho đổi ngôn ngữ. `vi` thì hiện tiếng Việt, còn lại tiếng Anh; thiếu một bên thì dùng bên kia |
| `storage` | `{ getItem, setItem }`, đồng bộ hay không đều được. Bỏ trống thì mở lại app là mất bản đã lưu |
| `fetch`, `now` | Thay cho `fetch` và đồng hồ của máy, như `net.fetch` của Electron |
| `timeoutMs` | Thời gian chờ mỗi lần đọc. Mặc định 8 giây |
| `staleAfterMs` | Bản chưa được mạng xác nhận quá lâu thì không còn khoá được app. Mặc định một giờ |

| Hàm | Trả về |
|---|---|
| `load()` | Đọc bản đã lưu, báo cho nơi đang nghe, rồi đọc mạng. `true` khi mạng đã xác nhận. Không bao giờ ném lỗi |
| `refresh()` | Đọc mạng lại. Gọi khi quay lại app và vài phút một lần khi app đang mở |
| `subscribe(hàm)` | Gọi hàm sau mỗi lần đọc và mỗi lần đóng thông báo. Trả về cách ngừng nghe |
| `maintenance()` | `{ active, title, message, statusUrl, endsAt }` |
| `update()` | `{ kind, message, storeUrl, latestVersion }`, với `kind` là `none`, `optional` hoặc `required` |
| `isEnabled(cờ, dự phòng?)` | Cờ có bật cho máy này không. `dự phòng` chỉ dùng khi chưa ai xuất bản cờ đó |
| `flagValue(cờ, dự phòng)` | Giá trị của cờ, đúng kiểu của `dự phòng`. Cờ tắt hoặc sai kiểu thì trả về `dự phòng` |
| `announcements()` | Các thông báo cần hiện lúc này, ưu tiên cao trước |
| `dismiss(id)` | Đóng một thông báo |
| `settings()` | Các ô của Cấu hình từ xa. Ô trống thì không có trong kết quả: app dùng mặc định của mình |

Kết quả đổi theo thời gian, nên trong React hãy chép kết quả vào state mỗi khi `subscribe` gọi, như mã mẫu. Đọc thẳng `dol.maintenance()` lúc vẽ thì React Compiler có thể giữ lại kết quả cũ.

## Quy tắc

**Không chắc thì để app chạy.** Chưa có tệp, mất mạng, tệp hỏng hay sai dạng đều có nghĩa là không có gì phải làm, hoặc dùng tiếp bản đã lưu.

- **Bảo trì** chỉ có hiệu lực khi mạng đã xác nhận trong vòng một giờ. Vì vậy một máy mất mạng không bị khoá mãi. Bảo trì có giờ kết thúc thì tự hết theo đồng hồ của máy.
- **Bắt buộc cập nhật** cũng vậy: quá một giờ không xác nhận được thì chỉ còn là gợi ý.
- **Thông báo không cho đóng** thì đóng được sau thời gian đó.
- **Không ngắt việc đang chạy.** Mã mẫu có `busy`: đang truyền tệp thì chưa che màn hình.

**Phiên bản.** `1.10` mới hơn `1.9`, và `1.2` bằng `1.2.0`. Giới hạn đến phiên bản `1.2` thì không gồm `1.2.1`. Số build chỉ được so khi phiên bản bằng nhau.

**Mở dần theo phần trăm.** Mỗi máy có một vị trí cố định cho từng cờ, tính từ `installId` và tên cờ. Tăng phần trăm chỉ thêm người, không ai bị tắt đi. Người thử nghiệm luôn được mở, trừ khi cờ tắt hoặc máy không thuộc nền tảng hay phiên bản của cờ. Danh sách người thử nghiệm chứa `installId`, nên app cần một chỗ để xem và sao chép mã này, như trang Giới thiệu.

**Thông báo.** `once`: đóng rồi thì không hiện lại. `daily`: hiện lại sau 24 giờ. `always`: hiện lại ở lần mở app sau. Danh sách đã đóng nằm trên máy, tối đa 200 thông báo.

**Địa chỉ.** `storeUrl`, `statusUrl` và `actionUrl` có thể là `null`: địa chỉ dạng `javascript:`, `data:`, `file:` và tương tự bị bỏ đi. Trong Electron, kiểm tra `https://` rồi mới gọi `shell.openExternal`.

**iPhone.** Apple không cho dẫn người dùng iPhone tới cách trả tiền ngoài App Store. Thông báo và cờ nói về việc đó phải bỏ iOS ra khỏi danh sách nền tảng.

## Dạng của tệp

```json
{
  "format": 1,
  "project": "dol-share",
  "environment": "production",
  "exportedAt": "2026-12-25T03:00:00.000Z",
  "documents": {
    "app-control": {
      "maintenance": {
        "number": 3,
        "publishedAt": "2026-12-25T03:00:00.000Z",
        "value": {
          "base": { "enabled": false },
          "overrides": { "ios": { "enabled": true } }
        }
      }
    }
  }
}
```

Giá trị của một nền tảng là `{ ...base, ...overrides[nền tảng] }`. Kiểu đầy đủ của mọi document nằm ở đầu `dol-config.ts`. App viết bằng Swift hay Kotlin đọc thẳng tệp này; trang Tích hợp có mẫu ngắn cho bảo trì và bắt buộc cập nhật.

Tệp là công khai: ai có địa chỉ cũng đọc được. Đừng đặt mật khẩu hay khoá bí mật vào nội dung xuất bản.
