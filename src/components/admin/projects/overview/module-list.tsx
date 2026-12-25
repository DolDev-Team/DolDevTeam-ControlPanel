import Link from 'next/link'
import { moduleHref } from '~/components/admin/shell/nav'
import type { ModuleManifest } from '~/modules/types'
import type { DocumentSummary } from '~/server/repositories/documents'
import type { Environment } from '~/server/repositories/projects'
import { DocumentStatus } from '../document-status'
import { documentHref } from './links'

/** Every module on a line or two: a project may well have eleven of them */
export function ModuleList({
  slug,
  modules,
  environments,
  documents,
}: {
  slug: string
  modules: ModuleManifest[]
  environments: Environment[]
  documents: DocumentSummary[]
}) {
  return (
    <ul className='divide-y divide-border'>
      {modules.map((module) => (
        <li
          key={module.id}
          className='grid gap-x-6 gap-y-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[180px_minmax(0,1fr)]'
        >
          <Link
            href={moduleHref(slug, module.id)}
            className='adm-link w-fit text-[14px] font-medium leading-5'
          >
            {module.name}
          </Link>
          {module.documents.length === 0 ? (
            <span className='adm-help'>{module.description}</span>
          ) : (
            <ul className='grid gap-2'>
              {module.documents.map(({ key, label }) => (
                <li
                  key={key}
                  className='flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] leading-5'
                >
                  {module.documents.length > 1 && (
                    <span className='w-full sm:w-36'>{label}</span>
                  )}
                  {environments.map((environment) => (
                    <Link
                      key={environment.id}
                      href={documentHref(slug, module.id, key, environment.key)}
                      className='adm-link inline-flex flex-wrap items-center gap-1.5'
                    >
                      {environment.name}
                      <DocumentStatus
                        summary={documents.find(
                          (row) =>
                            row.environmentId === environment.id &&
                            row.module === module.id &&
                            row.key === key
                        )}
                      />
                    </Link>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  )
}
