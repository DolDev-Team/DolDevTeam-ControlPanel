'use client'

import { Check, ChevronsUpDown, Lock } from 'lucide-react'
import { ProjectIcon } from '~/components/admin/projects/project-icon'
import { Menu } from '~/components/admin/ui/menu'
import { ADMIN_HOME, NEW_PROJECT_HREF, projectHref } from './nav'
import type { ShellEnvironment, ShellProject } from './nav'

/** Marks the current choice and keeps the others in line with it */
function chosenMark(chosen: boolean) {
  return chosen ? (
    <>
      <Check aria-hidden strokeWidth={1.75} />
      <span className='sr-only'>(đang mở)</span>
    </>
  ) : (
    <span aria-hidden className='w-4 shrink-0' />
  )
}

/** The project on screen, and the way to any other */
export function ProjectSwitcher({
  current,
  projects,
  canCreate,
}: {
  current: ShellProject
  projects: ShellProject[]
  canCreate: boolean
}) {
  return (
    <Menu
      align='start'
      trigger={
        <button
          type='button'
          className='adm-switcher'
          aria-label={`Project ${current.name}, đổi project`}
        >
          <ProjectIcon
            name={current.name}
            iconUrl={current.iconUrl}
            size={22}
          />
          <span className='truncate'>{current.name}</span>
          <ChevronsUpDown aria-hidden strokeWidth={1.75} />
        </button>
      }
      items={[
        ...projects
          .filter((project) => !project.isArchived || project === current)
          .map((project) => ({
            label: project.name,
            href: projectHref(project.slug),
            icon: chosenMark(project === current),
          })),
        'separator',
        { label: 'Tất cả project', href: ADMIN_HOME, icon: chosenMark(false) },
        ...(canCreate
          ? [
              {
                label: 'Thêm project',
                href: NEW_PROJECT_HREF,
                icon: chosenMark(false),
              },
            ]
          : []),
      ]}
    />
  )
}

/**
 * Which environment a module page is on. A protected one is drawn differently, so
 * nobody edits what real users get while believing they are on staging. Each choice is
 * a link, so unsaved work is asked about like on any other.
 */
export function EnvironmentSwitcher({
  current,
  environments,
  pathname,
}: {
  current: ShellEnvironment
  environments: ShellEnvironment[]
  pathname: string
}) {
  return (
    <Menu
      align='start'
      trigger={
        <button
          type='button'
          className='adm-switcher adm-switcher--env'
          data-protected={current.isProtected || undefined}
          aria-label={`Môi trường ${current.name}${
            current.isProtected ? ', được bảo vệ' : ''
          }, đổi môi trường`}
        >
          {current.isProtected && <Lock aria-hidden strokeWidth={1.75} />}
          <span className='truncate'>{current.name}</span>
          <ChevronsUpDown aria-hidden strokeWidth={1.75} />
        </button>
      }
      items={environments.map((environment) => ({
        label: environment.isProtected
          ? `${environment.name} (được bảo vệ)`
          : environment.name,
        href: `${pathname}?env=${encodeURIComponent(environment.key)}`,
        icon: chosenMark(environment.key === current.key),
      }))}
    />
  )
}
