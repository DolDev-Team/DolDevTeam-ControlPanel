'use client'

import {
  ComponentProps,
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react'
import { cn } from '~/lib/utils'
import { useFieldControl } from './field'

export type TextareaProps = ComponentProps<'textarea'> & {
  invalid?: boolean
  /** Grows with its content up to 480 px. Default true. */
  autoGrow?: boolean
}

/** Sets the height to fit the text; skipped while hidden in an inactive tab */
function fitToContent(el: HTMLTextAreaElement) {
  if (el.offsetWidth === 0) return
  el.style.height = 'auto'
  const border = el.offsetHeight - el.clientHeight
  const wanted = el.scrollHeight + border
  el.style.height = `${wanted}px`
  el.style.overflowY =
    wanted > parseFloat(getComputedStyle(el).maxHeight) ? 'auto' : 'hidden'
}

/** Multi-line text input that grows with its content */
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea(
    {
      invalid,
      autoGrow = true,
      id,
      className,
      rows = 3,
      onInput,
      'aria-describedby': ariaDescribedBy,
      ...props
    },
    ref
  ) {
    const field = useFieldControl({ id, invalid, describedBy: ariaDescribedBy })
    const innerRef = useRef<HTMLTextAreaElement | null>(null)

    const setRefs = useCallback(
      (el: HTMLTextAreaElement | null) => {
        innerRef.current = el
        if (typeof ref === 'function') ref(el)
        else if (ref) ref.current = el
      },
      [ref]
    )

    // Every render: react-hook-form can set the value without an input event
    useLayoutEffect(() => {
      if (autoGrow && innerRef.current) fitToContent(innerRef.current)
    })

    // Line wraps change with the width, and a hidden tab goes from 0 to real width
    useEffect(() => {
      const el = innerRef.current
      if (!autoGrow || !el || typeof ResizeObserver === 'undefined') return
      let width = el.offsetWidth
      const observer = new ResizeObserver(() => {
        if (el.offsetWidth === width) return
        width = el.offsetWidth
        fitToContent(el)
      })
      observer.observe(el)
      return () => observer.disconnect()
    }, [autoGrow])

    return (
      <textarea
        ref={setRefs}
        id={field.id}
        rows={rows}
        aria-invalid={field.invalid || undefined}
        aria-describedby={field.describedBy}
        aria-required={field.required || undefined}
        data-autogrow={autoGrow ? '' : undefined}
        onInput={(event) => {
          if (autoGrow) fitToContent(event.currentTarget)
          onInput?.(event)
        }}
        className={cn('adm-input w-full', className)}
        {...props}
      />
    )
  }
)
