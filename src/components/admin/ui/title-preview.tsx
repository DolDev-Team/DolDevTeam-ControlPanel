import { parseTitle } from '~/lib/markup'

/** A title as the website shows it, parsed to React nodes and never to HTML */
export function TitlePreview({ value }: { value: string }) {
  const lines = parseTitle(value)
  if (lines.length === 0) return null
  return (
    <div
      role='group'
      aria-label='Xem trước tiêu đề'
      className='font-serif text-[22px] font-medium leading-[1.25] tracking-[-0.01em]'
    >
      {lines.map((line, lineIndex) => (
        <span key={lineIndex} className='block'>
          {line.map((segment, index) =>
            segment.emphasis ? (
              <em key={index} className='text-brand-deep'>
                {segment.text}
              </em>
            ) : (
              <span key={index}>{segment.text}</span>
            )
          )}
        </span>
      ))}
    </div>
  )
}

/** The markup a title accepts, written the way it is typed */
export function TitleMarkupHint() {
  return (
    <>
      <code className='font-mono text-[12px]'>*chữ*</code> để nhấn mạnh,{' '}
      <code className='font-mono text-[12px]'>~</code> để giữ hai từ không xuống
      dòng, Enter để xuống dòng.
    </>
  )
}
