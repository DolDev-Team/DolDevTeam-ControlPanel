import type { ModuleManifest } from '../types'

export const variables: ModuleManifest = {
  id: 'variables',
  name: 'Biến môi trường',
  description: 'Kho giá trị bí mật và cấu hình lúc dựng app, được mã hoá.',
  icon: 'key',
  actions: ['read', 'data'],
  documents: [],
}
