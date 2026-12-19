/** Every operating system a project can ship on, in the order tabs show them */
export const PLATFORMS = ['ios', 'android', 'macos', 'windows', 'web'] as const

export type Platform = (typeof PLATFORMS)[number]

export const PLATFORM_LABELS: Record<Platform, string> = {
  ios: 'iOS',
  android: 'Android',
  macos: 'macOS',
  windows: 'Windows',
  web: 'Web',
}

/** What the identifier of each platform is called by the people who issue it */
export const IDENTIFIER_LABELS: Record<Platform, string> = {
  ios: 'Bundle ID',
  android: 'Package name',
  macos: 'Bundle ID',
  windows: 'App ID',
  web: 'Tên miền',
}

export const IDENTIFIER_EXAMPLES: Record<Platform, string> = {
  ios: 'com.doldev.share',
  android: 'com.doldev.share',
  macos: 'com.doldev.share',
  windows: 'com.doldev.share',
  web: 'example.com',
}

/** Which platforms a role assignment reaches */
export const PLATFORM_SCOPES = ['all', 'mobile', 'desktop', 'web'] as const

export type PlatformScope = (typeof PLATFORM_SCOPES)[number]

export const PLATFORM_SCOPE_LABELS: Record<PlatformScope, string> = {
  all: 'Mọi nền tảng',
  mobile: 'Mobile (iOS, Android)',
  desktop: 'Desktop (macOS, Windows)',
  web: 'Web',
}

const SCOPE_PLATFORMS: Record<PlatformScope, readonly Platform[]> = {
  all: PLATFORMS,
  mobile: ['ios', 'android'],
  desktop: ['macos', 'windows'],
  web: ['web'],
}

/**
 * Where a value applies: one platform, or `base`, the value every platform falls
 * back to.
 */
export type Layer = Platform | 'base'

/** Changing the base value changes every platform, so only `all` covers it */
export function scopeCovers(scope: PlatformScope, layer: Layer): boolean {
  if (scope === 'all') return true
  return layer !== 'base' && SCOPE_PLATFORMS[scope].includes(layer)
}

export function layerLabel(layer: Layer): string {
  return layer === 'base' ? 'Giá trị chung' : PLATFORM_LABELS[layer]
}

/** Puts platforms in the order of PLATFORMS, whatever order they were stored in */
export function sortPlatforms<T extends { platform: Platform }>(
  rows: T[]
): T[] {
  return [...rows].sort(
    (a, b) => PLATFORMS.indexOf(a.platform) - PLATFORMS.indexOf(b.platform)
  )
}
