import type { Platform } from './platforms'

/**
 * What setting up Sign in with Apple for one app needs to be told, worked out from what
 * the project already knows. Neither the secret nor the .p8 file ever comes here.
 */

export interface AppleSetup {
  /** The App ID, from the project's iOS or macOS platform */
  bundleId: string | null
  /** As recorded on the connection; else what one would usually call it */
  servicesId: string | null
  /** From the app's Supabase connection */
  domain: string | null
  returnUrl: string | null
  providersUrl: string
}

const HOSTED = /^([a-z0-9]+)\.supabase\.co$/

export function appleSetup({
  platforms,
  servicesId,
  supabaseUrl,
}: {
  platforms: { platform: Platform; identifier: string | null }[]
  servicesId: string | null
  supabaseUrl: string | null
}): AppleSetup {
  const identifierOf = (wanted: Platform) =>
    platforms.find(({ platform }) => platform === wanted)?.identifier
  const bundleId = identifierOf('ios') ?? identifierOf('macos') ?? null
  const host =
    supabaseUrl && URL.canParse(supabaseUrl) ? new URL(supabaseUrl) : null
  const ref = host && HOSTED.exec(host.hostname)?.[1]
  return {
    bundleId,
    servicesId: servicesId ?? (bundleId && `${bundleId}.signin`),
    domain: host?.hostname ?? null,
    returnUrl: host && `${host.origin}/auth/v1/callback`,
    providersUrl: `https://supabase.com/dashboard/project/${
      ref ?? '_'
    }/auth/providers`,
  }
}

export const APPLE_LINKS = {
  membership: 'https://developer.apple.com/account',
  identifiers: 'https://developer.apple.com/account/resources/identifiers/list',
  keys: 'https://developer.apple.com/account/resources/authkeys/list',
  supabaseGuide:
    'https://supabase.com/docs/guides/auth/social-sign-in/auth-apple',
} as const

/** What Supabase's generator gives */
export const APPLE_SECRET_DEFAULT_DAYS = 180

const DAY_MS = 86_400_000

/** A calendar day moved by some days, with no time zone in it. The day itself if bad */
export function addDays(day: string, days: number): string {
  const start = Date.parse(`${day}T00:00:00Z`)
  return Number.isNaN(start)
    ? day
    : new Date(start + days * DAY_MS).toISOString().slice(0, 10)
}

/** '18/12/2026' for '2026-12-18' */
export function formatDay(day: string): string {
  return day.split('-').reverse().join('/')
}
