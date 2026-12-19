'use client'

import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  Button,
  ConfirmDialog,
  Dialog,
  shortcutLabel,
  useDirtyGuard,
} from '~/components/admin/ui'
import { credentialsText } from './people'

const COPIED_MS = 2000

export interface OneTimePasswordDialogProps {
  open: boolean
  onClose: () => void
  title: string
  name: string
  email: string
  password: string
}

type CopyResult = 'idle' | 'password' | 'all' | 'manual'

/**
 * The only time a temporary password exists in the open. It is kept in memory for
 * as long as this dialog is up, and closing before copying asks first, because
 * there is no way to read it again; the fix then is another reset.
 */
export function OneTimePasswordDialog({
  open,
  onClose,
  title,
  name,
  email,
  password,
}: OneTimePasswordDialogProps) {
  const [result, setResult] = useState<CopyResult>('idle')
  const [everCopied, setEverCopied] = useState(false)
  const [askClose, setAskClose] = useState(false)
  const passwordRef = useRef<HTMLElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  // Back, reload and closing the tab would lose it the same way
  useDirtyGuard(open && !everCopied)

  const markCopied = (kind: CopyResult) => {
    clearTimeout(timer.current)
    setEverCopied(true)
    setResult(kind)
    timer.current = setTimeout(() => setResult('idle'), COPIED_MS)
  }

  const copy = async (kind: 'password' | 'all') => {
    const text =
      kind === 'password'
        ? password
        : credentialsText(window.location.origin, email, password)
    try {
      await navigator.clipboard.writeText(text)
      markCopied(kind)
    } catch {
      // Plain http on a LAN address: select it, and say which keys finish the job
      clearTimeout(timer.current)
      if (passwordRef.current) {
        window.getSelection()?.selectAllChildren(passwordRef.current)
      }
      setResult('manual')
    }
  }

  const requestClose = () => {
    if (everCopied) onClose()
    else setAskClose(true)
  }

  const CopyIcon = result === 'password' ? Check : Copy
  const AllIcon = result === 'all' ? Check : Copy

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) requestClose()
        }}
        title={title}
        description='Mật khẩu tạm thời này chỉ hiện một lần. Hãy gửi cho họ qua một kênh riêng tư. Họ sẽ phải đặt mật khẩu mới ngay khi đăng nhập.'
        footer={
          <Button variant='primary' onClick={requestClose}>
            Xong
          </Button>
        }
      >
        <div className='grid grid-cols-[minmax(0,1fr)] gap-4'>
          <dl className='grid gap-4 rounded-[10px] border border-border bg-background p-4'>
            <div className='grid gap-1'>
              <dt className='adm-label'>Email đăng nhập</dt>
              <dd className='break-all text-[14px] leading-5 text-foreground'>
                {email}
              </dd>
            </div>
            <div className='grid gap-1.5'>
              <dt className='adm-label'>Mật khẩu tạm thời</dt>
              <dd className='flex items-center gap-2'>
                <code
                  ref={passwordRef}
                  data-one-time-password
                  onCopy={() => markCopied('manual')}
                  className='min-w-0 flex-1 select-all break-all rounded-[8px] border border-border bg-surface px-3 py-2 font-mono text-[15px] leading-6 tracking-[0.02em] text-foreground'
                >
                  {password}
                </code>
                <Button
                  aria-label={
                    result === 'password'
                      ? 'Đã sao chép mật khẩu'
                      : 'Sao chép mật khẩu'
                  }
                  className='adm-btn--icon shrink-0'
                  onClick={() => void copy('password')}
                >
                  <CopyIcon
                    aria-hidden
                    className='h-4 w-4'
                    strokeWidth={1.75}
                  />
                </Button>
              </dd>
            </div>
          </dl>
          <Button className='w-full' onClick={() => void copy('all')}>
            <AllIcon aria-hidden className='h-4 w-4' strokeWidth={1.75} />
            {result === 'all'
              ? 'Đã sao chép'
              : 'Sao chép cả thông tin đăng nhập'}
          </Button>
          <div role='status' className='contents'>
            {result === 'manual' && !everCopied && (
              <p className='adm-help'>
                Trình duyệt chặn sao chép tự động. Mật khẩu đã được chọn, hãy
                nhấn {shortcutLabel('C')}.
              </p>
            )}
          </div>
        </div>
      </Dialog>
      <ConfirmDialog
        open={askClose}
        onOpenChange={setAskClose}
        title='Đóng mà chưa sao chép?'
        description={`Mật khẩu này sẽ không hiện lại nữa. Nếu chưa kịp lưu, bạn phải đặt lại mật khẩu cho ${name}.`}
        confirmLabel='Vẫn đóng'
        cancelLabel='Quay lại'
        tone='danger'
        onConfirm={onClose}
      />
    </>
  )
}
