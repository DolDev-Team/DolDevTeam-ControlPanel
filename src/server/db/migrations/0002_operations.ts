import 'server-only'
import { secureTables } from './security'

export const version = 2

/**
 * What running projects needs beyond configuration: settings of the panel itself, the
 * variables of each project, and the files it hands out. Only adds tables, so a panel or
 * website still on version 1 keeps working while the other one is updated.
 */
export const sql = `-- Dol Dev Team Control Panel, schema version 2. Safe to run more than once.
-- Adds three tables and changes nothing that is already there.

create table if not exists public.cp_settings (
  key text primary key check (key ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'),
  value jsonb,
  secret text,
  secret_hint text,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  updated_by text
);

create table if not exists public.cp_variables (
  id text primary key,
  project_id text not null references public.cp_projects (id) on delete cascade,
  environment_id text references public.cp_environments (id) on delete cascade,
  name text not null check (name ~ '^[A-Za-z_][A-Za-z0-9_]{0,127}$'),
  value text not null,
  hint text not null,
  is_secret boolean not null,
  note text,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  updated_by text
);

-- One name once per environment, and once among those every environment shares
create unique index if not exists cp_variables_name_key
  on public.cp_variables (project_id, coalesce(environment_id, ''), name);
create index if not exists cp_variables_environment_idx
  on public.cp_variables (environment_id);

create table if not exists public.cp_files (
  id text primary key,
  project_id text not null references public.cp_projects (id) on delete cascade,
  path text not null unique,
  name text not null,
  content_type text not null,
  size_bytes integer not null check (size_bytes >= 0),
  platform text check (platform in ('ios', 'android', 'macos', 'windows', 'web')),
  version text,
  note text,
  created_at timestamptz(3) not null,
  created_by text
);

create index if not exists cp_files_project_idx
  on public.cp_files (project_id, created_at desc);

${secureTables(['cp_settings', 'cp_variables', 'cp_files'])}

insert into public.cp_schema_migrations (version, applied_at)
  values (2, now())
  on conflict (version) do nothing;

notify pgrst, 'reload schema';
`
