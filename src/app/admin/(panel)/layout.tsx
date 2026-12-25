import type { ReactNode } from 'react'
import { AdminShell } from '~/components/admin/shell/admin-shell'
import { DraftScope } from '~/components/admin/ui/draft-scope'
import { getCurrentAdmin } from '~/server/auth/guard'
import { migrationSql } from '~/server/db/migrations'
import { loadShell } from '~/server/panel-data'
import { getPanelStatus, loadMigrateAccess } from '~/server/status'

/**
 * The frame, never the guard: each page starts with requireAdmin or requireProject.
 * With nobody signed in the children render bare, so the page's guard answers 307 with
 * ?next=. A redirect here would win over it and lose the way back.
 */
export default async function PanelLayout({
  children,
}: {
  children: ReactNode
}) {
  const admin = await getCurrentAdmin()
  if (!admin) return children

  const [shell, status] = await Promise.all([
    loadShell(admin),
    getPanelStatus({ signedIn: true }),
  ])
  const schemaBehind = status.state === 'schema_behind'
  const migrateAccess =
    schemaBehind && admin.isOwner ? await loadMigrateAccess(status) : null
  return (
    <>
      <DraftScope userId={admin.id} />
      <AdminShell
        admin={admin}
        access={shell.access}
        projects={shell.projects}
        schemaBehind={schemaBehind}
        migrateAccess={migrateAccess}
        pendingSql={
          schemaBehind && admin.isOwner
            ? migrationSql(status.schemaVersion ?? 0)
            : undefined
        }
      >
        {children}
      </AdminShell>
    </>
  )
}
