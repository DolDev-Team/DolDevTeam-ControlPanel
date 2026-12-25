# Dol Dev Team Control Panel

Trang quản trị chung cho mọi dự án của Dol Dev Team: web, iOS, Android, macOS, Windows. Thêm một app mới là việc làm trên giao diện, không phải viết code.

- Kiến trúc, quyết định đã duyệt và lộ trình: [docs/architecture.md](docs/architecture.md)
- Thêm một loại tính năng mới: [docs/add-a-module.md](docs/add-a-module.md)
- Bộ giao diện và luật viết chữ: [src/components/admin/ui/README.md](src/components/admin/ui/README.md)

## Chạy thử trên máy, không cần Supabase

```bash
bun install
```

```bash
bun run dev:local
```

Mở http://localhost:3000. Cơ sở dữ liệu giả lập và thông tin đăng nhập nằm trong `.data/` (git bỏ qua): đọc `.data/dev-login.json` để đăng nhập, xoá thư mục `.data` để làm lại từ đầu. Cách chạy này không đụng tới dữ liệu thật, kể cả khi có tệp `.env`.

Cùng lúc đó có một **app mẫu** chạy ở `http://127.0.0.1:54391`: một project Supabase giả lập với 60 người dùng và các bảng giống Dol Share. Địa chỉ và Secret key của nó in ra lúc khởi động. Dùng nó để thử [phần dưới đây](#quản-lý-một-app-dùng-supabase) mà không chạm app thật.

Muốn xem đúng bản sẽ lên mạng, gồm cả Content-Security-Policy: chạy `bun run build` rồi `bun run dev:local start`.

## Chạy với Supabase thật

1. Sao chép `.env.example` thành `.env` rồi điền theo ghi chú trong đó. Bắt buộc: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `APP_ENCRYPTION_KEY`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`.
2. Chạy `bun run dev` và mở http://localhost:3000. Thiếu gì thì trang hướng dẫn cài đặt nói rõ việc cần làm tiếp.
3. Tạo bảng: chạy `bun run db migrate` nếu đã đặt `SUPABASE_ACCESS_TOKEN`. Không có token thì sao chép SQL trong trang hướng dẫn (hoặc lấy bằng `bun run db sql`), dán vào **SQL Editor** của Supabase rồi bấm **Run**. Chạy lại nhiều lần cũng không sao.
4. Đăng nhập bằng `ADMIN_EMAIL` và `ADMIN_PASSWORD`. Sau đó xoá `ADMIN_PASSWORD` khỏi môi trường.

Mọi bảng và hàm bắt đầu bằng `cp_`, nên dùng chung một project Supabase với app khác được.

**Giữ `APP_ENCRYPTION_KEY` ở nơi an toàn.** Nó mã hoá bí mật của các kết nối. Mất khoá này là phải nhập lại mọi bí mật.

Trên Vercel, khai báo các biến ở Project Settings > Environment Variables rồi Redeploy. `SUPABASE_URL` phải có ngay lúc build: Content-Security-Policy được chốt ở bước đó, thiếu thì trình duyệt chặn việc tải tệp lên **Kho tệp**. Đổi địa chỉ này xong cũng phải Redeploy.

## Quản lý nội dung website

Website của team (repo `DolDevTeam-NextJS-AdminPage`) có trang quản trị riêng ở `<địa chỉ website>/admin`, và đó là nơi sửa **mọi** nội dung của nó: trang chủ, sản phẩm, tin tức, trang tự tạo, thanh thông báo, trang pháp lý, menu, chữ nhỏ, thương hiệu và SEO.

Hai trang quản trị dùng chung một cơ sở dữ liệu Supabase, chung người vận hành và vai trò. Ở đây, module **Nội dung website** mở được sáu mục trong số đó (Trang chủ, Dự án, Thương hiệu và SEO, Portfolio, Liên hệ, Nhà phát triển) và sửa đúng những tài liệu mà `/admin` của website sửa. Ô hay mục nào module này chưa biết thì được giữ nguyên khi lưu, xuất bản và khôi phục.

Website đọc thẳng cơ sở dữ liệu, nên xuất bản ở đâu nó cũng nhận. Muốn website đổi ngay khi xuất bản từ đây thay vì sau tối đa 10 phút, làm một lần:

1. Mở **Nội dung website**, chọn môi trường website đang chạy (thường là Production), rồi mở **Kết nối website** và nhập địa chỉ website.
2. Dán dòng `CONTENT_SECRET` vào biến môi trường của website, rồi triển khai lại website. Khoá chỉ hiện một lần; mất thì bấm **Tạo khoá mới**.

Module này chỉ dành cho website của Dol Dev Team. Website của dự án khác dùng **Cấu hình riêng**, **Thông báo trong app** và **Kho tệp**.

## Quản lý một app dùng Supabase

Áp dụng cho mọi app có đăng nhập bằng Supabase Auth hoặc có bảng trong Supabase. Dol Share là ví dụ đầu tiên, và có sẵn mẫu.

Làm một lần cho mỗi app:

**Cách nhanh:** ở **Thêm project**, chọn mẫu **App di động** (hoặc loại phù hợp) rồi nối Supabase ngay trong bước cuối. Trang quản trị tự lưu kết nối, đọc danh sách bảng và mở chúng ở chế độ chỉ xem. Project đã có thì dùng **Cài đặt project > Kết nối > Nối Supabase tự động**. Chọn được project từ tài khoản khi đã lưu access token ở trang **Hệ thống**; chưa có thì dán Project URL và Secret key.

Làm từng bước, hoặc khi cần nhiều hơn chế độ chỉ xem:

1. Tạo project cho app, chọn các nền tảng của nó.
2. Trong **Cài đặt project > Module**, bật **Người dùng app**, **Dữ liệu app** và **Cấu hình riêng** (cái nào cần).
3. Trong **Cài đặt project > Kết nối**, thêm kết nối **Supabase của app**: Project URL và Secret key lấy ở Supabase > Settings > API Keys. Chọn đúng môi trường: kết nối để cho mọi môi trường thì Staging cũng sửa được dữ liệu thật. Bấm **Kiểm tra**.
4. **Dữ liệu app > Khai báo bảng > Lấy khai báo:** chọn **Mẫu Dol Share**, hoặc **Đọc từ Supabase của app** rồi chọn bảng. Xem lại, rồi **Xuất bản**. Bảng đọc từ Supabase bắt đầu ở chế độ chỉ xem.
5. **Cấu hình riêng > Khai báo cấu hình > Lấy khai báo:** với Dol Share, mẫu có sẵn **Hạn mức gói**. **Xuất bản**.
6. Mở **Người dùng app**. Nếu trang báo thiếu hàm hỗ trợ, bấm **Cài đặt tự động**, hoặc sao chép đoạn SQL ở đó và chạy một lần trong SQL Editor của app. Dol Share đã có sẵn.

Khai báo nằm riêng ở từng môi trường. **Sao chép khai báo** ở Staging rồi **Dán khai báo** ở Production để dùng lại.

| Việc | Ở đâu |
|---|---|
| Tìm, tạo, sửa, khoá, xoá người dùng app, thu hồi phiên | **Người dùng app**. Trang của từng người có cả dòng của họ ở các bảng đã khai báo |
| Xem và sửa bảng của app | **Dữ liệu app** |
| Tạo bảng mới cho app | **Dữ liệu app > Tạo bảng** |
| Bảo trì, bắt buộc cập nhật, cờ tính năng, thông báo | **Điều khiển app**, **Cờ tính năng**, **Thông báo trong app**. App chỉ nghe theo khi đã gắn mã ở trang **Tích hợp** |
| Token, mật khẩu ký app, biến của máy build | **Biến môi trường** |
| Đổi hạn mức gói | **Cấu hình riêng > Hạn mức gói**, rồi **Xem lại và xuất bản**. Mỗi lần là một phiên bản mới trong `entitlement_configs` |
| Xem việc đã làm | **Nhật ký** ở thanh bên. Nhật ký cũ trong app là bảng **Nhật ký quản trị của app** |
| Bật đăng nhập Apple, gia hạn client secret | **Người dùng app > Sign in with Apple**. Bấm **Đã tạo lại secret** để được nhắc trước khi hết hạn |

Mọi thay đổi có hiệu lực ngay trong app thật và đều hỏi lại mật khẩu của bạn. Không có bản nháp cho dữ liệu của app, và xoá thì không khôi phục được.

### Thêm một ô vào cấu hình đang dùng

1. **Nơi đọc phải biết ô mới trước.** Với Dol Share, đó là website: `src/server/plan-limits.ts` nhận ô mới và đã được triển khai. Website bỏ qua cả phiên bản có ô nó không biết, và app vẫn nhận phiên bản liền trước.
2. Thêm ô vào khai báo: mở cấu hình ở **Khai báo cấu hình**, thêm ô ở thẻ **Các ô nhập**, và thêm giá trị app đang dùng của ô đó vào **Giá trị app đang dùng**. Hoặc lấy lại từ mẫu: xoá cấu hình đó khỏi khai báo, **Lưu bản nháp**, rồi **Lấy khai báo**. Phải xoá trước vì mẫu không ghi đè khai báo đã có, và những gì bạn tự sửa trong khai báo cũ sẽ mất. Xong thì **Xuất bản** khai báo.
3. Mở cấu hình. Phiên bản cũ chưa có ô mới, nên form điền sẵn giá trị app đang dùng. Sửa nếu cần rồi **Xem lại và xuất bản**.

Mẫu Dol Share có thêm ô **Tốc độ** (`speedPercent`) từ ngày 19/12/2026. Project lấy mẫu trước đó cần làm bước 2.

## Nội dung đã xuất bản nằm ở đâu

Mỗi lần xuất bản ghi một tệp JSON lên Supabase Storage, và app hoặc website đọc tệp đó, không đọc trang quản trị. Trang này tắt thì chúng vẫn chạy.

| Bucket | Chứa gì |
|---|---|
| `cp-config` | `v1/<khoá công khai>.json`: mọi thứ đang xuất bản của một môi trường. `preview/…`: bản nháp gần nhất được xem trước |
| `cp-media` | Ảnh tải lên, theo thư mục của từng project |
| `cp-files` | Bộ cài và tài liệu của module **Kho tệp** |

Trang quản trị tự tạo các bucket này ở lần đầu cần tới, không phải làm gì trên Supabase. Tất cả đều công khai, nên **đừng đặt bí mật vào bất kỳ ô nào của một module**. Thu hồi một khoá công khai là xoá tệp của nó: app còn dùng khoá đó sẽ không đọc được nữa.

Nếu bản đã xuất bản chưa tới được tệp, trang của module hiện một dòng báo cùng nút **Gửi lại**.

## Lệnh

| Lệnh | Việc |
|---|---|
| `bun run dev` | Chạy với `.env` |
| `bun run dev:local` | Chạy với cơ sở dữ liệu giả lập và app mẫu |
| `bun run build`, `bun run start` | Dựng và chạy bản production |
| `bun test` | Test, dùng Postgres thật chạy trong bộ nhớ |
| `bun run lint`, `bun run type-check`, `bun run format` | Kiểm tra và định dạng mã |
| `bun run db sql` | In SQL để dán vào Supabase |
| `bun run db migrate` | Chạy SQL đó, bằng `SUPABASE_ACCESS_TOKEN` trong `.env` |
| `bun run db status` | Cấu hình đã đủ chưa, cấu trúc dữ liệu đã mới nhất chưa |
| `bun run db reset-password <email>` | Tạo mật khẩu dùng một lần khi chủ sở hữu quên mật khẩu |

`.husky/` có sẵn kiểm tra trước khi commit (chặn `.env`, lint, kiểu dữ liệu, lời nhắn theo Conventional Commits). Nó chỉ chạy sau khi bạn bật bằng `bunx husky install`.

## Thư mục

```
src/
  app/admin/           các trang
  app/api/admin/       API cho các trang
  components/admin/    giao diện; ui/ là bộ dùng chung
  lib/                 mã thuần, chạy được ở cả trình duyệt và máy chủ
  modules/             các module và nơi đăng ký
  server/              chỉ chạy ở máy chủ: dữ liệu, đăng nhập, mã hoá, nhật ký
scripts/               bun run db, bun run dev:local
tests/
docs/
```

## Luật không được phá

- **Mỗi trang tự kiểm tra quyền.** Trang trong `(panel)` bắt đầu bằng `requireAdmin` hoặc `requireProject`, và mỗi route API dùng các hàm bọc trong `src/server/http.ts`. Layout không thay được việc này.
- **Không có `loading.tsx` trong `(panel)`:** nó biến chuyển hướng và 404 thành 200.
- **Chỉ `src/server/env.ts` đọc `process.env`.** ESLint chặn nơi khác.
- **Bí mật không bao giờ quay lại trình duyệt** và không vào nhật ký. Chỉ hiện vài ký tự cuối.
- **Các module chạm vào Supabase của app không biết tên app hay bảng nào.** Tên chỉ nằm trong khai báo trên giao diện và trong mẫu điền sẵn (`templates.ts`), và mẫu chỉ là dữ liệu.
- **Không sửa một migration đã chạy.** Thêm tệp mới trong `src/server/db/migrations/`.
- **Mã project, id module và key của field không đổi** sau khi app đã phát hành dùng chúng.
- **Tên ô trong module Nội dung website là hợp đồng với website.** `tests/fixtures/website-file.json` là tệp thật mà module này xuất ra, và repo website giữ một bản để test. Đổi gì ở đó thì chạy `UPDATE_FIXTURES=1 bun test tests/website.test.ts`, chép tệp sang `tests/fixtures/control-panel.json` của website và chạy test ở cả hai bên.
