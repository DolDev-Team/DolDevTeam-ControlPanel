import { Search } from 'lucide-react'
import Form from 'next/form'
import Link from 'next/link'
import { Button } from './button'
import { Input } from './input'

export interface SearchFormProps {
  /** The page's path, with no query */
  action: string
  /** The rest of the address, kept when searching */
  keep: Record<string, string>
  value: string
  /** Says what is searched */
  label: string
  placeholder?: string
}

export const SEARCH_MAX = 100

/** A search box whose words go to the address as `q`, back on the first page */
export function SearchForm({
  action,
  keep,
  value,
  label,
  placeholder,
}: SearchFormProps) {
  const cleared = new URLSearchParams(keep)
  return (
    <Form
      action={action}
      role='search'
      className='flex min-w-0 flex-1 flex-wrap items-center gap-2'
    >
      {Object.entries(keep).map(([name, kept]) => (
        <input key={name} type='hidden' name={name} value={kept} />
      ))}
      <div className='min-w-0 flex-1 basis-56'>
        <Input
          // The box belongs to the address: another search shows another text
          key={value}
          type='search'
          name='q'
          defaultValue={value}
          maxLength={SEARCH_MAX}
          aria-label={label}
          placeholder={placeholder}
          autoComplete='off'
        />
      </div>
      <Button type='submit'>
        <Search aria-hidden strokeWidth={1.75} />
        Tìm
      </Button>
      {value !== '' && (
        <Button asChild variant='ghost'>
          <Link href={cleared.size > 0 ? `${action}?${cleared}` : action}>
            Bỏ tìm
          </Link>
        </Button>
      )}
    </Form>
  )
}
