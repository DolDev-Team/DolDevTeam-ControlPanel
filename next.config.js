/** Sent everywhere. The admin rules below come later, so they win */
const GLOBAL_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Robots-Tag', value: 'noindex' },
]

/** https, or http on this machine: the same addresses src/server/env.ts takes */
const SUPABASE_ORIGIN =
  /^(https:\/\/[\w.-]+(:\d+)?|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/

/**
 * Where a browser sends the files of Kho tệp, straight to Supabase Storage. Next keeps
 * these headers in the build, so SUPABASE_URL has to be set while building.
 */
function supabaseOrigin() {
  try {
    const { origin } = new URL((process.env.SUPABASE_URL ?? '').trim())
    return SUPABASE_ORIGIN.test(origin) ? [origin] : []
  } catch {
    return []
  }
}

/**
 * Any script running on /admin holds every app, so this allows nothing from other
 * origins but images, which is what icons and uploads are, and sending files to our own
 * Supabase. Those of a database on this machine come over http. Next's dev server needs
 * eval and a websocket: production only.
 */
const adminCsp = () =>
  [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data: https: http://localhost:* http://127.0.0.1:*",
    "font-src 'self'",
    ["connect-src 'self'", ...supabaseOrigin()].join(' '),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')

const adminHeaders = () => [
  { key: 'Cache-Control', value: 'private, no-store' },
  ...(process.env.NODE_ENV === 'production'
    ? [{ key: 'Content-Security-Policy', value: adminCsp() }]
    : []),
]

/** The files in public/fonts carry a version in their name */
const FONT_HEADERS = [
  { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
]

const ADMIN_API_HEADERS = [{ key: 'Cache-Control', value: 'no-store' }]

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Do not write AGENTS.md into the repo on every next dev
  agentRules: false,
  poweredByHeader: false,
  // When two rules set one key, the later rule wins
  async headers() {
    return [
      { source: '/:path*', headers: GLOBAL_HEADERS },
      { source: '/fonts/:path*', headers: FONT_HEADERS },
      { source: '/admin/:path*', headers: adminHeaders() },
      { source: '/api/admin/:path*', headers: ADMIN_API_HEADERS },
    ]
  },
}

module.exports = nextConfig
