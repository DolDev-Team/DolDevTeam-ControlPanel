import { cn } from '~/lib/utils'

export interface SkeletonProps {
  className?: string
}

/** Quiet placeholder block. Static on purpose: nothing pulses on a calm page. */
export function Skeleton({ className }: SkeletonProps) {
  return <div className={cn('adm-skeleton rounded-[10px]', className)} />
}

/** Whole-page placeholder for loading.tsx; appears only after 150 ms */
export function SkeletonPage() {
  return (
    <div role='status' aria-label='Đang tải' className='adm-skeleton-page'>
      <Skeleton className='h-[38px] w-56 max-w-full' />
      <Skeleton className='mt-2 h-5 w-80 max-w-full' />
      <div className='mt-6 grid max-w-[920px] gap-6'>
        {[0, 1].map((card) => (
          <div key={card} className='adm-card adm-card--padded grid gap-5'>
            <Skeleton className='h-[22px] w-40' />
            {[0, 1, 2].map((row) => (
              <div key={row} className='grid gap-2'>
                <Skeleton className='h-[18px] w-28' />
                <Skeleton className='h-9 w-full max-w-[560px]' />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
