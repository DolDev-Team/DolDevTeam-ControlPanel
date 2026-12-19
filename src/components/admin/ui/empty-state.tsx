import Image from 'next/image'
import { ReactNode } from 'react'
import { BRAND } from '~/lib/brand'

export interface EmptyStateProps {
  title: string
  description?: ReactNode
  action?: ReactNode
  /** The heading's level. 1 where this is all the page has, as on a 404 */
  headingLevel?: 1 | 2
}

const ARC_RADII = [40, 66, 92, 118]

/** Empty view built from the dashed-arc plate and the logo */
export function EmptyState({
  title,
  description,
  action,
  headingLevel = 2,
}: EmptyStateProps) {
  return (
    <div className='adm-empty'>
      <div aria-hidden='true' className='adm-empty-plate'>
        <svg viewBox='0 0 200 112'>
          {ARC_RADII.map((r) => (
            <circle
              key={r}
              cx='100'
              cy='56'
              r={r}
              fill='none'
              stroke='#00AAFF'
              strokeOpacity='0.4'
              strokeDasharray='3 7'
              strokeLinecap='round'
            />
          ))}
        </svg>
        <Image
          src={BRAND.logo}
          width={88}
          height={88}
          alt=''
          loading='eager'
          className='adm-empty-logo'
        />
      </div>
      {headingLevel === 1 ? (
        <h1 className='adm-title'>{title}</h1>
      ) : (
        <h2 className='adm-section-title'>{title}</h2>
      )}
      {description && <p className='adm-empty-desc'>{description}</p>}
      {action && <div className='adm-empty-action'>{action}</div>}
    </div>
  )
}
