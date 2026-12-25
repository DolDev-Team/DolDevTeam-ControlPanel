import { notFound } from 'next/navigation'
import { FilesAdmin } from '~/components/admin/files/files-admin'
import { Pager } from '~/components/admin/ui/pager'
import { countPages, readPage } from '~/lib/paging'
import { coveredLayers } from '~/lib/permissions'
import { toProjectFile } from '~/server/files'
import { FILES_PER_PAGE, listFiles } from '~/server/repositories/files'
import { modulePageHref } from '../documents-page'
import type { ModulePageProps } from '../pages'

/** The files of a project. They belong to all of its environments */
export async function FilesModulePage(page: ModulePageProps) {
  const { admin, db, project, platforms, module, segments, query } = page
  if (segments.length > 0) notFound()
  const number = readPage(query.page)
  const { files, total } = await listFiles(db, project.id, number)
  return (
    <>
      <FilesAdmin
        title={module.name}
        description={`${module.description} Tệp dùng chung cho mọi môi trường, và ai có địa chỉ đều tải được.`}
        path={`/projects/${encodeURIComponent(project.slug)}/files`}
        files={files.map(toProjectFile)}
        isPastEnd={files.length === 0 && total > 0}
        platforms={platforms.map(({ platform }) => platform)}
        layers={coveredLayers(admin.access, `${module.id}.data`, project.id)}
        actorEmail={admin.email}
      />
      <Pager
        page={number}
        pages={countPages(total, FILES_PER_PAGE)}
        href={(next) =>
          modulePageHref(page, '', next > 1 ? { page: String(next) } : {})
        }
      />
    </>
  )
}
