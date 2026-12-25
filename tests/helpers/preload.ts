import { mock } from 'bun:test'

/**
 * Runs before every test file (bunfig.toml). Server modules start with
 * `import 'server-only'`, which throws outside React's server condition, and
 * next/headers throws outside a request.
 */
mock.module('server-only', () => ({}))

const noCookies = {
  get: () => undefined,
  getAll: () => [],
  has: () => false,
  set: () => undefined,
  delete: () => undefined,
}

mock.module('next/headers', () => ({
  cookies: async () => noCookies,
  headers: async () => new Headers(),
}))

// A shell variable must not point a test at a real project
for (const name of [
  'SUPABASE_URL',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_ACCESS_TOKEN',
  'APP_ENCRYPTION_KEY',
  'ADMIN_SESSION_SECRET',
  'ADMIN_EMAIL',
  'ADMIN_PASSWORD',
  'CRON_SECRET',
  'TRUST_PROXY',
  'VERCEL',
]) {
  delete process.env[name]
}
