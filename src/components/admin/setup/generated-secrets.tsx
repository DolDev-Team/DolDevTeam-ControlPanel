'use client'

import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Button } from '~/components/admin/ui/button'
import { CopyBlock } from './copy-block'
import { generateEnvLines } from './secrets'
import type { GeneratedName } from './secrets'

/** Fills an array from the browser's secure random source */
function fillRandom(bytes: Uint8Array): void {
  crypto.getRandomValues(bytes)
}

/**
 * Strong values for .env, made on request so server and browser agree on the first
 * paint. They stay in this tab: nothing is sent, stored or logged.
 */
export function GeneratedSecrets({ names }: { names: GeneratedName[] }) {
  const [lines, setLines] = useState<string | null>(null)
  const generate = () => setLines(generateEnvLines(names, fillRandom))

  if (!lines) {
    return (
      <Button className='justify-self-start' onClick={generate}>
        Tạo giá trị ngẫu nhiên
      </Button>
    )
  }
  return (
    <CopyBlock label='Dán vào .env' text={lines} copyLabel='Sao chép'>
      <div className='flex'>
        <Button variant='ghost' size='sm' onClick={generate}>
          <RefreshCw aria-hidden className='h-4 w-4' strokeWidth={1.75} />
          Tạo lại
        </Button>
      </div>
    </CopyBlock>
  )
}
