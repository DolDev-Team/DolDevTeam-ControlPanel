'use client'

import { ExternalLink } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { CopyBlock } from '~/components/admin/setup/copy-block'
import { Button, Checkbox, FormSection } from '~/components/admin/ui'
import { APPLE_LINKS } from '~/lib/apple'
import type { AppleSetup } from '~/lib/apple'

interface Step {
  id: string
  title: string
  body: ReactNode
  links?: { href: string; label: string }[]
  copies?: { label: string; text: string | null }[]
}

interface Part {
  id: string
  title: string
  description: string
  steps: Step[]
}

const IDENTIFIERS = {
  href: APPLE_LINKS.identifiers,
  label: 'Apple Identifiers',
}

/** A value to type somewhere else, or words for the one this project does not know */
function Value({ text, missing }: { text: string | null; missing: string }) {
  return text ? <code>{text}</code> : <em>{missing}</em>
}

const NO_BUNDLE = 'bundle ID của app (chưa điền ở Cài đặt > Nền tảng)'
const NO_SERVICES = 'Services ID bạn đặt'
const NO_SUPABASE = 'chưa có kết nối Supabase'

function partsOf(setup: AppleSetup): Part[] {
  const { bundleId, servicesId, domain, returnUrl, providersUrl } = setup
  const provider = { href: providersUrl, label: 'Supabase: Apple provider' }
  const bundle = <Value text={bundleId} missing={NO_BUNDLE} />
  const services = <Value text={servicesId} missing={NO_SERVICES} />
  return [
    {
      id: 'setup',
      title: 'A. Tạo lần đầu',
      description: 'Chỉ làm một lần, khi bật đăng nhập Apple cho app.',
      steps: [
        {
          id: 'A1',
          title: 'Lấy Team ID',
          body: (
            <p>
              Trên Apple Developer, mở Account, phần Membership details, chép{' '}
              <strong>Team ID</strong> gồm 10 ký tự.
            </p>
          ),
          links: [
            { href: APPLE_LINKS.membership, label: 'Apple Developer Account' },
          ],
        },
        {
          id: 'A2',
          title: 'Bật Sign in with Apple cho App ID',
          body: (
            <p>
              Ở Identifiers, mở App ID {bundle}, đánh dấu{' '}
              <strong>Sign in with Apple</strong> rồi Save.
            </p>
          ),
          links: [IDENTIFIERS],
          copies: [{ label: 'Bundle ID', text: bundleId }],
        },
        {
          id: 'A3',
          title: 'Tạo Services ID',
          body: (
            <>
              <p>
                Ở Identifiers, bấm nút +, chọn Services IDs, điền Identifier{' '}
                {services} rồi Register.
              </p>
              <p>
                Mở lại Services ID này, đánh dấu{' '}
                <strong>Sign in with Apple</strong>, bấm Configure và điền:
              </p>
              <ul className='list-disc space-y-1 pl-5'>
                <li>Primary App ID: {bundle}</li>
                <li>
                  Domains and Subdomains:{' '}
                  <Value text={domain} missing={NO_SUPABASE} />
                </li>
                <li>
                  Return URLs: <Value text={returnUrl} missing={NO_SUPABASE} />
                </li>
              </ul>
            </>
          ),
          links: [IDENTIFIERS],
          copies: [
            { label: 'Services ID', text: servicesId },
            { label: 'Domains and Subdomains', text: domain },
            { label: 'Return URL', text: returnUrl },
          ],
        },
        {
          id: 'A4',
          title: 'Tạo key và tải tệp .p8',
          body: (
            <>
              <p>
                Ở Keys, bấm nút +, đánh dấu <strong>Sign in with Apple</strong>,
                bấm Configure chọn App ID {bundle}, rồi Register.
              </p>
              <p>
                Ghi lại <strong>Key ID</strong> và tải tệp{' '}
                <code>AuthKey_XXXXXXXXXX.p8</code>. Apple chỉ cho tải{' '}
                <strong>một lần</strong>.
              </p>
              <p>
                Cất tệp .p8 trong trình quản lý mật khẩu hoặc kho bí mật của
                nhóm. Không đưa vào repo, chat hay email.
              </p>
            </>
          ),
          links: [{ href: APPLE_LINKS.keys, label: 'Apple Keys' }],
        },
        {
          id: 'A5',
          title: 'Bật Apple trên Supabase',
          body: (
            <>
              <p>Ở Authentication, Providers, mở Apple và bật Enable.</p>
              <ul className='list-disc space-y-1 pl-5'>
                <li>
                  Client IDs: {services}. ID này phải đứng{' '}
                  <strong>đầu danh sách</strong> nếu sau này thêm ID khác.
                </li>
                <li>Secret Key (for OAuth): chuỗi tạo ở phần B.</li>
              </ul>
            </>
          ),
          links: [provider],
          copies: [{ label: 'Client ID', text: servicesId }],
        },
      ],
    },
    {
      id: 'renew',
      title: 'B. Tạo hoặc tạo lại client secret',
      description:
        'Làm ngay sau phần A, rồi mỗi lần secret gần hết hạn. Apple cho tối đa 6 tháng.',
      steps: [
        {
          id: 'B1',
          title: 'Mở công cụ tạo secret của Supabase',
          body: (
            <p>
              Mở trang hướng dẫn bằng <strong>Chrome hoặc Firefox</strong>, vì
              công cụ không chạy trên Safari, rồi kéo xuống phần tạo Apple
              client secret.
            </p>
          ),
          links: [
            {
              href: APPLE_LINKS.supabaseGuide,
              label: 'Supabase: Login with Apple',
            },
          ],
        },
        {
          id: 'B2',
          title: 'Tạo secret',
          body: (
            <p>
              Nhập Team ID, Key ID, Services ID, chọn tệp .p8 đã cất rồi tạo.
              Công cụ chạy trong trình duyệt của bạn, tệp .p8 không đi qua trang
              quản trị này.
            </p>
          ),
          copies: [{ label: 'Services ID', text: servicesId }],
        },
        {
          id: 'B3',
          title: 'Dán vào Supabase',
          body: (
            <p>
              Dán chuỗi vào ô Secret Key (for OAuth) như bước A5 rồi Save. Không
              lưu chuỗi này ở nơi nào khác.
            </p>
          ),
          links: [provider],
        },
        {
          id: 'B4',
          title: 'Thử đăng nhập',
          body: <p>Đăng nhập bằng Apple trong app và kiểm tra vào được.</p>,
        },
        {
          id: 'B5',
          title: 'Ghi lại hạn mới',
          body: (
            <p>
              Bấm <strong>Đã tạo lại secret</strong> ở đầu trang này, để được
              nhắc trước lần hết hạn sau.
            </p>
          ),
        },
      ],
    },
  ]
}

function StepItem({
  step,
  done,
  onToggle,
}: {
  step: Step
  done: boolean
  onToggle: (done: boolean) => void
}) {
  return (
    <li className='grid gap-3 border-t border-border pt-4 first:border-t-0 first:pt-0'>
      <Checkbox
        checked={done}
        onCheckedChange={onToggle}
        label={
          <span className={done ? 'text-muted-foreground line-through' : ''}>
            {step.id}. {step.title}
          </span>
        }
      />
      <div className='grid gap-3 pl-[26px] text-[13px] leading-5 [overflow-wrap:anywhere] [&_code]:font-mono [&_code]:text-[12px]'>
        <div className='grid gap-2'>{step.body}</div>
        {step.links && (
          <ul className='flex flex-wrap gap-2'>
            {step.links.map(({ href, label }) => (
              <li key={href}>
                <Button asChild size='sm'>
                  <a href={href} target='_blank' rel='noreferrer'>
                    {label}
                    <ExternalLink aria-hidden strokeWidth={1.75} />
                    <span className='sr-only'> trong tab mới</span>
                  </a>
                </Button>
              </li>
            ))}
          </ul>
        )}
        {step.copies?.map(
          ({ label, text }) =>
            text && <CopyBlock key={label} label={label} text={text} />
        )}
      </div>
    </li>
  )
}

/**
 * Setting up and renewing Sign in with Apple, step by step. The ticks are for this
 * visit only: nothing about them is stored.
 */
export function AppleGuide({ setup }: { setup: AppleSetup }) {
  const [done, setDone] = useState<string[]>([])
  return (
    <>
      {partsOf(setup).map(({ id, title, description, steps }) => (
        <FormSection
          key={id}
          id={id}
          title={title}
          description={description}
          aside={
            <span
              aria-live='polite'
              className='text-[13px] tabular-nums text-muted-foreground'
            >
              Đã xong {steps.filter((step) => done.includes(step.id)).length}/
              {steps.length}
            </span>
          }
        >
          <ol className='grid gap-4'>
            {steps.map((step) => (
              <StepItem
                key={step.id}
                step={step}
                done={done.includes(step.id)}
                onToggle={(next) =>
                  setDone((before) =>
                    next
                      ? [...before, step.id]
                      : before.filter((other) => other !== step.id)
                  )
                }
              />
            ))}
          </ol>
        </FormSection>
      ))}
      <FormSection title='Cần nhớ'>
        <ul className='list-disc space-y-2 pl-5 text-[13px] leading-5'>
          <li>
            Secret hết hạn thì đăng nhập Apple hỏng trên mọi nền tảng. Tạo lại
            bằng cùng tệp .p8. Mất tệp thì thu hồi key cũ trên Apple rồi tạo key
            mới theo bước A4.
          </li>
          <li>
            Người dùng có thể chọn ẩn email, khi đó email có đuôi
            @privaterelay.appleid.com. Muốn gửi thư tới địa chỉ này thì đăng ký
            địa chỉ gửi ở Apple Developer, mục Services, Sign in with Apple for
            Email Communication. Đăng nhập không cần bước này.
          </li>
          <li>
            Đăng nhập Apple qua web không lấy được họ tên, nên tài khoản mới có
            thể không có tên hiển thị.
          </li>
        </ul>
      </FormSection>
    </>
  )
}
