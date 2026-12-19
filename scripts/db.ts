import { loadEnvConfig } from '@next/env'
import { generateOneTimePassword, hashPassword } from '~/server/auth/password'
import { getDb, isDbError } from '~/server/db'
import { migrationSql } from '~/server/db/migrations'
import { writeAudit } from '~/server/repositories/audit'
import { findForLogin, setPassword } from '~/server/repositories/operators'
import { SETUP_STEPS, checkPanelStatus } from '~/server/status'

/**
 * Database chores from the command line. `bun run db <command>` runs this with
 * `--no-env-file`, so `.env` is read by the same parser Next uses, and with
 * `--conditions=react-server`, so `server-only` lets these modules load. No value from
 * `.env` is ever printed.
 */

const USAGE = `Usage: bun run db <command>

  sql                      print the SQL for the Supabase SQL Editor
  status                   is the panel configured, and is its schema up to date
  reset-password <email>   make a one-time password, clear any lock, end sessions`

/** Results go to stdout, so `bun run db sql > file` is pure SQL */
function say(line: string): void {
  process.stdout.write(`${line}\n`)
}

/** Everything else goes to stderr */
function warn(line: string): void {
  process.stderr.write(`${line}\n`)
}

async function status(): Promise<number> {
  const result = await checkPanelStatus()
  const step = SETUP_STEPS[result.state]
  say(`${result.state}: ${step.title}`)
  if (result.state === 'ready') {
    say(
      `schema ${result.schemaVersion}/${result.latestSchemaVersion}, ${result.adminCount} operators`
    )
    return 0
  }
  say(step.action)
  if (result.missing.length > 0) say(`Missing: ${result.missing.join(', ')}`)
  return 1
}

async function resetPassword(email: string | undefined): Promise<number> {
  if (!email) {
    warn(USAGE)
    return 2
  }
  const db = await getDb()
  const operator = await findForLogin(db, email)
  if (!operator) {
    warn('No operator has that email')
    return 1
  }
  const password = generateOneTimePassword()
  await setPassword(db, operator.id, await hashPassword(password), {
    mustChange: true,
  })
  await writeAudit(db, {
    action: 'operator.reset',
    entityType: 'operator',
    entityId: operator.id,
    entityLabel: operator.name,
  })
  say(`One-time password: ${password}`)
  warn('It is shown only now, and must be replaced at the next login.')
  if (!operator.isActive)
    warn('This account is disabled: it cannot log in yet.')
  return 0
}

async function main(): Promise<number> {
  const [command, argument] = process.argv.slice(2)
  if (command === 'sql') {
    say(migrationSql())
    return 0
  }
  loadEnvConfig(process.cwd(), true, { info: () => undefined, error: warn })
  if (command === 'status') return status()
  if (command === 'reset-password') return resetPassword(argument)
  warn(USAGE)
  return 2
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    warn(isDbError(error) ? `Database error: ${error.code}` : String(error))
    process.exit(1)
  }
)
