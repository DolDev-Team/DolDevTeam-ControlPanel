'use client'

import { Check, Copy } from 'lucide-react'
import { ReactNode, useEffect, useRef, useState } from 'react'
import { Button } from '~/components/admin/ui/button'
import { shortcutLabel } from '~/components/admin/ui/shortcut'

const COPIED_MS = 2000

export interface CopyBlockProps {
  /** Names the block for its heading and for screen readers */
  label: string
  text: string
  copyLabel?: string
  /** Shown right under the block */
  children?: ReactNode
}

/**
 * A block of text to paste somewhere else. Where the browser refuses the clipboard
 * (plain http on a LAN address), the text is selected and the person is told the keys.
 */
export function CopyBlock({
  label,
  text,
  copyLabel = 'Sao chép',
  children,
}: CopyBlockProps) {
  const [result, setResult] = useState<'idle' | 'copied' | 'manual'>('idle')
  const blockRef = useRef<HTMLPreElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  const selectAll = () => {
    const block = blockRef.current
    if (block) window.getSelection()?.selectAllChildren(block)
  }

  const copy = async () => {
    clearTimeout(timer.current)
    try {
      await navigator.clipboard.writeText(text)
      setResult('copied')
      timer.current = setTimeout(() => setResult('idle'), COPIED_MS)
    } catch {
      selectAll()
      setResult('manual')
    }
  }

  const Icon = result === 'copied' ? Check : Copy

  return (
    <div className='grid gap-2'>
      <div className='flex flex-wrap items-center justify-between gap-x-3 gap-y-1'>
        <span className='adm-label'>{label}</span>
        <Button size='sm' onClick={() => void copy()}>
          <Icon aria-hidden className='h-4 w-4' strokeWidth={1.75} />
          {result === 'copied' ? 'Đã sao chép' : copyLabel}
        </Button>
      </div>
      <pre
        ref={blockRef}
        tabIndex={0}
        aria-label={label}
        className='adm-sql-block'
      >
        {text}
      </pre>
      {children}
      <p role='status' className={result === 'manual' ? 'adm-help' : 'sr-only'}>
        {result === 'copied' && 'Đã sao chép'}
        {result === 'manual' &&
          `Trình duyệt không cho sao chép tự động. Nội dung đã được chọn, hãy nhấn ${shortcutLabel(
            'C'
          )}.`}
      </p>
    </div>
  )
}
