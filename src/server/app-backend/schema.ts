import 'server-only'
import { isAppIdentifier } from '~/lib/app-tables'
import type { AppColumnKind } from '~/lib/app-tables'
import type { ContentObject } from '~/lib/content-fields'
import { isPlainObject } from '~/lib/objects'
import type { PlainObject } from '~/lib/objects'
import { AppBackendError, appFetch } from './client'
import type { AppBackend } from './client'

/**
 * The tables an app's project really has, as declarations to start from. The Data API
 * describes itself to a Secret key, so nobody has to type out names and kinds.
 */

const KINDS: Record<string, AppColumnKind> = {
  uuid: 'uuid',
  smallint: 'integer',
  integer: 'integer',
  bigint: 'integer',
  numeric: 'number',
  real: 'number',
  'double precision': 'number',
  boolean: 'boolean',
  date: 'date',
  'timestamp with time zone': 'timestamp',
  json: 'json',
  jsonb: 'json',
}

/** Anything without a box of its own, a time without a zone too, is edited as text */
function kindOf(column: PlainObject): AppColumnKind {
  if (Array.isArray(column.enum)) return 'select'
  const format = typeof column.format === 'string' ? column.format : ''
  if (format.endsWith('[]') || column.type === 'array') return 'json'
  return Object.hasOwn(KINDS, format) ? KINDS[format] : 'text'
}

/** 'Last sign in at' for last_sign_in_at: a start, to be renamed */
function labelOf(name: string): string {
  const words = name.replace(/_+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const LISTED = 5

function toColumns(definition: PlainObject): ContentObject[] {
  const properties = isPlainObject(definition.properties)
    ? definition.properties
    : {}
  const required = Array.isArray(definition.required) ? definition.required : []
  let listed = 0
  let hasUser = false
  return Object.entries(properties).flatMap(([name, value]) => {
    if (!isAppIdentifier(name) || !isPlainObject(value)) return []
    const kind = kindOf(value)
    const about = typeof value.description === 'string' ? value.description : ''
    const isKey = about.includes('<pk/>')
    const isUser = kind === 'uuid' && name === 'user_id' && !hasUser
    hasUser ||= isUser
    const isListed = kind !== 'json' && (isKey || listed < LISTED)
    if (isListed) listed += 1
    return [
      {
        name,
        label: labelOf(name),
        kind,
        flags: [
          ...(isKey ? ['key'] : []),
          ...(isListed ? ['list'] : []),
          ...(required.includes(name) ? [] : ['nullable']),
          ...(isUser ? ['user'] : []),
        ],
        fill: value.default === undefined ? '' : 'database',
        options: Array.isArray(value.enum)
          ? value.enum.map((option) => ({
              value: String(option),
              label: labelOf(String(option)),
            }))
          : [],
        maxLength:
          typeof value.maxLength === 'number' ? String(value.maxLength) : '',
      },
    ]
  })
}

/**
 * Every table and view the Secret key can read, in the order of their names. They start
 * as read only: what may change is for a person to decide.
 */
export async function describeTables(
  backend: AppBackend
): Promise<ContentObject[]> {
  const { data } = await appFetch(backend, '/rest/v1/', {
    headers: { Accept: 'application/openapi+json' },
  })
  const definitions = isPlainObject(data) ? data.definitions : undefined
  if (!isPlainObject(definitions)) throw new AppBackendError('invalid_response')
  return Object.entries(definitions)
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .flatMap(([name, definition]) => {
      if (!isAppIdentifier(name) || !isPlainObject(definition)) return []
      const columns = toColumns(definition)
      if (columns.length === 0) return []
      return [
        {
          name,
          label: labelOf(name),
          description:
            typeof definition.description === 'string'
              ? definition.description.slice(0, 300)
              : '',
          operations: [],
          orderBy: '',
          direction: 'desc',
          columns,
        },
      ]
    })
}
