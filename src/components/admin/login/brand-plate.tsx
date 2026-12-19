import Image from 'next/image'
import { BRAND } from '~/lib/brand'

const ARC_RADII = [76, 132, 188, 244, 300, 356]

/**
 * The soft plate with dashed arcs from the team's website. A short band above the
 * content on small screens, a full-height panel beside it on large ones.
 */
export function BrandPlate() {
  const { name, logo, tagline } = BRAND
  return (
    <div className='p-3 lg:sticky lg:top-0 lg:h-[100dvh] lg:p-4'>
      <div className='relative h-[120px] overflow-hidden rounded-2xl border bg-accent lg:h-full'>
        <svg
          aria-hidden='true'
          viewBox='0 0 800 800'
          preserveAspectRatio='xMidYMid slice'
          className='absolute inset-0 h-full w-full'
        >
          {ARC_RADII.map((r) => (
            <circle
              key={r}
              cx='400'
              cy='400'
              r={r}
              fill='none'
              stroke='#00AAFF'
              strokeOpacity='0.32'
              strokeDasharray='3 9'
              strokeLinecap='round'
            />
          ))}
        </svg>
        <div
          aria-hidden='true'
          className='absolute -bottom-24 -right-16 hidden h-72 w-72 rounded-full bg-background-alt lg:block'
        />
        <div className='absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2'>
          <Image
            src={logo}
            width={96}
            height={96}
            alt=''
            priority
            className='h-14 w-14 rounded-[22%] bg-surface shadow-[0_12px_32px_-16px_rgba(20,27,52,0.35)] lg:h-24 lg:w-24'
          />
        </div>
        <div className='absolute inset-x-8 bottom-8 hidden lg:block'>
          <p className='adm-title'>{name}</p>
          <p className='adm-help mt-1'>{tagline}</p>
        </div>
      </div>
    </div>
  )
}
