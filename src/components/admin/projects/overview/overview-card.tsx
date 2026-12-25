import Link from 'next/link'
import { projectHref } from '~/components/admin/shell/nav'
import { PLATFORM_LABELS } from '~/lib/platforms'
import type { ProjectOverview } from '~/server/overview'
import { ProjectIcon } from '../project-icon'
import { AlertBadges } from './alert-badges'

/** One project on the first page, with what needs attention. The card is the link */
export function OverviewCard({ overview }: { overview: ProjectOverview }) {
  const { project, platforms, alerts } = overview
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
              .map(({ platform }) => PLATFORM_LABELS[platform])
              .join(', ') || project.slug}
          </span>
        </span>
      </span>
      {project.description && (
        <span className='line-clamp-2 text-[13px] leading-5 text-muted-foreground'>
          {project.description}
        </span>
      )}
      <AlertBadges alerts={alerts} />
    </Link>
  )
}
