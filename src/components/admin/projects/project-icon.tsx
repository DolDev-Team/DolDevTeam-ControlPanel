import Image from 'next/image'
import { cn } from '~/lib/utils'

/**
 * A project's own icon, or its first letter. The address can be on any host, so the
 * browser loads it as it is: the image optimizer only serves hosts listed in the code.
 */
export function ProjectIcon({
  name,
  iconUrl,
  size = 18,
  className,
}: {
  name: string
  iconUrl: string | null
  size?: number
  className?: string
}) {
  const style = { width: size, height: size, fontSize: size * 0.5 }
  return iconUrl ? (
    <Image
      src={iconUrl}
      width={size}
      height={size}
      alt=''
      unoptimized
      style={style}
      className={cn('adm-project-icon object-cover', className)}
    />
  ) : (
    <span
      aria-hidden
      style={style}
      className={cn('adm-project-icon', className)}
    >
      {(name.trim()[0] ?? '?').toLocaleUpperCase('vi')}
    </span>
  )
}
