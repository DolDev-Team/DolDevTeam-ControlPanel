import { Badge } from '~/components/admin/ui/badge'
import type { ProjectAlerts } from '~/server/overview'

/** What needs somebody in a project, worst first. Nothing when all is well */
export function AlertBadges({ alerts }: { alerts: ProjectAlerts }) {
  const { isInMaintenance, drafts, brokenConnectors, expiringConnectors } =
    alerts
  if (
    !isInMaintenance &&
    !alerts.isSetupIncomplete &&
    drafts + brokenConnectors + expiringConnectors === 0
  ) {
    return null
  }
  return (
    <span className='flex flex-wrap gap-1.5'>
      {isInMaintenance && <Badge tone='danger'>Đang bảo trì</Badge>}
      {brokenConnectors > 0 && <Badge tone='danger'>Kết nối lỗi</Badge>}
      {expiringConnectors > 0 && (
        <Badge tone='warning'>Kết nối sắp hết hạn</Badge>
      )}
      {drafts > 0 && <Badge tone='warning'>Có {drafts} bản nháp</Badge>}
      {alerts.isSetupIncomplete && <Badge>Chưa thiết lập xong</Badge>}
    </span>
  )
}
