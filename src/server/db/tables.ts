import 'server-only'
import type { FunctionName, TableName } from './types'

export type ColumnType = 'text' | 'int' | 'bool' | 'json' | 'timestamp'

export interface ColumnDef {
  type: ColumnType
  nullable: boolean
  /** Left out of default reads and of the rows writes return */
  heavy: boolean
}

export interface TableDef {
  primaryKey: string
  columns: Record<string, ColumnDef>
}

type ColumnOptions = Partial<Omit<ColumnDef, 'type'>>

/** Builds a column: NOT NULL and not heavy unless told otherwise */
function column(type: ColumnType, options: ColumnOptions = {}): ColumnDef {
  return { type, nullable: false, heavy: false, ...options }
}

const text = (options?: ColumnOptions) => column('text', options)
const int = (options?: ColumnOptions) => column('int', options)
const bool = (options?: ColumnOptions) => column('bool', options)
const json = (options?: ColumnOptions) => column('json', options)
const timestamp = (options?: ColumnOptions) => column('timestamp', options)

const OPTIONAL = { nullable: true }

/**
 * Every table and function starts with this, so the panel can share a Supabase
 * project with the website (web_) and with an app that has tables of its own.
 */
export const TABLE_PREFIX = 'cp_'

/** A table's or function's name in Supabase */
export function physicalName(name: TableName | FunctionName): string {
  return `${TABLE_PREFIX}${name}`
}

/**
 * The schema as code: which names exist and how values convert. A test checks it
 * against the tables the migrations really make. No column has a default, so rows
 * are written complete and timestamps always come from the repositories.
 *
 * Heavy means "only when asked for by name": a password hash or an encrypted secret
 * must never ride along in a read that did not mean to fetch it.
 */
export const TABLES: Record<TableName, TableDef> = {
  operators: {
    primaryKey: 'id',
    columns: {
      id: text(),
      email: text(),
      name: text(),
      is_owner: bool(),
      password_hash: text({ heavy: true }),
      session_version: int(),
      failed_attempts: int(),
      locked_until: timestamp(OPTIONAL),
      last_login_at: timestamp(OPTIONAL),
      must_change_password: bool(),
      is_active: bool(),
      created_at: timestamp(),
      updated_at: timestamp(),
    },
  },
  roles: {
    primaryKey: 'id',
    columns: {
      id: text(),
      name: text(),
      description: text(OPTIONAL),
      permissions: json(),
      created_at: timestamp(),
      updated_at: timestamp(),
      updated_by: text(OPTIONAL),
    },
  },
  role_assignments: {
    primaryKey: 'id',
    columns: {
      id: text(),
      operator_id: text(),
      role: text(),
      project_id: text(OPTIONAL),
      platforms: text(),
      created_at: timestamp(),
      created_by: text(OPTIONAL),
    },
  },
  projects: {
    primaryKey: 'id',
    columns: {
      id: text(),
      slug: text(),
      name: text(),
      description: text(OPTIONAL),
      icon_url: text(OPTIONAL),
      modules: json(),
      is_archived: bool(),
      created_at: timestamp(),
      updated_at: timestamp(),
      updated_by: text(OPTIONAL),
    },
  },
  project_platforms: {
    primaryKey: 'id',
    columns: {
      id: text(),
      project_id: text(),
      platform: text(),
      identifier: text(OPTIONAL),
      store_url: text(OPTIONAL),
      created_at: timestamp(),
      updated_at: timestamp(),
    },
  },
  environments: {
    primaryKey: 'id',
    columns: {
      id: text(),
      project_id: text(),
      key: text(),
      name: text(),
      is_protected: bool(),
      sort_order: int(),
      created_at: timestamp(),
      updated_at: timestamp(),
    },
  },
  client_keys: {
    primaryKey: 'id',
    columns: {
      id: text(),
      project_id: text(),
      environment_id: text(),
      kind: text(),
      name: text(),
      public_value: text(OPTIONAL),
      hint: text(),
      key_hash: text({ heavy: true }),
      revoked_at: timestamp(OPTIONAL),
      created_at: timestamp(),
      created_by: text(OPTIONAL),
    },
  },
  connectors: {
    primaryKey: 'id',
    columns: {
      id: text(),
      project_id: text(),
      environment_id: text(OPTIONAL),
      type: text(),
      name: text(),
      config: json(),
      secret: text({ nullable: true, heavy: true }),
      secret_hint: text(OPTIONAL),
      expires_at: timestamp(OPTIONAL),
      check_ok: bool(OPTIONAL),
      checked_at: timestamp(OPTIONAL),
      created_at: timestamp(),
      updated_at: timestamp(),
      updated_by: text(OPTIONAL),
    },
  },
  documents: {
    primaryKey: 'id',
    columns: {
      id: text(),
      project_id: text(),
      environment_id: text(),
      module: text(),
      key: text(),
      draft: json(),
      published_value: json(OPTIONAL),
      published_number: int(),
      published_at: timestamp(OPTIONAL),
      published_by: text(OPTIONAL),
      created_at: timestamp(),
      updated_at: timestamp(),
      updated_by: text(OPTIONAL),
    },
  },
  revisions: {
    primaryKey: 'id',
    columns: {
      id: text(),
      document_id: text(),
      project_id: text(),
      environment_id: text(),
      module: text(),
      key: text(),
      number: int(),
      value: json(),
      note: text(OPTIONAL),
      restored_from: int(OPTIONAL),
      actor_id: text(OPTIONAL),
      actor_name: text(OPTIONAL),
      created_at: timestamp(),
    },
  },
  audit_logs: {
    primaryKey: 'id',
    columns: {
      id: text(),
      actor_id: text(OPTIONAL),
      actor_email: text(OPTIONAL),
      action: text(),
      project_id: text(OPTIONAL),
      environment_id: text(OPTIONAL),
      module: text(OPTIONAL),
      entity_type: text(OPTIONAL),
      entity_id: text(OPTIONAL),
      entity_label: text(OPTIONAL),
      before: json(OPTIONAL),
      after: json(OPTIONAL),
      ip: text(OPTIONAL),
      created_at: timestamp(),
    },
  },
  settings: {
    primaryKey: 'key',
    columns: {
      key: text(),
      value: json(OPTIONAL),
      secret: text({ nullable: true, heavy: true }),
      secret_hint: text(OPTIONAL),
      created_at: timestamp(),
      updated_at: timestamp(),
      updated_by: text(OPTIONAL),
    },
  },
  variables: {
    primaryKey: 'id',
    columns: {
      id: text(),
      project_id: text(),
      environment_id: text(OPTIONAL),
      name: text(),
      value: text({ heavy: true }),
      hint: text(),
      is_secret: bool(),
      note: text(OPTIONAL),
      created_at: timestamp(),
      updated_at: timestamp(),
      updated_by: text(OPTIONAL),
    },
  },
  files: {
    primaryKey: 'id',
    columns: {
      id: text(),
      project_id: text(),
      path: text(),
      name: text(),
      content_type: text(),
      size_bytes: int(),
      platform: text(OPTIONAL),
      version: text(OPTIONAL),
      note: text(OPTIONAL),
      created_at: timestamp(),
      created_by: text(OPTIONAL),
    },
  },
  schema_migrations: {
    primaryKey: 'version',
    columns: { version: int(), applied_at: timestamp() },
  },
}

/** Every column a read returns when none are named */
export function defaultColumns(table: TableName): string[] {
  const { columns } = TABLES[table]
  return Object.keys(columns).filter((name) => !columns[name].heavy)
}
