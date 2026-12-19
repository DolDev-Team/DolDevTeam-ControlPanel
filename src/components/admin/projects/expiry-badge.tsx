import { Badge } from '~/components/admin/ui/badge'
import { expiryState } from '~/lib/connectors'

/** How long a key or certificate still works, coloured once it is worth acting on */
export function ExpiryBadge({ expiresAt }: { expiresAt: string | null }) {
  const { state, days } = expiryState(expiresAt)
  if (state === 'none') return null
  if (state === 'expired') return <Badge tone='danger'>Đã hết hạn</Badge>
  return (
    <Badge tone={state === 'soon' ? 'warning' : 'neutral'}>
      Còn {days} ngày
    </Badge>
  )
}
