'use client'

import { AlertCircle } from 'lucide-react'
import { createContext, ReactNode, useContext, useId } from 'react'
import { cn } from '~/lib/utils'

interface FieldControlContext {
  id: string
  describedBy?: string
  invalid: boolean
  required: boolean
}

const FieldContext = createContext<FieldControlContext | null>(null)

/**
 * Merges a control's own props with the surrounding Field, so Input, Textarea,
 * Select and Switch get their id and aria wiring without any extra props.
 */
export function useFieldControl(own: {
  id?: string
  invalid?: boolean
  describedBy?: string
}) {
  const field = useContext(FieldContext)
  const describedBy =
    [own.describedBy, field?.describedBy].filter(Boolean).join(' ') || undefined
  return {
    id: own.id ?? field?.id,
    invalid: own.invalid ?? field?.invalid ?? false,
    required: field?.required ?? false,
    describedBy,
  }
}

export interface FieldProps {
  label: ReactNode
  /** Keeps the label for screen readers only, where the heading above says it */
  labelHidden?: boolean
  htmlFor?: string
  help?: ReactNode
  error?: string
  required?: boolean
  layout?: 'stacked' | 'row'
  children: ReactNode
}

/** Label, help and error around one control, with the aria wiring between them */
export function Field({
  label,
  labelHidden = false,
  htmlFor,
  help,
  error,
  required = false,
  layout = 'stacked',
  children,
}: FieldProps) {
  const autoId = useId()
  const id = htmlFor ?? `${autoId}-control`
  const helpId = help ? `${autoId}-help` : undefined
  const errorId = error ? `${autoId}-error` : undefined
  const describedBy = [errorId, helpId].filter(Boolean).join(' ') || undefined

  const labelNode = (
    <label htmlFor={id} className={labelHidden ? 'sr-only' : 'adm-label'}>
      {label}
      {required && (
        <>
          <span aria-hidden='true' className='adm-field-required'>
            *
          </span>
          <span className='sr-only'> (bắt buộc)</span>
        </>
      )}
    </label>
  )
  const helpNode = help ? (
    <p id={helpId} className='adm-help'>
      {help}
    </p>
  ) : null
  const errorNode = error ? (
    <p id={errorId} className='adm-error'>
      <AlertCircle aria-hidden='true' />
      <span>{error}</span>
    </p>
  ) : null

  return (
    <FieldContext.Provider
      value={{ id, describedBy, invalid: Boolean(error), required }}
    >
      {layout === 'row' ? (
        <div className='adm-field adm-field--row'>
          <div className='adm-field-text'>
            {labelNode}
            {helpNode}
          </div>
          <div className='adm-field-body'>
            {children}
            {errorNode}
          </div>
        </div>
      ) : (
        <div className='adm-field'>
          {labelNode}
          <div className='adm-field-body'>
            {children}
            {helpNode}
            {errorNode}
          </div>
        </div>
      )}
    </FieldContext.Provider>
  )
}

export interface FormSectionProps {
  title: string
  description?: ReactNode
  /** A button or a badge at the end of the heading */
  aside?: ReactNode
  children: ReactNode
  className?: string
  /** An anchor to link to */
  id?: string
}

/** One titled group of fields. It is already a card, so do not wrap it in Card */
export function FormSection({
  title,
  description,
  aside,
  children,
  className,
  id,
}: FormSectionProps) {
  const titleId = useId()
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      className={cn('adm-section', className)}
    >
      <header className='adm-section-head'>
        <div className='min-w-0 flex-1 basis-60'>
          <h2 id={titleId} className='adm-section-title'>
            {title}
          </h2>
          {description && <p className='adm-help'>{description}</p>}
        </div>
        {aside && <div className='adm-section-aside'>{aside}</div>}
      </header>
      <div className='adm-section-body'>{children}</div>
    </section>
  )
}
