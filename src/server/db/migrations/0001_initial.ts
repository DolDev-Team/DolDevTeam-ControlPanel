import 'server-only'
import { secureFunctions, secureTables } from './security'

export const version = 1

/**
 * The schema. Safe to run more than once, and pasted whole into the SQL Editor of
 * Supabase.
 *
 * Timestamps are timestamptz(3): milliseconds are stored whatever is written, so a
 * compare-and-set on a value read back can always match.
 *
 * cp_publish_document locks the document, then writes the revision and moves the
 * published value in one step. Two people publishing at once cannot both get number
 * 8, and a revision can never exist that was not published.
 */
export const sql = `-- Dol Dev Team Control Panel, schema version 1. Safe to run more than once.
-- Every table and function starts with cp_, so this can share a Supabase project
-- with other apps without touching their tables.

create table if not exists public.cp_operators (
  id text primary key,
  email text not null unique check (email = lower(email)),
  name text not null,
  is_owner boolean not null,
  password_hash text not null,
  session_version integer not null,
  failed_attempts integer not null,
  locked_until timestamptz(3),
  last_login_at timestamptz(3),
  must_change_password boolean not null,
  is_active boolean not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null
);

create table if not exists public.cp_roles (
  id text primary key,
  name text not null unique,
  description text,
  permissions jsonb not null check (jsonb_typeof(permissions) = 'array'),
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  updated_by text
);

create table if not exists public.cp_projects (
  id text primary key,
  slug text not null unique check (slug ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'),
  name text not null,
  description text,
  icon_url text,
  modules jsonb not null check (jsonb_typeof(modules) = 'array'),
  is_archived boolean not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  updated_by text
);

create table if not exists public.cp_role_assignments (
  id text primary key,
  operator_id text not null references public.cp_operators (id) on delete cascade,
  role text not null,
  project_id text references public.cp_projects (id) on delete cascade,
  platforms text not null check (platforms in ('all', 'mobile', 'desktop', 'web')),
  created_at timestamptz(3) not null,
  created_by text
);

create index if not exists cp_role_assignments_operator_idx
  on public.cp_role_assignments (operator_id);
create index if not exists cp_role_assignments_project_idx
  on public.cp_role_assignments (project_id);

create table if not exists public.cp_project_platforms (
  id text primary key,
  project_id text not null references public.cp_projects (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android', 'macos', 'windows', 'web')),
  identifier text,
  store_url text,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  unique (project_id, platform)
);

create table if not exists public.cp_environments (
  id text primary key,
  project_id text not null references public.cp_projects (id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'),
  name text not null,
  is_protected boolean not null,
  sort_order integer not null,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  unique (project_id, key)
);

create table if not exists public.cp_client_keys (
  id text primary key,
  project_id text not null references public.cp_projects (id) on delete cascade,
  environment_id text not null references public.cp_environments (id) on delete cascade,
  kind text not null check (kind in ('public', 'server')),
  name text not null,
  public_value text,
  hint text not null,
  key_hash text not null unique,
  revoked_at timestamptz(3),
  created_at timestamptz(3) not null,
  created_by text,
  -- A server key is shown once and never kept in a form that can be read back
  check (kind = 'public' or public_value is null)
);

create index if not exists cp_client_keys_project_idx
  on public.cp_client_keys (project_id);
create index if not exists cp_client_keys_environment_idx
  on public.cp_client_keys (environment_id);

create table if not exists public.cp_connectors (
  id text primary key,
  project_id text not null references public.cp_projects (id) on delete cascade,
  environment_id text references public.cp_environments (id) on delete cascade,
  type text not null,
  name text not null,
  config jsonb not null,
  secret text,
  secret_hint text,
  expires_at timestamptz(3),
  check_ok boolean,
  checked_at timestamptz(3),
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  updated_by text
);

create index if not exists cp_connectors_project_idx
  on public.cp_connectors (project_id);
create index if not exists cp_connectors_environment_idx
  on public.cp_connectors (environment_id);

create table if not exists public.cp_documents (
  id text primary key,
  project_id text not null references public.cp_projects (id) on delete cascade,
  environment_id text not null references public.cp_environments (id) on delete cascade,
  module text not null,
  key text not null,
  draft jsonb not null,
  published_value jsonb,
  published_number integer not null check (published_number >= 0),
  published_at timestamptz(3),
  published_by text,
  created_at timestamptz(3) not null,
  updated_at timestamptz(3) not null,
  updated_by text,
  unique (environment_id, module, key)
);

create index if not exists cp_documents_project_idx
  on public.cp_documents (project_id);

create table if not exists public.cp_revisions (
  id text primary key,
  document_id text not null references public.cp_documents (id) on delete cascade,
  project_id text not null references public.cp_projects (id) on delete cascade,
  environment_id text not null references public.cp_environments (id) on delete cascade,
  module text not null,
  key text not null,
  number integer not null check (number > 0),
  value jsonb not null,
  note text,
  restored_from integer,
  actor_id text,
  actor_name text,
  created_at timestamptz(3) not null,
  unique (document_id, number)
);

create index if not exists cp_revisions_project_idx
  on public.cp_revisions (project_id);
create index if not exists cp_revisions_environment_idx
  on public.cp_revisions (environment_id);

-- No foreign keys: the log outlives the project and the person it speaks of
create table if not exists public.cp_audit_logs (
  id text primary key,
  actor_id text,
  actor_email text,
  action text not null,
  project_id text,
  environment_id text,
  module text,
  entity_type text,
  entity_id text,
  entity_label text,
  before jsonb,
  after jsonb,
  ip text,
  created_at timestamptz(3) not null
);

create index if not exists cp_audit_logs_created_at_idx
  on public.cp_audit_logs (created_at desc);
create index if not exists cp_audit_logs_project_idx
  on public.cp_audit_logs (project_id, created_at desc);
create index if not exists cp_audit_logs_action_idx
  on public.cp_audit_logs (action, entity_id);

create table if not exists public.cp_schema_migrations (
  version integer primary key,
  applied_at timestamptz(3) not null
);

create or replace function public.cp_create_project(payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.cp_projects
    select * from jsonb_populate_record(null::public.cp_projects, payload -> 'project');
  insert into public.cp_project_platforms
    select * from jsonb_populate_recordset(null::public.cp_project_platforms, payload -> 'platforms');
  insert into public.cp_environments
    select * from jsonb_populate_recordset(null::public.cp_environments, payload -> 'environments');
  insert into public.cp_client_keys
    select * from jsonb_populate_recordset(null::public.cp_client_keys, payload -> 'client_keys');
  return jsonb_build_object('status', 'created');
end;
$$;

create or replace function public.cp_publish_document(payload jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  doc public.cp_documents;
  next_number integer;
begin
  select * into doc from public.cp_documents
    where id = payload ->> 'document_id'
    for update;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if doc.updated_at <> (payload ->> 'expected_updated_at')::timestamptz then
    return jsonb_build_object(
      'status', 'conflict',
      'updated_at', doc.updated_at,
      'updated_by', doc.updated_by
    );
  end if;
  next_number := doc.published_number + 1;
  insert into public.cp_revisions (
    id, document_id, project_id, environment_id, module, key, number, value,
    note, restored_from, actor_id, actor_name, created_at
  ) values (
    payload ->> 'revision_id', doc.id, doc.project_id, doc.environment_id,
    doc.module, doc.key, next_number, payload -> 'value', payload ->> 'note',
    (payload ->> 'restored_from')::integer, payload ->> 'actor_id',
    payload ->> 'actor_name', (payload ->> 'now')::timestamptz
  );
  update public.cp_documents set
    draft = payload -> 'value',
    published_value = payload -> 'value',
    published_number = next_number,
    published_at = (payload ->> 'now')::timestamptz,
    published_by = payload ->> 'actor_name',
    updated_at = (payload ->> 'now')::timestamptz,
    updated_by = payload ->> 'actor_name'
  where id = doc.id;
  return jsonb_build_object('status', 'published', 'number', next_number);
end;
$$;

${secureTables(
  [
    'cp_operators',
    'cp_roles',
    'cp_projects',
    'cp_role_assignments',
    'cp_project_platforms',
    'cp_environments',
    'cp_client_keys',
    'cp_connectors',
    'cp_documents',
    'cp_schema_migrations',
  ],
  { appendOnly: ['cp_revisions', 'cp_audit_logs'] }
)}

${secureFunctions(['cp_create_project(jsonb)', 'cp_publish_document(jsonb)'])}

insert into public.cp_schema_migrations (version, applied_at)
  values (1, now())
  on conflict (version) do nothing;

notify pgrst, 'reload schema';
`
