import type { ModuleManifest } from '../types'

export const integration: ModuleManifest = {
  id: 'integration',
  name: 'Tích hợp',
  description: 'Địa chỉ, khoá và mã mẫu để app đọc cấu hình từ đây.',
  icon: 'code',
  actions: ['read'],
  documents: [],
}
