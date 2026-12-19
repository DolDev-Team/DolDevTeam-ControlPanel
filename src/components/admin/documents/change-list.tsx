import { ArrowRight } from 'lucide-react'
import { PLATFORMS, layerLabel } from '~/lib/platforms'
import type { Layer } from '~/lib/platforms'
import type { DocumentChange } from '~/modules/types'

const LAYERS: Layer[] = ['base', ...PLATFORMS]

function ChangeRows({ changes }: { changes: DocumentChange[] }) {
  return (
    <ul className='grid gap-2'>
      {changes.map(({ label, before, after }, index) => (
        <li
          // Two rows may well read the same; their place is what tells them apart
          key={index}
          className='rounded-[10px] border border-border px-3 py-2 text-[13px] leading-5'
        >
          <div className='font-medium'>{label}</div>
          <div className='mt-0.5 flex flex-wrap items-center gap-x-2 whitespace-pre-line [overflow-wrap:anywhere]'>
            <span className='sr-only'>Từ</span>
            <span className='min-w-0 text-muted-foreground'>{before}</span>
            <ArrowRight
              aria-hidden
              className='h-3.5 w-3.5 shrink-0 text-muted-foreground'
              strokeWidth={1.75}
            />
            <span className='sr-only'>thành</span>
            <span className='min-w-0'>{after}</span>
          </div>
        </li>
      ))}
    </ul>
  )
}

/** What changes, from and to. Settings come under the platforms that feel each */
export function ChangeList({
  changes,
  byPlatform = true,
}: {
  changes: DocumentChange[]
  byPlatform?: boolean
}) {
  if (!byPlatform) return <ChangeRows changes={changes} />
  return (
    <div className='grid gap-4'>
      {LAYERS.map((layer) => {
        const rows = changes.filter((change) => change.layer === layer)
        if (rows.length === 0) return null
        return (
          <section key={layer} className='grid gap-2'>
            <h3 className='text-[13px] font-medium leading-5 text-muted-foreground'>
              {layerLabel(layer)}
            </h3>
            <ChangeRows changes={rows} />
          </section>
        )
      })}
    </div>
  )
}
