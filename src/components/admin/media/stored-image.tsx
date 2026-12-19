'use client'

import { ImageIcon } from 'lucide-react'
import Image from 'next/image'
import { useState } from 'react'
import { cn } from '~/lib/utils'
import { imageSource, useMedia } from './media-context'

/**
 * A stored image in a frame sized by the caller. One that ships with a website shows
 * once that website is known here; before that, and when it fails, a plain sign.
 */
export function StoredImage({
  url,
  className,
}: {
  url: string
  className?: string
}) {
  const { siteOrigin } = useMedia()
  const source = imageSource(url, siteOrigin)
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <span
      className={cn(
        'relative flex shrink-0 items-center justify-center overflow-hidden border border-border bg-background',
        className
      )}
    >
      {source && source !== failed ? (
        <Image
          src={source}
          alt=''
          fill
          unoptimized
          sizes='200px'
          className='object-contain'
          onError={() => setFailed(source)}
        />
      ) : (
        <ImageIcon
          aria-hidden
          strokeWidth={1.75}
          className='h-1/3 max-h-6 min-h-[16px] w-1/3 min-w-[16px] max-w-[24px] text-muted-foreground'
        />
      )}
    </span>
  )
}
