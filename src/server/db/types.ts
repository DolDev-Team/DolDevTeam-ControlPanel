import 'server-only'

export type Row = Record<string, unknown>

export type Where = Record<string, string | number | boolean | null>

export interface SelectOptions {
  columns?: string[]
  where?: Where
  orderBy?: { column: string; ascending?: boolean }[]
  limit?: number
  offset?: number
}

export interface WriteOptions {
  returning?: string[]
}

export type TableName =
  | 'operators'
  | 'roles'
  | 'role_assignments'
  | 'projects'
  | 'project_platforms'
  | 'environments'
  | 'client_keys'
  | 'connectors'
  | 'documents'
  | 'revisions'
  | 'audit_logs'
  | 'settings'
  | 'variables'
  | 'files'
  | 'schema_migrations'

/** Writes that must reach several tables or none, each one Postgres function */
export type FunctionName = 'create_project' | 'publish_document'

/** The environment as server code reads it; never logged, never sent to a client */
export type ServerEnv = Record<string, string | undefined>

export interface Database {
  /** Every matching row. Heavy columns only when named */
  select(table: TableName, options?: SelectOptions): Promise<Row[]>
  insert(table: TableName, rows: Row[], options?: WriteOptions): Promise<Row[]>
  update(
    table: TableName,
    where: Where,
    patch: Row,
    options?: WriteOptions
  ): Promise<Row[]>
  delete(table: TableName, where: Where): Promise<number>
  count(table: TableName, where?: Where): Promise<number>
  /** Runs one function with a JSON payload and returns the JSON it answers */
  call(name: FunctionName, payload: unknown): Promise<unknown>
  /** Throws a DbError when the database or its schema cannot be reached */
  ping(): Promise<void>
}
