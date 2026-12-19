import Link from 'next/link'
import { Button } from '~/components/admin/ui/button'
import { Card } from '~/components/admin/ui/card'
import { EmptyState } from '~/components/admin/ui/empty-state'

export interface AppProblemProps {
  /** A fixed code of AppBackendError */
  code: string
  message: string
  /** Settings › Kết nối of the project */
  connectorsHref: string
  /** Where the tables or boxes are declared, when that could be what is wrong */
  declareHref?: string
}

const TITLES: Record<string, string> = {
  not_configured: 'Chưa nối với Supabase của app',
  connection: 'Không gặp được Supabase của app',
  unavailable: 'Supabase của app đang gặp sự cố',
  busy: 'Supabase của app đang bận',
}

/** Problems a declaration causes. The rest are about the connection */
const DECLARED = ['missing_backend', 'missing_column', 'rejected']

/** What a page shows when the app's Supabase project did not give what was asked */
export function AppProblem({
  code,
  message,
  connectorsHref,
  declareHref,
}: AppProblemProps) {
  const isDeclared = declareHref !== undefined && DECLARED.includes(code)
  return (
    <Card padded={false}>
      <EmptyState
        title={TITLES[code] ?? 'Chưa đọc được dữ liệu của app'}
        description={
          code === 'not_configured'
            ? `${message}. Thêm kết nối loại Supabase ở Cài đặt, với Project URL và Secret key của app.`
            : `${message}.`
        }
        action={
          <Button asChild variant='primary'>
            <Link href={isDeclared ? declareHref : connectorsHref}>
              {isDeclared ? 'Xem khai báo' : 'Mở Kết nối'}
            </Link>
          </Button>
        }
      />
    </Card>
  )
}
