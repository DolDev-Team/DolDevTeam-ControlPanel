import type { ContentObject } from '~/lib/content-fields'

/**
 * Ready-made declarations, to start from. They are data and nothing else reads them:
 * once added they are ordinary rows of the document, and can be changed like any other.
 */

export interface TableTemplate {
  id: string
  label: string
  description: string
  tables: ContentObject[]
}

type Column = ContentObject

const column = (
  name: string,
  label: string,
  kind: string,
  flags: string[] = [],
  more: ContentObject = {}
): Column => ({ name, label, kind, flags, ...more })

const userId = (help = ''): Column =>
  column('user_id', 'Người dùng', 'uuid', ['key', 'list', 'user'], { help })

const deviceId = (help = ''): Column =>
  column('device_id', 'Thiết bị', 'uuid', ['key', 'list'], { help })

const IN_DEVICES = 'Phải có trong bảng Thiết bị của người này.'
const HAS_ACCOUNT = 'Phải là người dùng đã có trong mục Người dùng app.'

const TIERS = [
  { value: 'free', label: 'Free' },
  { value: 'pro', label: 'Pro' },
  { value: 'premium', label: 'Premium' },
]

/** Plans checked with RevenueCat, with a quota of paired devices: what Dol Share has */
const dolShare: TableTemplate = {
  id: 'dol-share',
  label: 'Dol Share',
  description:
    'Gói cước qua RevenueCat, thiết bị và hạn mức ghép cặp, mua trên web, quản trị viên, nhật ký và các phiên bản hạn mức.',
  tables: [
    {
      id: 'billing-accounts',
      name: 'billing_accounts',
      label: 'Tài khoản thanh toán',
      description: 'Mã RevenueCat và gói lần xác minh gần nhất của từng người.',
      note: 'App luôn hỏi RevenueCat rồi ghi đè gói, giờ xác minh và ngày hết hạn. Sửa ở đây chỉ đổi số liệu hiển thị, không cấp hay thu hồi gói.',
      deleteNote:
        'Thiết bị, lượt ghép cặp và sự kiện hạn mức của người này cũng bị xoá. Lần mở app sau, họ nhận mã RevenueCat mới và mất liên kết với gói đã mua cho tới khi khôi phục giao dịch.',
      operations: ['insert', 'update', 'delete'],
      orderBy: 'tier_verified_at',
      direction: 'desc',
      columns: [
        userId(HAS_ACCOUNT),
        column('app_user_id', 'Mã RevenueCat (App User ID)', 'uuid', ['list'], {
          fill: 'panel',
          help: 'Nối tài khoản với gói đã mua. Đổi mã này thì người dùng theo gói của mã mới.',
        }),
        column(
          'last_tier',
          'Gói',
          'select',
          ['list', 'nullable', 'users-list'],
          { options: TIERS }
        ),
        column('tier_verified_at', 'Xác minh gói lúc', 'timestamp', [
          'list',
          'nullable',
        ]),
        column('subscription_ends_at', 'Thuê bao hết hạn', 'timestamp', [
          'list',
          'nullable',
        ]),
      ],
    },
    {
      id: 'billing-devices',
      name: 'billing_devices',
      label: 'Thiết bị',
      description: 'Thiết bị mà mỗi người dùng đã đăng nhập app.',
      note: 'App tự thêm lại thiết bị ở lần đồng bộ kế tiếp. Bảng này chỉ có ID, nên muốn đổi thì xoá rồi thêm dòng mới.',
      deleteNote:
        'Lượt ghép cặp và sự kiện hạn mức của thiết bị này cũng bị xoá, nên hạn mức của nó được tính lại từ đầu.',
      operations: ['insert', 'delete'],
      direction: 'asc',
      columns: [
        userId('Người này phải có Tài khoản thanh toán trước.'),
        deviceId(),
      ],
    },
    {
      id: 'billing-peers',
      name: 'billing_peers',
      label: 'Lượt ghép cặp',
      description:
        'Các thiết bị khác đã ghép cặp, dùng để đếm hạn mức trong 24 giờ.',
      note: 'Dòng có lần ghép cặp cũ hơn 24 giờ bị app tự xoá ở lần đồng bộ kế tiếp.',
      deleteNote: 'Thiết bị này được trả lại một lượt trong hạn mức 24 giờ.',
      operations: ['insert', 'update', 'delete'],
      orderBy: 'last_seen_at',
      direction: 'desc',
      columns: [
        userId(),
        deviceId(IN_DEVICES),
        column('peer_id', 'Ghép với', 'uuid', ['key', 'list']),
        column('peer_name', 'Tên thiết bị ghép', 'text', ['list'], {
          maxLength: '40',
        }),
        column('last_seen_at', 'Ghép cặp gần nhất', 'timestamp', ['list'], {
          fill: 'panel',
        }),
        column('claim_id', 'Mã lượt ghép', 'uuid', [], { fill: 'panel' }),
        column(
          'previous_seen_at',
          'Lần ghép trước đó',
          'timestamp',
          ['nullable'],
          { help: 'App dùng để hoàn lại khi một lượt ghép bị huỷ.' }
        ),
        column('previous_name', 'Tên ở lần ghép trước đó', 'text', [
          'nullable',
        ]),
      ],
    },
    {
      id: 'billing-quota-events',
      name: 'billing_quota_events',
      label: 'Sự kiện hạn mức',
      description: 'Từng lần app xin, dùng hoặc huỷ một lượt ghép cặp.',
      note: 'App tự xoá sự kiện cũ hơn 7 ngày ở lần đồng bộ kế tiếp.',
      deleteNote:
        'App có thể gửi lại sự kiện này nếu máy của người dùng chưa đồng bộ xong.',
      operations: ['insert', 'update', 'delete'],
      orderBy: 'seen_at',
      direction: 'desc',
      columns: [
        userId(),
        deviceId(IN_DEVICES),
        column('event_id', 'Sự kiện', 'uuid', ['key'], { fill: 'panel' }),
        column('peer_id', 'Ghép với', 'uuid'),
        column('peer_name', 'Tên thiết bị ghép', 'text', ['list'], {
          maxLength: '40',
        }),
        column('state', 'Trạng thái', 'select', ['list'], {
          options: [
            { value: 'reserved', label: 'Đang giữ chỗ' },
            { value: 'committed', label: 'Đã dùng' },
            { value: 'cancelled', label: 'Đã huỷ' },
          ],
        }),
        column('seen_at', 'Xảy ra lúc', 'timestamp', ['list'], {
          fill: 'panel',
        }),
        column('created_at', 'Ghi nhận lúc', 'timestamp', [], {
          fill: 'panel',
        }),
      ],
    },
    {
      id: 'web-purchases',
      name: 'web_purchases',
      label: 'Đơn mua trên web',
      description: 'Đơn Pro và Premium trả qua PayOS cho bản desktop.',
      note: 'App tạo đơn và PayOS xác nhận thanh toán. Sửa tay sẽ lệch với tiền đã nhận, nên bảng này chỉ để xem. Cần thu hồi một gói đã trả thì bật Sửa dòng cho bảng này ở Khai báo bảng rồi đổi ô Hết hạn; việc đó không hoàn tiền.',
      operations: [],
      orderBy: 'created_at',
      direction: 'desc',
      columns: [
        column('order_code', 'Mã đơn', 'integer', ['key', 'list']),
        column('user_id', 'Người dùng', 'uuid', ['list', 'user']),
        column('tier', 'Gói', 'select', ['list'], { options: TIERS.slice(1) }),
        column('period', 'Kỳ', 'select', ['list'], {
          options: [
            { value: 'monthly', label: 'Tháng' },
            { value: 'annual', label: 'Năm' },
          ],
        }),
        column('amount', 'Số tiền (đồng)', 'integer'),
        column('status', 'Trạng thái', 'select', ['list'], {
          options: [
            { value: 'pending', label: 'Chờ thanh toán' },
            { value: 'paid', label: 'Đã thanh toán' },
          ],
        }),
        column('reference', 'Mã giao dịch', 'text', ['nullable']),
        column('payment_link_id', 'Mã liên kết PayOS', 'text', ['nullable']),
        column('created_at', 'Tạo lúc', 'timestamp', ['list']),
        column('paid_at', 'Thanh toán lúc', 'timestamp', ['nullable']),
        column('starts_at', 'Bắt đầu', 'timestamp', ['nullable']),
        column('ends_at', 'Hết hạn', 'timestamp', ['nullable']),
      ],
    },
    {
      id: 'admin-users',
      name: 'admin_users',
      label: 'Quản trị viên của bảng quản lý cũ',
      description:
        'Danh sách vai trò mà bảng quản lý cũ của Dol Share đã dùng.',
      note: 'App và máy chủ của app không đọc bảng này, nên thêm hay sửa ở đây không trao quyền gì trong app. Quyền quản trị trong app do biến ADMIN_USERNAME ở Supabase của app và vai trò gắn với tài khoản quyết định. Người đăng nhập trang quản trị này nằm ở mục Người vận hành.',
      deleteNote:
        'Chỉ xoá dòng ghi chép này. Tài khoản và quyền của họ trong app không đổi.',
      operations: ['insert', 'update', 'delete'],
      ownerOnly: true,
      orderBy: 'created_at',
      direction: 'desc',
      columns: [
        userId(HAS_ACCOUNT),
        column('role', 'Vai trò', 'select', ['list'], {
          options: [
            { value: 'viewer', label: 'Người xem' },
            { value: 'editor', label: 'Biên tập' },
            { value: 'owner', label: 'Chủ sở hữu' },
          ],
        }),
        column('created_at', 'Thêm lúc', 'timestamp', ['list'], {
          fill: 'panel',
        }),
        column('created_by', 'Người thêm (ID người dùng)', 'uuid', [
          'nullable',
        ]),
      ],
    },
    {
      id: 'admin-audit-log',
      name: 'admin_audit_log',
      label: 'Nhật ký quản trị của app',
      description:
        'Việc quản trị viên đã làm trong app, và những gì bảng quản lý cũ đã ghi.',
      note: 'Cơ sở dữ liệu chỉ cho thêm, không cho sửa hay xoá dòng nào. Việc làm từ trang này được ghi ở mục Nhật ký.',
      operations: [],
      orderBy: 'id',
      direction: 'desc',
      columns: [
        column('id', 'Số', 'integer', ['key']),
        column('created_at', 'Lúc', 'timestamp', ['list']),
        column('actor_email', 'Người làm', 'text', ['list', 'nullable']),
        column('actor_id', 'ID người làm', 'uuid', ['nullable']),
        column('action', 'Việc', 'text', ['list']),
        column('target_user_id', 'Người dùng liên quan', 'uuid', [
          'list',
          'nullable',
          'user',
        ]),
        column('detail', 'Chi tiết', 'json', ['nullable']),
      ],
    },
    {
      id: 'entitlement-configs',
      name: 'entitlement_configs',
      label: 'Các phiên bản hạn mức',
      description:
        'Mỗi lần xuất bản hạn mức là một dòng. App dùng dòng mới nhất.',
      note: 'Xuất bản phiên bản mới ở mục Cấu hình riêng của app.',
      operations: [],
      orderBy: 'version',
      direction: 'desc',
      columns: [
        column('version', 'Phiên bản', 'integer', ['key', 'list']),
        column('config', 'Hạn mức', 'json'),
        column('note', 'Ghi chú', 'text', ['list', 'nullable']),
        column('created_by', 'Người tạo (ID người dùng)', 'uuid', ['nullable']),
        column('created_at', 'Tạo lúc', 'timestamp', ['list']),
      ],
    },
  ],
}

export const TABLE_TEMPLATES: TableTemplate[] = [dolShare]
