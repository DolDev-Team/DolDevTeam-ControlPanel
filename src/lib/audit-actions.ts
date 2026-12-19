/** Every action the log can hold, with the words the Nhật ký page shows */
export const AUDIT_ACTIONS = {
  'auth.login': 'Đăng nhập',
  'auth.logout': 'Đăng xuất',
  'auth.locked': 'Tài khoản bị tạm khoá sau nhiều lần đăng nhập sai',
  'auth.step_up_failed': 'Nhập sai mật khẩu xác nhận',
  'bootstrap.success': 'Tạo chủ sở hữu đầu tiên',
  'bootstrap.failed': 'Đăng nhập lần đầu thất bại',
  'account.update': 'Sửa tài khoản của mình',
  'account.password': 'Đổi mật khẩu',
  'operator.create': 'Thêm người vận hành',
  'operator.update': 'Sửa người vận hành',
  'operator.delete': 'Xoá người vận hành',
  'operator.reset': 'Đặt lại mật khẩu người vận hành',
  'role.create': 'Thêm vai trò',
  'role.update': 'Sửa vai trò',
  'role.delete': 'Xoá vai trò',
  'project.create': 'Thêm project',
  'project.update': 'Sửa project',
  'project.platforms': 'Sửa nền tảng',
  'project.delete': 'Xoá project',
  'environment.create': 'Thêm môi trường',
  'environment.update': 'Sửa môi trường',
  'environment.delete': 'Xoá môi trường',
  'key.create': 'Tạo khoá',
  'key.revoke': 'Thu hồi khoá',
  'connector.create': 'Thêm kết nối',
  'connector.update': 'Sửa kết nối',
  'connector.delete': 'Xoá kết nối',
  'connector.test': 'Kiểm tra kết nối',
  'media.upload': 'Tải ảnh lên',
  'media.delete': 'Xoá ảnh',
  'delivery.resend': 'Gửi lại nội dung đã xuất bản',
  'document.save': 'Lưu bản nháp',
  'document.publish': 'Xuất bản',
  'document.restore': 'Khôi phục bản cũ',
  'app_user.create': 'Thêm người dùng app',
  'app_user.update': 'Sửa người dùng app',
  'app_user.ban': 'Khoá người dùng app',
  'app_user.unban': 'Mở khoá người dùng app',
  'app_user.revoke': 'Thu hồi phiên của người dùng app',
  'app_user.delete': 'Xoá người dùng app',
  'app_data.create': 'Thêm dòng vào dữ liệu app',
  'app_data.update': 'Sửa dòng trong dữ liệu app',
  'app_data.delete': 'Xoá dòng khỏi dữ liệu app',
  'app_config.publish': 'Xuất bản cấu hình riêng của app',
} as const

export type AuditAction = keyof typeof AUDIT_ACTIONS

export function auditLabel(action: string): string {
  return Object.hasOwn(AUDIT_ACTIONS, action)
    ? AUDIT_ACTIONS[action as AuditAction]
    : action
}
