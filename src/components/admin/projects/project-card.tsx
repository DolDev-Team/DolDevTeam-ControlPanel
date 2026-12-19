import Link from 'next/link'
import { projectHref } from '~/components/admin/shell/nav'
import { Badge } from '~/components/admin/ui/badge'
import { PLATFORM_LABELS } from '~/lib/platforms'
import type { Platform } from '~/lib/platforms'
import type { Project } from '~/server/repositories/projects'
import { ProjectIcon } from './project-icon'

/** One project on the first page. The whole card is the link */
export function ProjectCard({
  project,
  platforms,
  drafts,
}: {
  project: Project
  platforms: Platform[]
  /** How many documents have a draft that apps do not have yet */
  drafts: number
}) {
  return (
    <Link
      href={projectHref(project.slug)}
      className='adm-card adm-project-card'
    >
      <span className='flex min-w-0 items-center gap-3'>
        <ProjectIcon name={project.name} iconUrl={project.iconUrl} size={40} />
        <span className='min-w-0'>
          <span className='block truncate text-[16px] font-semibold leading-6'>
            {project.name}
          </span>
          <span className='block truncate text-[13px] leading-5 text-muted-foreground'>
            {platforms
              .map((platform) => PLATFORM_LABELS[platform])
              .join(', ') || project.slug}
          </span>
        </span>
      </span>
      {project.description && (
        <span className='line-clamp-2 text-[13px] leading-5 text-muted-foreground'>
          {project.description}
        </span>
      )}
      {drafts > 0 && (
        <span>
          <Badge tone='warning'>{drafts} bản nháp chưa xuất bản</Badge>
        </span>
      )}
    </Link>
  )
}
