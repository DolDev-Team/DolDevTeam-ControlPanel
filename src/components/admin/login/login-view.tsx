import { AlertTriangle, Info } from 'lucide-react'
import { ReactNode } from 'react'
import { RichText } from '~/components/admin/setup/rich-text'
import { SetupGuide } from '~/components/admin/setup/setup-guide'
import type { SetupGuideProps } from '~/components/admin/setup/setup-guide'
import { BRAND } from '~/lib/brand'
import { BrandPlate } from './brand-plate'
import { LoginForm } from './login-form'

export interface LoginNoticeData {
  tone: 'warning' | 'info'
  title?: string
  text: string
}

export type AdminLoginViewProps =
  | {
      screen: 'login'
      /** Already through safeAdminPath */
      nextPath: string
      notice: LoginNoticeData | null
      /** Sent here from a page that needs a session, rather than coming on purpose */
      signedOut?: boolean
    }
  | ({ screen: 'guide' } & SetupGuideProps)

/** A note above the form. It does not stop anyone from trying to sign in */
function LoginNotice({ tone, title, text }: LoginNoticeData) {
  const Icon = tone === 'warning' ? AlertTriangle : Info
  return (
    <div
      role='status'
      className={
        tone === 'warning'
          ? 'mt-6 flex gap-2 rounded-[10px] border border-[#ecd9ad] bg-[var(--warn-bg)] px-3 py-2.5 text-[13px] leading-5 text-[var(--warn)]'
          : 'mt-6 flex gap-2 rounded-[10px] border bg-accent px-3 py-2.5 text-[13px] leading-5 text-brand-deep'
      }
    >
      <Icon
        aria-hidden
        className='mt-0.5 h-4 w-4 shrink-0'
        strokeWidth={1.75}
      />
      <p className='min-w-0'>
        {title && <strong className='block font-semibold'>{title}</strong>}
        {tone === 'warning' ? text : <RichText text={text} />}
      </p>
    </div>
  )
}

/** The split frame shared by the login form and the setup guide */
function Frame({ wide, children }: { wide: boolean; children: ReactNode }) {
  return (
    <div className='min-h-[100dvh] lg:grid lg:grid-cols-[minmax(360px,5fr)_minmax(0,7fr)]'>
      <BrandPlate />
      <main
        id='adm-main'
        tabIndex={-1}
        className={
          wide
            ? 'flex justify-center px-4 pb-12 pt-6 outline-none sm:px-6 lg:px-12 lg:py-16'
            : // A fixed top, not centred: an error line must not move the heading
              'flex justify-center px-4 pb-12 pt-8 outline-none sm:px-6 lg:min-h-[100dvh] lg:items-start lg:px-12 lg:pb-12 lg:pt-[max(3rem,calc(50dvh-203px))]'
        }
      >
        <div className={wide ? 'w-full max-w-[640px]' : 'w-full max-w-[360px]'}>
          {children}
        </div>
      </main>
    </div>
  )
}

/**
 * Everything /admin/login can show, as a sync view with plain props: the page does
 * the async work, so each state can be rendered in a test.
 */
export function AdminLoginView(props: AdminLoginViewProps) {
  if (props.screen === 'guide') {
    const { screen: _screen, ...guide } = props
    return (
      <Frame wide>
        <SetupGuide {...guide} />
      </Frame>
    )
  }
  return (
    <Frame wide={false}>
      <h1 className='adm-title'>Đăng nhập</h1>
      <p className='adm-help mt-1'>
        {props.signedOut ? 'Hãy đăng nhập để tiếp tục.' : `${BRAND.tagline}.`}
      </p>
      {props.notice && <LoginNotice {...props.notice} />}
      <LoginForm nextPath={props.nextPath} />
    </Frame>
  )
}
