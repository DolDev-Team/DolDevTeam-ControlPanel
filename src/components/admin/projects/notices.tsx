import { AlertTriangle } from 'lucide-react'
import Link from 'next/link'

export interface Notice {
  /** Says what is wrong and what to do, in one or two sentences */
  text: string
  href: string
  action: string
}

/** Things somebody should act on. Nothing at all when everything is fine */
export function Notices({ items }: { items: Notice[] }) {
  if (items.length === 0) return null
  return (
    <section aria-label='Cần chú ý' className='adm-card mb-6'>
      <ul className='divide-y divide-border'>
        {items.map(({ text, href, action }) => (
          <li
            key={text}
            className='flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-[14px] leading-5'
          >
            <AlertTriangle
              aria-hidden
              className='h-4 w-4 shrink-0 text-[color:var(--warn)]'
              strokeWidth={1.75}
            />
            <span className='min-w-0 flex-1 basis-60'>{text}</span>
            <Link href={href} className='adm-link text-[13px]'>
              {action}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
