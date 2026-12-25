import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { startAppEmulator } from './app-emulator'
import { startEmulator } from './supabase-emulator'

/**
 * `bun run dev:local`: the panel with a database on this machine, so it can be tried
 * and changed without touching the real one. Everything lives in `.data/`, which git
 * ignores; delete that folder to start over. Values set here win over any `.env`.
 *
 * `bun run dev:local start` serves the last `bun run build` instead, with the headers
 * and the Content-Security-Policy real visitors get.
 *
 * A second stand-in plays the Supabase project of an app, with people and tables in it,
 * for the modules that reach into one. Its address and key are printed at the start.
 */

const DATA_DIR = '.data'
const LOGIN_FILE = `${DATA_DIR}/dev-login.json`
const EMULATOR_PORT = 54390
const APP_PORT = 54391
const FILE_MODE = 0o600

interface DevLogin {
  email: string
  password: string
  encryptionKey: string
}

/** Made once per machine. Read the file to log in */
function devLogin(): DevLogin {
  if (existsSync(LOGIN_FILE)) {
    return JSON.parse(readFileSync(LOGIN_FILE, 'utf8')) as DevLogin
  }
  const login: DevLogin = {
    email: 'owner@example.com',
    password: randomBytes(18).toString('base64url'),
    encryptionKey: randomBytes(32).toString('base64'),
  }
  writeFileSync(LOGIN_FILE, JSON.stringify(login, null, 2), { mode: FILE_MODE })
  return login
}

mkdirSync(DATA_DIR, { recursive: true })
const login = devLogin()
const emulator = await startEmulator({
  dataDir: `${DATA_DIR}/supabase`,
  port: EMULATOR_PORT,
})
const app = await startAppEmulator({
  dataDir: `${DATA_DIR}/app-supabase`,
  port: APP_PORT,
})
process.stdout.write(
  [
    `Local database ready. Login: ${LOGIN_FILE}`,
    `Sample app to connect to: ${app.url}, Secret key ${app.key}`,
    '',
  ].join('\n')
)

const args = process.argv.slice(2)
const next = spawn(
  'node_modules/.bin/next',
  args[0] === 'start' ? args : ['dev', ...args],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      SUPABASE_URL: emulator.url,
      SUPABASE_SECRET_KEY: emulator.key,
      APP_ENCRYPTION_KEY: login.encryptionKey,
      ADMIN_EMAIL: login.email,
      ADMIN_PASSWORD: login.password,
      // Set and empty, so nothing from .env takes their place
      SUPABASE_SERVICE_ROLE_KEY: '',
      // The Management API acts on a whole real account: never from a local run
      SUPABASE_ACCESS_TOKEN: '',
      ADMIN_SESSION_SECRET: '',
    },
  }
)

const stop = () => next.kill('SIGTERM')
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
next.on('exit', (code) => {
  void Promise.all([emulator.stop(), app.stop()]).then(() =>
    process.exit(code ?? 0)
  )
})
