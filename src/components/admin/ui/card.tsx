import { ReactNode } from 'react'
import { cn } from '~/lib/utils'

export interface CardProps {
  children: ReactNode
  className?: string
  /** Default true. Pass false for tables and lists that run edge to edge. */
  padded?: boolean
}

/** White surface with a soft edge and radius 16 */
export function Card({ children, className, padded = true }: CardProps) {
  return (
    <div className={cn('adm-card', padded && 'adm-card--padded', className)}>
      {children}
    </div>
  )
}
