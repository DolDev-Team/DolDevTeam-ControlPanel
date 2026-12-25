# Bàn giao: hệ sinh thái Dol Dev Team (25/12/2026)

Tệp này đủ để làm tiếp trên máy khác mà không cần cuộc trò chuyện cũ. Kiến trúc nằm ở [docs/architecture.md](docs/architecture.md), cách thêm module ở [docs/add-a-module.md](docs/add-a-module.md), cách app đọc cấu hình ở [docs/client.md](docs/client.md).

## Mục tiêu

1. **Website** (repo `doldevteam-nextjs-website`): giới thiệu mọi dự án của team, `/admin` sửa được toàn bộ nội dung.
2. **Control panel** (repo này): quản trị mọi dự án sau này, nối thẳng Supabase. Thêm dự án mới là quản trị được ngay, không phải thao tác tay trên Supabase.

## Giới hạn chủ dự án đặt ra

- Hỏi trước khi commit, push, deploy hoặc chạy migration lên Supabase thật.
- Database chỉ được thêm: không đổi tên hay xoá bảng, cột `cp_*` và trường trong tài liệu.
- Không mở hay in giá trị bí mật.
- Giữ repo control panel. Không đưa phần quản trị app Dol Share vào `/admin` của website.
- Giữ cách dán SQL bằng tay, vì Supabase Management API còn Beta.
- Theo `AGENTS.md` trong repo `dolshare-expo-app`.

## Đang ở đâu

| Nơi           | Nhánh                        | Tình trạng                                                                    |
| ------------- | ---------------------------- | ----------------------------------------------------------------------------- |
| Control panel | `feat/project-operations`    | Xong, đã kiểm tra trên máy                                                    |
| Website       | `dev`                        | Xong, đã kiểm tra trên máy. Website thật chạy `main`, bản đó chưa có `/admin` |
| App Dol Share | `claude/elated-tesla-f2eafc` | Đang dở, mã mới ở `src/control/`. Đọc `HANDOFF-CONTROL.md` ở nhánh đó nếu có  |

Chưa deploy gì, và migration 0002 chưa chạy trên Supabase thật. Những phần đã làm được liệt kê ở bảng "Đã làm ngày 25/12/2026" trong `docs/architecture.md` và trong README của từng repo.

**Đã kiểm tra:** type-check, lint, build và toàn bộ test (control panel 462, website 844). Đã chạy thử trong trình duyệt với database giả lập: thêm project từ mẫu và nối Supabase, các module mới, hai trang quản trị cùng sửa một nội dung.

**Chưa kiểm tra:**

- Supabase thật: nút chạy migration, tạo bảng, chọn project từ tài khoản, tải tệp lên Storage.
- Chạy trên Vercel.
- Mã mẫu cho app: Swift và Kotlin chưa biên dịch, Expo và Electron mới kiểm tra kiểu.

## Mở trên máy mới

```bash
git clone https://github.com/DolDev-Team/doldevteam-nextjs-controlpanel.git
git clone https://github.com/DolDev-Team/doldevteam-nextjs-website.git doldevteam-nextjs-web
git clone https://github.com/DolDev-Team/dolshare-expo-app.git
git -C doldevteam-nextjs-controlpanel switch feat/project-operations
git -C doldevteam-nextjs-web switch dev
git -C dolshare-expo-app switch claude/elated-tesla-f2eafc
```

Trong từng repo web, chạy `bun install` rồi `bun run dev:local`. Cách này dùng database giả lập trên máy, không cần `.env` và không chạm dữ liệu thật. Tài khoản đăng nhập nằm trong thư mục `.data/` của repo.

Các tệp `.env` không nằm trong git. Chỉ cần chép chúng sang khi muốn chạy với Supabase thật hoặc build app.

Kiểm tra ở mỗi repo web: `bun run test`, `bun run type-check`, `bun run lint`, `bun run build`.

## Việc tiếp theo

1. **Chủ dự án xem lại.** Toàn bộ đề xuất ngày 25/12/2026 đã được làm khi chưa duyệt. Muốn bỏ phần nào thì bỏ trước khi deploy. Nên đọc trước:
   - `src/server/db/migrations/0002_operations.ts`: ba bảng mới
   - `src/server/app-backend/client.ts` và `sql.ts`: chặn nối nhầm database của chính control panel, kiểm tra khoá trước khi chạy SQL
   - `src/server/provision.ts`: các bước tự nối Supabase
   - `src/app/api/admin/projects/[project]/keys/route.ts`: tạo khoá máy chủ cần mật khẩu
2. **Đưa lên mạng** theo đúng thứ tự này, hỏi trước từng bước:
   1. Chạy migration 0002: `bun run db migrate` khi có `SUPABASE_ACCESS_TOKEN`, hoặc dán SQL của `bun run db sql` vào SQL Editor. Nó chỉ thêm ba bảng. Theo mã nguồn, control panel đang chạy vẫn dùng được database đó.
   2. Deploy control panel. `SUPABASE_URL` phải có ngay lúc build.
   3. Deploy website bằng cách đưa `dev` vào `main`. Đây là lần đầu website thật có `/admin`, nên đặt các biến trong mục "Deploying on Vercel" của README website trước.
3. **Trang `/dolshare/payment` trên website.** PayOS đưa người mua về đây nhưng trang đang trả 404. Chưa viết mã, thiết kế ở cuối tệp này.
4. **Gắn cấu hình vào app Dol Share.** Chưa gắn thì bảo trì, bắt buộc cập nhật, cờ tính năng và thông báo chưa có tác dụng trong app.
5. **`/api/dolshare/entitlements` trả 503** trên website thật. Có thể Vercel thiếu `DOLSHARE_SUPABASE_URL` hoặc `DOLSHARE_SUPABASE_SECRET_KEY`.
6. **Project `dol-share`** có bốn môi trường mang tên biến (`admin-username`, `expo-token`, `keystore-path`, `keystore-password`) và chưa có Staging, Production. Không in giá trị, không tự xoá. Chủ dự án quyết định việc chuyển chúng sang **Biến môi trường**.
7. **Trang pháp lý tiếng Việt** của các app khác Dol Share đang tắt, chờ người có chuyên môn duyệt. Tin tức và trang tự tạo chưa có trong menu.

## Dễ vấp

- **Đừng xuất bản mục "Dự án" từ control panel bản cũ.** Nó xoá `releaseUrl` và biến link tải cho Mac Intel thành Google Play.
- Tệp migration ở hai repo phải giống nhau từng byte, có test so mã băm. Bảng mới tiếp theo nằm ở migration 0003.
- Cột mới ở bảng project, nền tảng, môi trường và khoá phải cho phép null. Không định nghĩa lại hàm đã có, không dọn `cp_audit_logs`.
- Content-Security-Policy của control panel chốt lúc build. Muốn thử Kho tệp với bản build trên máy thì build với `SUPABASE_URL=http://127.0.0.1:54390`.
- Website chưa được nối trong **Kết nối website** thì nội dung xuất bản từ control panel hiện ra sau tối đa 10 phút.
- App trên iPhone không được nhắc tới payOS.

## Thiết kế trang `/dolshare/payment`

Máy chủ chỉ so khớp ba tham số `code`, `cancel`, `status`, theo [tài liệu Return URL của PayOS](https://payos.vn/docs/du-lieu-tra-ve/return-url/). Không in giá trị nào trên địa chỉ ra trang.

| Trang hiện         | Khi địa chỉ có                                                |
| ------------------ | ------------------------------------------------------------- |
| Đã nhận thanh toán | `code=00`, `cancel=false`, `status=PAID`                      |
| Đang xử lý         | `code=00`, `cancel=false`, `status=PENDING` hoặc `PROCESSING` |
| Đã huỷ             | `code=00`, `cancel=true`, `status=CANCELLED`                  |
| Không rõ           | Mọi trường hợp khác, kể cả `UNDERPAID`, `EXPIRED`, `FAILED`   |

- Trang nhắc người mua quay lại Dol Share trên máy tính, mở mục **Gói** và bấm **Kiểm tra lại**. Không nói gói đã mở, vì việc đó do webhook làm.
- Có nút tới trang Liên hệ cho người đã trả tiền mà gói chưa cập nhật.
- Chữ có tiếng Việt và tiếng Anh, sửa ở **Chữ chung** trong `/admin`: thêm vào `src/lib/content/texts.ts` và `src/documents/texts.ts` của website.
- Trang để `noindex`, không vào sitemap. Giữ nguyên `robots.txt`, vì chặn ở đó thì Google không đọc được `noindex`.
