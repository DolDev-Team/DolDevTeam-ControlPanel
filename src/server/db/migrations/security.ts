import 'server-only'

/**
 * What every new table needs, repeated by each migration that adds one. Row level
 * security with no policy shuts out the publishable key. Supabase no longer grants
 * new public tables to any role by default, and older projects grant everything, so
 * service_role is revoked first: after this its rights are exactly the ones listed.
 *
 * An append-only table cannot be edited or emptied with the Secret key. Deleting a
 * project still removes its revisions, because a foreign key acts as the table's
 * owner.
 */
export function secureTables(
  tables: string[],
  { appendOnly = [] }: { appendOnly?: string[] } = {}
): string {
  return [...tables, ...appendOnly]
    .map((table) => {
      const rights = appendOnly.includes(table)
        ? 'select, insert'
        : 'select, insert, update, delete'
      return `alter table public.${table} enable row level security;
revoke all on table public.${table} from anon, authenticated, service_role;
grant ${rights} on table public.${table} to service_role;`
    })
    .join('\n')
}

/** Functions are open to everyone until this runs */
export function secureFunctions(signatures: string[]): string {
  return signatures
    .map(
      (
        signature
      ) => `revoke all on function public.${signature} from public, anon, authenticated;
grant execute on function public.${signature} to service_role;`
    )
    .join('\n')
}
