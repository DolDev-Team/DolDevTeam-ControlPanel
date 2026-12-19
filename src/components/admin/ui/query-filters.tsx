'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Select } from './select'
import type { SelectOption } from './select'

/** Select refuses an empty value */
const ANY = '*'

export interface QueryFilter {
  /** The query parameter it sets */
  name: string
  label: string
  /** The choice that filters nothing. Left out where one must be picked */
  anyLabel?: string
  value: string | null
  options: SelectOption[]
}

/** Narrows a list. Each choice is in the address, so a view can be shared */
export function QueryFilters({ filters }: { filters: QueryFilter[] }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()

  const choose = (name: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value === ANY) next.delete(name)
    else next.set(name, value)
    next.delete('page')
    router.push(next.size > 0 ? `${pathname}?${next}` : pathname)
  }

  return (
    <div className='mb-6 grid gap-3 sm:grid-cols-3'>
      {filters.map(({ name, label, anyLabel, value, options }) => (
        <Select
          key={name}
          aria-label={label}
          value={value ?? ANY}
          onValueChange={(next) => choose(name, next)}
          options={[
            ...(anyLabel ? [{ value: ANY, label: anyLabel }] : []),
            ...options,
          ]}
        />
      ))}
    </div>
  )
}
