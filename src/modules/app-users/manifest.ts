import type { ModuleManifest } from '../types'

/**
 * The accounts of an app that signs people in with Supabase Auth. It keeps nothing of
 * its own: every request goes to the app's project, over the connection of the
 * environment.
 */
export const appUsers: ModuleManifest = {
  id: 'app-users',
  name: 'Người dùng app',
  description:
    'Tài khoản đăng nhập của app: tìm, sửa, khoá, thu hồi phiên và xoá.',
  icon: 'people',
  actions: ['read', 'support'],
  documents: [],
}
