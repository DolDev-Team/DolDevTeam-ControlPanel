'use client'

import { useEffect, useId, useRef, useState } from 'react'

/**
 * The two ways back in: there is no email service, so nothing can be sent.
 * A plain disclosure placed right after its button in the tab order. Escape or a
 * click outside closes it, and so does tabbing past its end.
 */
export function ForgotPassword() {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div
      ref={rootRef}
      onBlur={(event) => {
        const next = event.relatedTarget
        if (next && !rootRef.current?.contains(next)) setOpen(false)
      }}
    >
      <button
        ref={buttonRef}
        type='button'
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className='adm-link text-[13px] leading-[18px] [@media(pointer:coarse)]:min-h-[44px]'
      >
        Quên mật khẩu?
      </button>
      <div
        id={panelId}
        hidden={!open}
        tabIndex={-1}
        className='absolute inset-x-0 top-full z-20 mt-2 rounded-xl border bg-surface p-4 shadow-[var(--popover-shadow)]'
      >
        <p className='adm-section-title'>Quên mật khẩu?</p>
        <p className='adm-help mt-1'>
          Hệ thống không gửi email đặt lại mật khẩu. Bạn có hai cách:
        </p>
        <ul className='mt-3 grid gap-3 text-[13px] leading-5'>
          <li>
            <span className='font-medium'>Nhờ chủ sở hữu.</span> Trong mục Người
            vận hành, chủ sở hữu chọn Đặt lại mật khẩu và gửi bạn mật khẩu dùng
            một lần.
          </li>
          <li>
            <span className='font-medium'>Dùng dòng lệnh.</span> Người có quyền
            trên máy có cấu hình chạy:
            <code className='mt-1.5 block break-words rounded-lg bg-background-alt px-2.5 py-2 font-mono text-[12px] leading-[18px]'>
              bun run db reset-password &lt;email&gt;
            </code>
          </li>
        </ul>
        <p className='adm-help mt-3'>
          Cả hai cách đều yêu cầu đổi mật khẩu ngay ở lần đăng nhập tiếp theo.
        </p>
        <p className='adm-help mt-3'>
          Đăng nhập lần đầu dùng <code>ADMIN_EMAIL</code> và{' '}
          <code>ADMIN_PASSWORD</code>. Mật khẩu đó cần ít nhất 12 ký tự và không
          dùng chữ mẫu, nếu không sẽ bị báo sai.
        </p>
      </div>
    </div>
  )
}
