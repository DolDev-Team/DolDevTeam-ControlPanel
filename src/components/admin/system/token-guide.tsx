import { ExternalLink } from 'lucide-react'

const TOKENS_URL = 'https://supabase.com/dashboard/account/tokens'

/** What the panel asks of Supabase, and nothing more */
const PERMISSIONS = [
  { name: 'Projects (account-wide)', level: 'Read only' },
  { name: 'Database', level: 'Read and write' },
  { name: 'API keys', level: 'Read and write' },
  { name: 'API key secrets', level: 'Read only' },
]

/** How to make an access token that can do what the panel needs and no more */
export function TokenGuide() {
  return (
    <div className='grid gap-3 text-[14px] leading-[22px]'>
      <ol className='list-decimal space-y-1 pl-5'>
        <li>
          Mở{' '}
          <a
            href={TOKENS_URL}
            target='_blank'
            rel='noopener noreferrer'
            className='adm-link'
          >
            trang Access Tokens của Supabase
            <ExternalLink
              aria-hidden
              className='ml-1 inline h-3.5 w-3.5'
              strokeWidth={1.75}
            />
            <span className='sr-only'> (mở tab mới)</span>
          </a>{' '}
          bằng tài khoản quản lý project của trang quản trị.
        </li>
        <li>Tạo token có giới hạn quyền, chỉ chọn bốn quyền dưới đây.</li>
        <li>Sao chép token rồi dán vào đây. Supabase chỉ hiện nó một lần.</li>
      </ol>
      <dl className='grid gap-x-4 gap-y-1 text-[13px] leading-5 sm:grid-cols-[200px_minmax(0,1fr)]'>
        {PERMISSIONS.map(({ name, level }) => (
          <div key={name} className='contents'>
            <dt className='font-medium'>{name}</dt>
            <dd className='text-muted-foreground'>{level}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
