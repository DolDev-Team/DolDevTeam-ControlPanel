'use client'

import { useEffect, useRef } from 'react'
import { useFormContext, useWatch } from 'react-hook-form'
import { TextField } from '~/components/admin/ui'
import type { TextFieldProps } from '~/components/admin/ui'
import { suggestSlug } from '~/lib/project-schema'

/** A code that follows a name until someone writes one of their own */
export function SlugField({
  from,
  ...field
}: Omit<TextFieldProps, 'type' | 'emptyAs'> & {
  /** The field holding the name */
  from: string
}) {
  const { name } = field
  const { getValues, setValue, getFieldState, formState } = useFormContext()
  const { isSubmitted } = formState
  const source = useWatch({ name: from }) as string
  const followed = useRef(source)

  useEffect(() => {
    const previous = suggestSlug(followed.current)
    followed.current = source
    const next = suggestSlug(source)
    if (next === previous || getValues(name) !== previous) return
    setValue(name, next, {
      shouldDirty: true,
      shouldValidate: isSubmitted || Boolean(getFieldState(name).error),
    })
  }, [source, name, getValues, setValue, getFieldState, isSubmitted])

  return <TextField {...field} />
}
