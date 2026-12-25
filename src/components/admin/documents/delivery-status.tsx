'use client'

import { AlertTriangle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { adminFetch, Button, errorMessage, toast } from '~/components/admin/ui'
import type {
  DeliveryReport,
  DeliveryState,
  DeliveryView,
} from '~/lib/delivery'

/** States worth interrupting for. A file nobody could check is not one of them */
const PROBLEMS: Partial<Record<DeliveryState, string>> = {
  behind:
    'Tệp nội dung đang cũ hơn bản đã xuất bản. App và website đọc tệp này vẫn thấy bản trước. Website đọc thẳng cơ sở dữ liệu thì đã hiện bản mới.',
  missing:
    'Chưa có tệp nội dung. App và website đọc tệp này đang dùng nội dung có sẵn của mình. Website đọc thẳng cơ sở dữ liệu thì đã hiện bản mới.',
  no_key:
    'Môi trường này không còn khoá công khai nào, nên app và website không đọc được tệp nội dung. Hãy tạo một khoá trong Cài đặt project.',
}

/** What the button next to it does */
const RESEND_HINT = 'Bấm Gửi lại để ghi lại tệp.'

/** Says where a release got stuck, whoever published it */
export function reportDelivery(report: DeliveryReport | null): void {
  if (!report) return
  const { problem, sites } = report
  if (problem) {
    toast({
      title: 'Đã xuất bản, nhưng chưa ghi được tệp nội dung',
      description: problem,
      tone: 'danger',
    })
  }
  for (const { name, ok, message } of sites) {
    if (ok) continue
    toast({
      title: `Đã xuất bản, nhưng chưa báo được cho ${name}`,
      description: message,
      tone: 'danger',
    })
  }
}

/**
 * A line that is only there when the file apps and websites read is not what is
 * published, also after a release from the website's own admin, which does not write it.
 * The server compares the two each time, so it is right whatever happened earlier.
 */
export function DeliveryStatus({
  path,
  publishedNumber,
  canResend,
}: {
  /** The environment's API path */
  path: string
  /** Checked again whenever this changes */
  publishedNumber: number
  canResend: boolean
}) {
  const [state, setState] = useState<DeliveryState | null>(null)
  const [sending, setSending] = useState(false)

  /** Goes up after a resend, to look again */
  const [round, setRound] = useState(0)

  useEffect(() => {
    if (publishedNumber === 0) return undefined
    let wanted = true
    adminFetch<DeliveryView>(`${path}/delivery`).then(
      (view) => wanted && setState(view.state),
      // Not being able to ask says nothing about what visitors see
      () => wanted && setState(null)
    )
    return () => {
      wanted = false
    }
  }, [path, publishedNumber, round])

  const problem = state && publishedNumber > 0 ? PROBLEMS[state] : undefined
  if (!problem) return null
  const mayResend = canResend && state !== 'no_key'

  const resend = async () => {
    setSending(true)
    try {
      const report = await adminFetch<DeliveryReport>(`${path}/delivery`, {
        method: 'POST',
      })
      if (report.stored && report.sites.every(({ ok }) => ok)) {
        toast({ title: 'Đã gửi lại', tone: 'success' })
      } else {
        reportDelivery(report)
      }
      setRound((count) => count + 1)
    } catch (error) {
      toast({
        title: 'Chưa gửi lại được',
        description: errorMessage(error),
        tone: 'danger',
      })
    } finally {
      setSending(false)
    }
  }

  return (
    <div
      role='status'
      className='adm-card mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-[14px] leading-5'
    >
      <AlertTriangle
        aria-hidden
        strokeWidth={1.75}
        className='h-4 w-4 shrink-0 text-[color:var(--warn)]'
      />
      <span className='min-w-0 flex-1 basis-60'>
        {mayResend ? `${problem} ${RESEND_HINT}` : problem}
      </span>
      {mayResend && (
        <Button size='sm' loading={sending} onClick={() => void resend()}>
          Gửi lại
        </Button>
      )}
    </div>
  )
}
