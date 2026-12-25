import { Lock } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { settingsHref } from '~/components/admin/shell/nav'
import { Badge } from '~/components/admin/ui/badge'
import { RelativeTime } from '~/components/admin/ui/relative-time'
import { PLATFORM_LABELS } from '~/lib/platforms'
import type { Platform } from '~/lib/platforms'
import type { EnvironmentOverview, MaintenanceWindow } from '~/server/overview'
import type { Project } from '~/server/repositories/projects'
import { documentHref } from './links'

/** The name of an environment, with a lock on one that asks for a password */
export function EnvironmentName({
  name,
  isProtected,
}: {
  name: string
  isProtected: boolean
}) {
  return (
    <span className='inline-flex items-center gap-1.5 text-[14px] font-medium leading-5'>
      {isProtected && (
        <Lock
          aria-label='Được bảo vệ'
          className='h-3.5 w-3.5 text-[color:var(--warn)]'
          strokeWidth={1.75}
        />
      )}
      {name}
    </span>
  )
}

/** Which platforms are meant, only where it is not all of them */
function reachText(isEverywhere: boolean, platforms: Platform[]): string {
  return isEverywhere
    ? ''
    : platforms.map((platform) => PLATFORM_LABELS[platform]).join(', ')
}

/** One maintenance window: on now, or on its way */
function MaintenanceLine({ window }: { window: MaintenanceWindow }) {
  const isRunning = window.state === 'running'
  const moment = isRunning ? window.endsAt : window.startsAt
  const reach = reachText(window.isEverywhere, window.platforms)
  return (
    <span className='flex flex-wrap items-center gap-x-2 gap-y-1'>
      <Badge tone={isRunning ? 'danger' : 'warning'}>
        {isRunning ? 'Đang bảo trì' : 'Sắp bảo trì'}
      </Badge>
      {reach && <span>{reach}</span>}
      {moment ? (
        <span className='text-muted-foreground'>
          {isRunning ? 'Kết thúc' : 'Bắt đầu'} <RelativeTime value={moment} />
        </span>
      ) : (
        <span className='text-muted-foreground'>Tới khi có người tắt</span>
      )}
    </span>
  )
}

/** One line of the row: what it is about, then what is true of it */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className='grid gap-x-4 gap-y-0.5 sm:grid-cols-[120px_minmax(0,1fr)]'>
      <dt className='text-muted-foreground'>{label}</dt>
      <dd className='grid min-w-0 gap-1 [overflow-wrap:anywhere]'>
        {children}
      </dd>
    </div>
  )
}

/** What one environment does to its apps right now. Says only what there is to say */
export function EnvironmentStatus({
  project,
  overview,
}: {
  project: Pick<Project, 'slug' | 'modules'>
  overview: EnvironmentOverview
}) {
  const { environment, versions, flags, announcements, drafts, lastPublish } =
    overview
  const windows = overview.maintenance.filter(({ state }) => state !== 'over')
  // What a switched off module has published still reaches apps, but its page is gone
  const hrefOf = (module: string, key: string) =>
    project.modules.includes(module)
      ? documentHref(project.slug, module, key, environment.key)
      : settingsHref(project.slug, 'modules')
  const messages = [
    announcements?.live ? `${announcements.live} đang hiện` : '',
    announcements?.scheduled ? `${announcements.scheduled} đã hẹn giờ` : '',
  ].filter(Boolean)
  return (
    <li className='grid gap-x-6 gap-y-2 py-4 first:pt-0 last:pb-0 sm:grid-cols-[140px_minmax(0,1fr)]'>
      <EnvironmentName
        name={environment.name}
        isProtected={environment.isProtected}
      />
      <dl className='grid gap-2 text-[13px] leading-5'>
        {windows.length > 0 && (
          <Fact label='Bảo trì'>
            {windows.map((window) => (
              <MaintenanceLine
                key={`${window.state}-${window.platforms.join()}`}
                window={window}
              />
            ))}
            <Link
              href={hrefOf('app-control', 'maintenance')}
              className='adm-link w-fit'
            >
              Xem cài đặt bảo trì
            </Link>
          </Fact>
        )}
        {versions.length > 0 && (
          <Fact label='Phiên bản app'>
            {versions.map((rule) => (
              <Link
                key={rule.platforms.join() || 'all'}
                href={hrefOf('app-control', 'update')}
                className='adm-link w-fit'
              >
                {[
                  reachText(rule.isEverywhere, rule.platforms),
                  rule.minVersion && `bắt buộc từ ${rule.minVersion}`,
                  rule.latestVersion && `mới nhất ${rule.latestVersion}`,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </Link>
            ))}
          </Fact>
        )}
        {flags && flags.total > 0 && (
          <Fact label='Cờ tính năng'>
            <Link
              href={hrefOf('feature-flags', 'flags')}
              className='adm-link w-fit'
            >
              {flags.on} trên {flags.total} đang bật
            </Link>
          </Fact>
        )}
        {messages.length > 0 && (
          <Fact label='Thông báo'>
            <Link
              href={hrefOf('announcements', 'messages')}
              className='adm-link w-fit'
            >
              {messages.join(', ')}
            </Link>
          </Fact>
        )}
        {drafts.length > 0 && (
          <Fact label='Bản nháp'>
            <span className='flex flex-wrap gap-x-3 gap-y-1'>
              {drafts.map(({ module, key, label, href }) => (
                <Link key={`${module}/${key}`} href={href} className='adm-link'>
                  {label}
                </Link>
              ))}
            </span>
          </Fact>
        )}
        <Fact label='Xuất bản'>
          {lastPublish ? (
            <span>
              <Link href={lastPublish.href} className='adm-link'>
                {lastPublish.label}
              </Link>{' '}
              <span className='text-muted-foreground'>
                <RelativeTime value={lastPublish.at} />
                {lastPublish.by && `, ${lastPublish.by}`}
              </span>
            </span>
          ) : (
            <span className='text-muted-foreground'>Chưa có gì</span>
          )}
        </Fact>
      </dl>
    </li>
  )
}
