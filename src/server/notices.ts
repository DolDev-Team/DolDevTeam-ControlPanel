import 'server-only'
import type { Notice } from '~/components/admin/projects/notices'
import {
  SYSTEM_HREF,
  moduleHref,
  settingsHref,
} from '~/components/admin/shell/nav'
import { APPLE_SIGN_IN, expiryState } from '~/lib/connectors'
import { appUsers } from '~/modules/app-users/manifest'
import type { Connector } from './repositories/connectors'
import type { Project } from './repositories/projects'
import type { PanelStatus } from './status'

/** Keys and certificates that have run out or soon will, soonest first */
export function expiryNotices(
  connectors: Connector[],
  projects: Pick<Project, 'id' | 'slug' | 'name' | 'isArchived' | 'modules'>[],
  now: number = Date.now()
): Notice[] {
  return connectors
    .flatMap((connector) => {
      const { state, days } = expiryState(connector.expiresAt, now)
      const project = projects.find(({ id }) => id === connector.projectId)
      if (!project || project.isArchived || days === null || state === 'ok') {
        return []
      }
      const when = state === 'expired' ? 'đã hết hạn' : `còn ${days} ngày`
      // This one has a page that says how to renew it
      const hasGuide =
        connector.type === APPLE_SIGN_IN &&
        project.modules.includes(appUsers.id)
      return [
        {
          days,
          text: `${connector.name} (${project.name}) ${when}.`,
          ...(hasGuide
            ? {
                href: `${moduleHref(project.slug, appUsers.id)}/apple`,
                action: 'Xem cách tạo lại',
              }
            : {
                href: settingsHref(project.slug, 'connectors'),
                action: 'Xem kết nối',
              }),
        },
      ]
    })
    .sort((a, b) => a.days - b.days)
    .map(({ text, href, action }) => ({ text, href, action }))
}

/** What an owner should fix about the panel itself. The SQL has its own banner */
export function panelNotices(status: PanelStatus): Notice[] {
  const notices: Notice[] = []
  if (!status.canStoreSecrets) {
    notices.push({
      text: 'Chưa có APP_ENCRYPTION_KEY hợp lệ, nên chưa lưu được bí mật của kết nối nào.',
      href: SYSTEM_HREF,
      action: 'Xem Hệ thống',
    })
  }
  if (status.adminPasswordStillSet) {
    notices.push({
      text: 'ADMIN_PASSWORD vẫn còn trong biến môi trường. Đã có chủ sở hữu rồi thì nên xoá biến này.',
      href: SYSTEM_HREF,
      action: 'Xem Hệ thống',
    })
  }
  return notices
}
