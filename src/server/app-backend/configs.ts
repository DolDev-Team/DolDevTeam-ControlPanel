import 'server-only'
import type { AppConfig, ConfigVersion } from '~/lib/app-config'
import { isPlainObject } from '~/lib/objects'
import { ApiError } from '../http'
import { AppBackendError, appFetch } from './client'
import type { AppBackend } from './client'

/** Versions of a configuration an app keeps in its own table. Rows are only added */

/** Enough to go back some way; older ones are in the table itself */
const HISTORY = 20

const pathOf = ({ table }: AppConfig) => `/rest/v1/${table}`

function selectOf(config: AppConfig): string {
  const columns = [config.valueColumn, config.noteColumn, config.timeColumn]
  return [
    `${config.versionColumn}::text`,
    ...columns.filter((name) => name !== ''),
  ].join(',')
}

function readVersions(config: AppConfig, data: unknown): ConfigVersion[] {
  if (!Array.isArray(data)) throw new AppBackendError('invalid_response')
  return data.map((row: unknown) => {
    const version = isPlainObject(row) ? row[config.versionColumn] : null
    if (!isPlainObject(row) || typeof version !== 'string') {
      throw new AppBackendError('invalid_response')
    }
    const textAt = (name: string) => {
      const value = name === '' ? null : row[name]
      return typeof value === 'string' && value !== '' ? value : null
    }
    return {
      version,
      value: row[config.valueColumn],
      note: textAt(config.noteColumn),
      createdAt: textAt(config.timeColumn),
    }
  })
}

/** The latest versions, newest first. The first one is what the app uses */
export async function listVersions(
  backend: AppBackend,
  config: AppConfig,
  limit = HISTORY
): Promise<ConfigVersion[]> {
  const { data } = await appFetch(backend, pathOf(config), {
    query: {
      select: selectOf(config),
      order: `${config.versionColumn}.desc`,
      limit: String(limit),
    },
  })
  return readVersions(config, data)
}

/**
 * Adds a version on top of the one the person was looking at. The app's database gives
 * the number, so this panel can never write over one that is out there.
 */
export async function publishVersion(
  backend: AppBackend,
  config: AppConfig,
  {
    value,
    note,
    expectedVersion,
  }: { value: unknown; note: string; expectedVersion: string | null }
): Promise<{ before: ConfigVersion | null; after: ConfigVersion }> {
  const [latest] = await listVersions(backend, config, 1)
  if ((latest?.version ?? null) !== expectedVersion) {
    throw new ApiError(
      409,
      'version_changed',
      'Đã có phiên bản mới hơn phiên bản bạn đang xem. Hãy tải lại trang rồi xem lại thay đổi'
    )
  }
  const { data } = await appFetch(backend, pathOf(config), {
    method: 'POST',
    query: { select: selectOf(config) },
    headers: { Prefer: 'return=representation' },
    body: {
      [config.valueColumn]: value,
      ...(config.noteColumn && note ? { [config.noteColumn]: note } : {}),
    },
  })
  const [after] = readVersions(config, data)
  if (!after) throw new AppBackendError('invalid_response')
  return { before: latest ?? null, after }
}
