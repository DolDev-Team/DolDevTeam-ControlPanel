# Dol Dev Team Control Panel: kiến trúc

Trang quản trị chung cho mọi dự án của Dol Dev Team (web, iOS, Android, macOS, Windows), theo hướng **server-driven**: đổi cấu hình trên web, app nhận ngay, không phải build lại.

Tài liệu này ghi lại những gì đã được duyệt ngày 18/12/2026. Đổi hướng ở phần nào thì sửa phần đó và thêm một dòng vào [Nhật ký quyết định](#nhật-ký-quyết-định).

## Tóm tắt

1. Mỗi app là một **Project** tạo trên giao diện, không cần code.
2. Mỗi project bật các **module** nó cần. Viết module một lần, mọi app dùng lại.
3. Dữ liệu của admin nằm trên **Supabase**, và chỉ Supabase.
4. App không phụ thuộc admin để chạy: admin xuất bản cấu hình thành file JSON tĩnh trên CDN, app đọc file đó. Admin sập thì app vẫn chạy với cấu hình cuối.

**Giới hạn cần biết:** "thêm app không cần code" đúng với mọi app dùng các module có sẵn. Một *loại tính năng hoàn toàn mới* vẫn cần viết module một lần.

## 1. Repo

- Repo này (`DolDevTeam-ControlPanel`) chỉ chứa admin, API cho admin (`/api/admin/*`) và API cho app (`/api/v1/client/*`, giai đoạn 1).
- Repo website (`DolDevTeam-NextJS-AdminPage`) giới thiệu mọi dự án của team và có `/admin` riêng để sửa mọi nội dung của chính nó. Hai repo dùng chung một cơ sở dữ liệu `cp_*`, chung người vận hành và vai trò, nên **migration phải giống nhau từng byte ở cả hai** và chỉ được thêm.
- Phần quản lý app Dol Share không nằm trong `/admin` của website. Nó là ba module dùng chung ở [phần 4](#4-module): **Người dùng app**, **Dữ liệu app** và **Cấu hình riêng**.
- Các địa chỉ công khai phải giữ nguyên khi chuyển: trang pháp lý của app, `app-ads.txt`, `/api/dolshare/entitlements`. Địa chỉ cuối do website phục vụ và đọc thẳng bảng `entitlement_configs` của app, nên module Cấu hình riêng chỉ ghi thêm phiên bản vào bảng đó, đúng dạng website nhận.

## 2. Lưu trữ

- **Supabase**, qua REST (PostgREST) bằng Secret key ở phía máy chủ. Không có lớp đổi nhà cung cấp.
- Mọi bảng và hàm mang tiền tố `cp_`, bật RLS và không có policy nào: chỉ `service_role` đọc ghi được. Nhờ tiền tố, project Supabase này dùng chung được với một app khác mà không đụng nhau.
- Việc cần nhiều bảng cùng thay đổi một lúc (xuất bản, tạo project) chạy trong một hàm Postgres, nên hoặc xong hết hoặc không có gì.
- Tệp nằm trên Supabase Storage, trong ba bucket công khai do admin tự tạo: `cp-config` (nội dung đã xuất bản), `cp-media` (ảnh) và `cp-files` (bộ cài, tài liệu). Gói OTA sẽ có bucket riêng ở giai đoạn 5.
- **Cập nhật cấu trúc dữ liệu** chạy được bằng một nút khi admin có access token Supabase (biến `SUPABASE_ACCESS_TOKEN`, hoặc lưu mã hoá trong `cp_settings`). Endpoint chạy SQL của Supabase còn Beta, nên cách dán SQL vẫn luôn có ngay bên cạnh.
- **Bí mật của từng app** (Secret key Supabase của app, khoá APNs, FCM…) lưu trong cơ sở dữ liệu, mã hoá AES-256-GCM bằng `APP_ENCRYPTION_KEY`. Giá trị không bao giờ được gửi ngược về trình duyệt. Thêm app mới vì thế không cần sửa `.env` hay deploy lại.

## 3. Mô hình dữ liệu

```
Project                     ví dụ: Dol Share, Website Dol Dev Team
 ├─ Platforms               ios | android | macos | windows | web (mã định danh, link store)
 ├─ Environments            staging, production, hoặc tự đặt
 │   ├─ Client keys         khoá công khai nhúng trong app, khoá máy chủ cho backend của app
 │   └─ Documents           cấu hình của từng module: bản nháp + bản đang xuất bản
 │       └─ Revisions       mọi lần xuất bản, không sửa và không xoá được
 ├─ Modules                 module nào đang bật
 └─ Connectors              kết nối tới dịch vụ của app, bí mật mã hoá, theo dõi ngày hết hạn
```

- **Mã project (slug) không đổi được** sau khi tạo, vì app đã phát hành nhớ địa chỉ có mã đó.
- **Giá trị chung + ghi đè theo hệ điều hành.** Mỗi document có `base` và `overrides.<platform>`. Ô nào để trống ở một hệ điều hành thì dùng giá trị chung; trống cả hai thì app dùng mặc định của chính nó.
- **Nháp → xuất bản → khôi phục.** Lưu nháp không ảnh hưởng app. Khôi phục là xuất bản lại một bản cũ, nên lịch sử không bao giờ bị viết lại.
- **Môi trường được bảo vệ** (production) đòi nhập lại mật khẩu khi xuất bản.
- **Nhắm đối tượng (targeting)** dùng chung cho flag, thông báo, popup, OTA: hệ điều hành, khoảng phiên bản app, phiên bản OS, % rollout (băm ổn định theo máy), ngôn ngữ, quốc gia, danh sách thử nghiệm, khung giờ. Làm ở giai đoạn 1 cùng feature flag.

## 4. Module

```
src/
  lib/            thuần, dùng được ở cả trình duyệt và máy chủ
  server/         chỉ chạy ở máy chủ: db, đăng nhập, phân quyền, mã hoá, nhật ký
  modules/
    registry.ts   danh sách module
    pages.tsx     màn hình của từng module
    <module>/     manifest.ts: tên, quyền, document và các ô của nó
  app/admin/p/[project]/[module]/[[...path]]    một route cho mọi app và mọi module
```

Một module gồm **manifest** (tên, icon, quyền, document nó quản lý) và trang của nó. Có hai kiểu document khai báo sẵn, đều không phải viết giao diện: **ô cấu hình** (`fieldsDocument`, có giá trị chung và ghi đè theo hệ điều hành) và **nội dung** (`contentDocument`: chữ hai ngôn ngữ, ảnh, danh sách kéo thả, danh sách mà mỗi dòng có trang riêng). Nháp, xuất bản, lịch sử, khôi phục, phân quyền, nhật ký và đường API là phần chung: module không viết lại. Cách thêm module: [docs/add-a-module.md](add-a-module.md).

Hai cơ chế để app có nhu cầu riêng mà **không phải code**:

1. **Custom Config Schema** (module **Cấu hình riêng**, `custom-config`): khai báo ô trên giao diện (kiểu, đơn vị, giới hạn, danh sách chọn), admin tự sinh form và kiểm tra. Dành cho app đọc cấu hình từ một bảng có phiên bản trong cơ sở dữ liệu của chính nó, như `entitlement_configs` của Dol Share. App chưa có bảng như vậy thì dùng Cấu hình từ xa.
2. **Data Browser** (module **Dữ liệu app**, `app-data`): khai báo bảng và cột của cơ sở dữ liệu riêng của app, có ngay trang xem, tìm, lọc, thêm, sửa và xoá.

### Module chạm vào Supabase của app

**Người dùng app** (`app-users`), **Dữ liệu app** và **Cấu hình riêng** làm việc thẳng với project Supabase của app, qua kết nối loại `supabase`. Không module nào biết tên một app hay một bảng: mẫu Dol Share trong `templates.ts` chỉ là dữ liệu để điền sẵn khai báo.

- **Kết nối theo môi trường.** Kết nối riêng của môi trường được dùng trước, rồi tới kết nối dùng chung. Kết nối của môi trường khác không bao giờ được mượn, để Staging không lỡ chạm người dùng của Production.
- **Chỉ khai báo đã xuất bản mới có hiệu lực.** Bản nháp không mở được gì. Khai báo là document nội bộ (`isInternal`): có nháp, lịch sử và khôi phục như mọi document, nhưng không bao giờ ra tệp công khai.
- **Không khai báo thì không đọc.** Yêu cầu gửi tới app luôn nêu đích danh cột, nên cột bí mật không khai báo thì không rời khỏi app. Tên bắt đầu bằng `cp_` luôn bị từ chối, để một kết nối trỏ nhầm về cơ sở dữ liệu của admin không thành đường vòng qua phân quyền.
- **Bảng "chỉ chủ sở hữu"** không tồn tại với người khác: không có trong danh sách, địa chỉ trả về 404, và họ cũng không sửa được khai báo của nó.
- **Mọi thay đổi** hỏi lại mật khẩu, cần quyền trên mọi nền tảng (app có một bộ dữ liệu cho tất cả), và ghi Nhật ký. Nhật ký ghi tên các cột chữ và JSON đã đổi nhưng không chép nội dung của chúng.
- **Thêm ô không làm kẹt phiên bản cũ.** Phiên bản xuất bản trước khi một ô được khai báo vẫn mở được: form điền ô đó bằng giá trị app đang dùng (`initial` của khai báo), và phiên bản mới ghi đủ mọi ô. Ô có giá trị sai thì để trống cho người sửa điền.
- **Không ghi đè việc của người khác.** Sửa một dòng so giá trị lúc mở với giá trị hiện tại, và xuất bản cấu hình so số phiên bản. Lệch thì báo và không ghi. Xoá thì chỉ theo khoá của dòng, và Nhật ký giữ khoá cùng các giá trị không phải chữ hay JSON của dòng đã xoá.
- **Số đi dưới dạng chữ** từ cơ sở dữ liệu tới màn hình, nên `bigint` và `numeric` không bị làm tròn.
- **Hai hàm hỗ trợ trong cơ sở dữ liệu của app** (`admin_list_users`, `admin_revoke_sessions`) làm việc Supabase không có sẵn: tìm người dùng theo tên và thu hồi phiên. Dol Share đã có cả hai. App khác thì trang Người dùng app hiện đoạn SQL để chạy một lần; chưa chạy thì phần còn lại vẫn dùng được.
- **Sign in with Apple** là một trang của module Người dùng app, hiện khi project có iOS hoặc macOS. Hạn của client secret nằm ở kết nối loại `apple-sign-in`, và trang Tổng quan nhắc trước 30 ngày. Secret và tệp `.p8` không lưu ở đây.

## 5. App nhận cấu hình (data plane)

Phần xuất bản ra tệp đã chạy từ ngày 19/12/2026. App đọc tệp này bằng `public/sdk/dol-config.ts`; cách gắn vào từng loại app nằm ở trang **Tích hợp** của mỗi project và ở [docs/client.md](client.md). Website của team không cần tệp này: nó đọc thẳng cơ sở dữ liệu, và chỉ dùng tệp khi không có `SUPABASE_URL`.

Xuất bản ghi tệp `cp-config/v1/<khoá công khai>.json`, một tệp cho mỗi khoá công khai của môi trường:

```json
{
  "format": 1,
  "project": "website",
  "environment": "production",
  "exportedAt": "2026-12-19T03:00:00.000Z",
  "documents": {
    "<id module>": {
      "<key document>": { "number": 3, "publishedAt": "…", "value": {} }
    }
  }
}
```

- **Cơ sở dữ liệu là sự thật, tệp là bản sao.** Ghi tệp lỗi thì bản xuất bản vẫn còn, trang quản trị báo và cho gửi lại. Trạng thái trên màn hình là kết quả so tệp với cơ sở dữ liệu, không phải ghi chú của lần gửi trước.
- **Thêm thì được, đổi thì không.** Thêm module, document hay ô mới không làm hỏng nơi đọc cũ. Thay đổi làm hỏng thì tăng `format` và dùng thư mục `v2/`.
- **Tệp giữ tối đa 60 giây trên CDN.** Website thì được báo ngay: admin gọi `POST /api/revalidate` của nó bằng khoá chung.
- **Website khác cũng nối được**, chỉ cần đọc tệp. Có thêm `/api/revalidate` và `/api/preview` như repo website thì được báo ngay và xem trước được.
- **Xem trước** ghi bản nháp ra một tệp có tên không đoán được và mở website bằng liên kết có chữ ký, sống một giờ.

App dùng tệp đó thế nào:

1. Tải tệp (ETag), lưu cache. Lỗi mạng thì dùng cache, không có cache thì dùng mặc định trong app.
2. Nhắm hệ điều hành, khoảng phiên bản, lịch và % rollout tính ngay trong SDK, nên mọi máy đọc cùng một tệp.
3. **Mất mạng thì không khoá app.** Bản cache cũ hơn một giờ không bật được bảo trì, và "bắt buộc cập nhật" chỉ còn là gợi ý.
4. Việc cần biết từng máy (thiết bị, license, log) đi qua `/api/v1/client/*`, chưa làm.

## 6. Người dùng và phân quyền

- **Người vận hành** đăng nhập vào admin. **Người dùng app** ở nguyên trong hệ thống đăng nhập của app (Dol Share: Supabase Auth), admin quản lý qua kết nối, bằng module Người dùng app. Admin không giữ bản sao nào của họ.
- **Chủ sở hữu** làm được mọi việc, và là người duy nhất quản lý người vận hành và vai trò. Luôn còn ít nhất một chủ sở hữu.
- Người khác nhận quyền bằng **vai trò**: Admin, Developer, Support, Viewer, hoặc vai trò tự tạo. Mỗi lần gán có phạm vi: mọi project hay một project, mọi nền tảng hay chỉ Mobile / Desktop / Web.
- **Hai quyền cho dữ liệu của app:** `app-users.support` (tạo, sửa, khoá, thu hồi phiên, xoá người dùng app) có trong vai trò Support; `app-data.data` (thêm, sửa, xoá dòng) chỉ có trong vai trò Admin hoặc vai trò tự tạo.
- Mọi vai trò có sẵn đều xem được mọi module, nên Viewer, Developer và Support thấy email của người dùng app và các bảng không đánh dấu "chỉ chủ sở hữu". Muốn hẹp hơn thì tạo vai trò riêng.
- Người chỉ có quyền Mobile không đổi được giá trị chung, vì giá trị chung ảnh hưởng cả máy tính.
- Thiết bị nhận diện bằng **install id** do app sinh, không dùng địa chỉ MAC (iOS và Android không cho đọc).
- Buộc đăng xuất có hai lớp: app thấy lệnh khi gọi về, và kết nối thu hồi phiên ở backend của app. Remote wipe chỉ xoá dữ liệu của app.

## 7. Lộ trình

Giai đoạn 0 xong ngày 19/12/2026, trừ hai việc ghi dưới bảng.

| Giai đoạn | Nội dung |
|---|---|
| **0. Nền móng** | Repo, schema, đăng nhập, phân quyền, project, môi trường, khoá, kết nối, registry module, nháp/xuất bản/khôi phục, giao diện. Module mẫu: Cấu hình hệ thống |
| **1. Điều khiển Dol Share** | Xong 19/12/2026: Custom Config Schema, người dùng app, Data Browser, nhắc hạn Sign in with Apple. Còn lại: SDK TypeScript, feature flag, bảo trì, ép cập nhật |
| **2. Website** (xong 19/12/2026, làm trước giai đoạn 1) | Nội dung website và trang pháp lý do admin này quản lý, xoá `/admin` cũ |
| **3. Nội dung và thiết bị** | Từ điển i18n, popup/banner, thiết bị, buộc đăng xuất |
| **4. Kênh và thương mại** | Push FCM/APNs/WNS, deep link, license |
| **5. Cập nhật nóng và giám sát** | OTA (Expo Updates), tự cập nhật desktop (electron-updater), crash |

Dời lại từ giai đoạn 0:

- **Xác thực hai bước (TOTP):** nên làm trước khi có người vận hành thứ hai, hoặc đầu giai đoạn 1.
- **Chép cấu hình từ Staging sang Production:** làm cùng data plane ở giai đoạn 1.

Còn để ngỏ: crash dùng Sentry/Crashlytics (đề xuất) hay tự xây; Vercel gói Hobby hay Pro (ảnh hưởng tác vụ hẹn giờ ở giai đoạn 4).

## Phụ lục A — Thiết kế sơ bộ 7 phân hệ

### (1) Release & OTA

- **Bản phát hành:** project, nền tảng, kênh (production/beta), phiên bản (semver) + build number, trạng thái (nháp / đang rollout / tạm dừng / đã rút), link store, tệp cài đặt (`.dmg`/`.exe`/`.msi`, có SHA-256, kích thước, chữ ký), release notes đa ngôn ngữ (Markdown → HTML đã lọc an toàn).
- **Chính sách cập nhật:** `minSupported` (force), `latest` (soft), có thể khác nhau theo OS.
- **Manifest auto-update desktop** sinh từ cùng một bản phát hành, chọn định dạng theo công nghệ app: Sparkle appcast (macOS native), `latest.yml` / `latest-mac.yml` (electron-updater), JSON của Tauri updater. Khoá ký bản cài **nằm ở CI build**, admin chỉ lưu chữ ký — không giữ khoá riêng.
- **OTA mobile:** với React Native/Expo, cài đặt **giao thức Expo Updates** (tự host thay cho EAS Update; CodePush/App Center đã ngừng từ 31/03/2025): khớp `runtimeVersion`, rollout %, SHA-256, rollback. OTA desktop (gói tài nguyên web cho Electron/Tauri): định dạng riêng, cùng cơ chế.
- *Lưu ý chính sách store:* OTA chỉ được cập nhật mã JS/tài nguyên và không được đổi mục đích chính của app.

### (2) Remote Config & Feature Flags

- **Flag:** khoá, kiểu (bool/string/number/json), mặc định, ghi đè theo OS, luật targeting, ghi chú, chủ sở hữu, ngày dự kiến gỡ (nhắc dọn flag cũ).
- **Maintenance:** toàn project hoặc theo OS, `startAt`/`endAt` — **tự mở lại theo thời gian mà không cần cron** (app tự so giờ), nội dung đa ngôn ngữ, danh sách tester được bỏ qua.
- **System config:** API base URL, timeout, thời gian cache, giới hạn upload, mức log — đều là field có kiểu và giới hạn, qua Custom Config Schema.

### (3) IAM & Device Registry

Xem Phần 6.

### (4) Dynamic Content & i18n

- **Từ điển:** namespace → key → giá trị theo ngôn ngữ (`vi`, `en`, `ja`…), kiểm tra biến chèn (`{name}`) khớp giữa các ngôn ngữ, báo key thiếu bản dịch, nhập/xuất JSON/CSV. Xuất bản thành file theo ngôn ngữ có số phiên bản; app chỉ tải lại khi phiên bản đổi.
- **In-App Messaging:** popup, banner, màn onboarding, toàn màn hình. Nội dung là **khối JSON có cấu trúc** (tiêu đề, nội dung, ảnh, nút + deep link) để app vẽ bằng giao diện gốc; HTML chỉ cho WebView và luôn được lọc an toàn. Có targeting, lịch, giới hạn tần suất (1 lần, mỗi ngày…), độ ưu tiên.

### (5) Notification Center

- Kết nối theo project: **FCM HTTP v1** (Android, có thể cả iOS), **APNs** bằng khoá `.p8` (iOS, macOS), **WNS** (Windows).
- Đối tượng: tất cả / theo OS / theo phiên bản / theo user / theo topic; hẹn giờ theo múi giờ; nhật ký gửi (thành công, lỗi, tự dọn token hết hạn).
- **Deep link registry:** đặt tên màn hình một lần (`transfer.detail` → `dolshare://transfer/{id}`, universal link, protocol handler desktop) rồi chọn trong form gửi.
- Hẹn giờ cần bộ chạy tác vụ: endpoint `/api/cron/dispatch` (bảo vệ bằng `CRON_SECRET`), gọi mỗi phút bởi **bất kỳ** cron nào: Vercel Cron (gói Hobby chỉ chạy 1 lần/ngày), Supabase `pg_cron`, GitHub Actions, cron-job.org…

### (6) Licensing & Subscriptions

- Sản phẩm/gói → quyền lợi (entitlements, như hạn mức của Dol Share), license key (file license **ký Ed25519** để app desktop kiểm tra được cả khi offline), số thiết bị tối đa (seats), kích hoạt/huỷ kích hoạt qua Client API, gia hạn, thu hồi.
- Với gói thuê bao mobile, **nguồn sự thật là store/RevenueCat**; module này đọc trạng thái qua connector, còn license key chủ yếu cho bản desktop/bán trực tiếp.

### (7) Observability & Audit

- **Audit + Revision + Rollback:** thuộc lõi (Phần 3), luôn bật.
- **Crash/lỗi:** đề xuất **tích hợp Sentry hoặc Firebase Crashlytics** thay vì tự xây — giải mã stack trace (dSYM iOS, mapping ProGuard/R8 Android, PDB Windows) là một sản phẩm riêng rất lớn. Admin hiện tỉ lệ không crash theo OS/phiên bản và lỗi nổi bật qua API của dịch vụ đó, bấm vào xem chi tiết. Tự thu thập chỉ phần nhẹ: log/sự kiện client theo mức log điều khiển từ xa.


## Nhật ký quyết định

| Ngày | Phần | Quyết định |
|---|---|---|
| 18/12/2026 | Hướng đi | Tách admin ra repo riêng, tên `DolDevTeam-ControlPanel` |
| 18/12/2026 | Website | Nội dung website do admin này quản lý, lưu trong cơ sở dữ liệu |
| 18/12/2026 | Lưu trữ | Ban đầu duyệt đổi nhà cung cấp qua `.env`, sau đó đổi: **chỉ dùng Supabase** |
| 18/12/2026 | Mô hình dữ liệu, module, data plane, phân quyền, giao diện, lộ trình | Duyệt theo đề xuất |
| 19/12/2026 | Project | **Lưu trữ** chỉ đưa project khỏi danh sách chính. App đã phát hành vẫn nhận cấu hình như cũ |
| 19/12/2026 | Module | Bật hoặc tắt module có hiệu lực ngay. Tắt chỉ giấu trang của nó, dữ liệu còn nguyên |
| 19/12/2026 | Nhật ký | Chủ sở hữu xem mọi project cùng lúc, người khác xem từng project mà vai trò cho phép |
| 19/12/2026 | Website | Làm trước giai đoạn 1. Website là một project bình thường có module **Nội dung website**, không phải trường hợp riêng trong lõi |
| 19/12/2026 | Website | Website không đọc cơ sở dữ liệu, chỉ đọc tệp đã xuất bản, và không bao giờ giữ Secret key của Supabase |
| 19/12/2026 | Website | Dự án đã phát hành, hoặc đã bật giữ trang pháp lý, thì không đổi đường dẫn và không xoá được, chỉ ẩn được: cửa hàng ứng dụng giữ các địa chỉ đó |
| 19/12/2026 | Data plane | Một tệp cho mỗi khoá công khai thay vì cho mỗi nền tảng: đơn giản hơn, và thu hồi khoá là chặn được nơi đọc |
| 19/12/2026 | Document | Bỏ một ô khỏi code thì ô đó bị bỏ qua khi đọc, để bản nháp và lịch sử cũ vẫn xuất bản và khôi phục được |
| 19/12/2026 | App dùng Supabase | Thay bảng quản lý Dol Share bằng ba module dùng chung, khai báo trên giao diện. Dol Share chỉ là một mẫu điền sẵn |
| 19/12/2026 | App dùng Supabase | Việc làm từ đây ghi vào Nhật ký của admin, không ghi vào `admin_audit_log` của app. Bảng đó vẫn xem được, gồm những gì bảng quản lý cũ đã ghi |
| 19/12/2026 | App dùng Supabase | Không chuyển phần số liệu tổng quan của bảng cũ (`admin_dashboard_stats`): thuộc giai đoạn 5 |
| 19/12/2026 | Cấu hình riêng | Xuất bản luôn thêm một phiên bản, không sửa và không xoá phiên bản cũ. Dùng lại giá trị cũ là xuất bản nó thành phiên bản mới |
| 19/12/2026 | Cấu hình riêng | Hạn mức Dol Share có thêm `speedPercent`, vì app từ 16/12/2026 tính tốc độ theo phần trăm. `maxBytesPerSecond` được giữ cho bản app cũ. Ô mới luôn vào website trước, rồi mới vào khai báo |
| 25/12/2026 | Website | Website có lại `/admin` riêng, sửa mọi nội dung của chính nó và đọc thẳng cơ sở dữ liệu. Thay hai quyết định ngày 18 và 19/12 về việc này |
| 25/12/2026 | Cơ sở dữ liệu | Hai repo giữ migration giống nhau từng byte và chỉ thêm. Test ở mỗi repo so mã băm |
| 25/12/2026 | Document | Với nội dung website, ô, lựa chọn và document mà code chưa biết được giữ nguyên khi lưu, xuất bản và khôi phục. Document kiểu ô cấu hình vẫn theo quyết định ngày 19/12 |

### Đã làm ngày 25/12/2026, chờ duyệt

Những việc dưới đây được làm theo danh sách đề xuất, chưa phải quyết định đã duyệt:

| Phần | Cách đã chọn |
|---|---|
| Chạy SQL bằng một nút | Qua Management API của Supabase, chỉ khi có access token. Cách dán SQL luôn còn |
| Thêm project | Chọn mẫu rồi nối Supabase ngay trong lúc tạo. Bảng đọc được mở ở chế độ chỉ xem. Mẫu nào cũng không bật **Nội dung website** |
| Tạo bảng cho app | Bằng form, SQL dựng ở máy chủ, chỉ tạo mới, luôn bật RLS |
| Module mới | **Điều khiển app**, **Cờ tính năng**, **Thông báo trong app**, **Biến môi trường**, **Kho tệp**, **Tích hợp** |
| Biến môi trường | Giá trị nào cũng mã hoá. Máy build đọc qua `GET /api/v1/variables` bằng khoá máy chủ. Khoá đó đọc được mọi biến, nên tạo khoá cần mật khẩu và quyền sửa biến môi trường |
| App mất mạng | Bản cache cũ hơn một giờ không khoá được app |
