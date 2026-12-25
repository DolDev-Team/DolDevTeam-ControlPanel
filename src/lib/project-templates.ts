import type { Platform } from './platforms'
import { DEFAULT_ENVIRONMENTS } from './project-schema'
import type { EnvironmentInput } from './project-schema'

/** Starting points of the "add project" wizard. Every step stays editable after one */

export type ProjectTemplateId =
  | 'mobile'
  | 'mobile-desktop'
  | 'desktop'
  | 'website'
  | 'service'
  | 'custom'

export interface ProjectTemplate {
  id: ProjectTemplateId
  name: string
  description: string
  platforms: Platform[]
  environments: EnvironmentInput[]
  /** Ids from src/modules/registry.ts */
  modules: string[]
}

/** The content of the team's own site: a second project with it could be mistaken for it */
export const TEAM_SITE_MODULE = 'website'

const APP_MODULES = [
  'app-control',
  'feature-flags',
  'announcements',
  'remote-config',
  'app-users',
  'app-data',
  'custom-config',
  'variables',
  'files',
  'integration',
]

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'mobile',
    name: 'App di động',
    description: 'iOS và Android, đủ công cụ để vận hành một app.',
    platforms: ['ios', 'android'],
    environments: DEFAULT_ENVIRONMENTS,
    modules: APP_MODULES,
  },
  {
    id: 'mobile-desktop',
    name: 'App di động và máy tính',
    description: 'iOS, Android, macOS và Windows cùng một sản phẩm.',
    platforms: ['ios', 'android', 'macos', 'windows'],
    environments: DEFAULT_ENVIRONMENTS,
    modules: APP_MODULES,
  },
  {
    id: 'desktop',
    name: 'App máy tính',
    description: 'macOS và Windows, có kho tệp cho bộ cài.',
    platforms: ['macos', 'windows'],
    environments: DEFAULT_ENVIRONMENTS,
    modules: APP_MODULES,
  },
  {
    id: 'website',
    name: 'Website',
    description: 'Cấu hình riêng, thông báo, biến môi trường và tệp.',
    platforms: ['web'],
    environments: DEFAULT_ENVIRONMENTS,
    modules: [
      'announcements',
      'custom-config',
      'variables',
      'files',
      'integration',
    ],
  },
  {
    id: 'service',
    name: 'Dịch vụ / API',
    description: 'Phần chạy trên máy chủ: cờ tính năng, cấu hình và dữ liệu.',
    platforms: ['web'],
    environments: DEFAULT_ENVIRONMENTS,
    modules: [
      'feature-flags',
      'remote-config',
      'app-data',
      'custom-config',
      'variables',
      'files',
      'integration',
    ],
  },
  {
    id: 'custom',
    name: 'Tự chọn',
    description: 'Bật sẵn mọi thứ, rồi bỏ những gì không cần.',
    platforms: ['ios', 'android', 'macos', 'windows', 'web'],
    environments: DEFAULT_ENVIRONMENTS,
    modules: APP_MODULES,
  },
]

/** A template by its id, or the first one */
export function projectTemplate(id: ProjectTemplateId): ProjectTemplate {
  return PROJECT_TEMPLATES.find((row) => row.id === id) ?? PROJECT_TEMPLATES[0]
}
