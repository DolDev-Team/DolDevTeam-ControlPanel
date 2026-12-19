import { ReactNode } from 'react'
import { cn } from '~/lib/utils'

export interface BadgeProps {
  tone?: 'neutral' | 'brand' | 'success' | 'warning' | 'danger'
  children: ReactNode
  className?: string
}

/** Small status pill; the words carry the meaning, the colour only supports */
export function Badge({ tone = 'neutral', children, className }: BadgeProps) {
  return (
    <span className={cn('adm-badge', `adm-badge--${tone}`, className)}>
      {children}
    </span>
  )
}
