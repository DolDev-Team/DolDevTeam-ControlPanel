'use client'

import { Slot } from '@radix-ui/react-slot'
import { ComponentProps, forwardRef, MouseEvent } from 'react'
import { cn } from '~/lib/utils'
import { Tooltip } from './tooltip'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md'

export type ButtonProps = ComponentProps<'button'> & {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Keeps the width and focus, shows a spinner, ignores clicks */
  loading?: boolean
  /** While loading, shows the label beside the spinner rather than hiding it */
  keepLabel?: boolean
  /** Styles the single child, usually a link, as the button */
  asChild?: boolean
}

/**
 * Admin button: 36 px on fine pointers, 44 px on touch. `type` defaults to
 * 'button', so pass type='submit' explicitly inside forms.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = 'secondary',
      size = 'md',
      loading = false,
      keepLabel = false,
      asChild = false,
      className,
      type,
      onClick,
      ...props
    },
    ref
  ) {
    const Comp = asChild ? Slot : 'button'
    /** Not `disabled`: a disabled button would drop keyboard focus mid-save */
    const guardedClick = loading
      ? (event: MouseEvent<HTMLButtonElement>) => event.preventDefault()
      : onClick

    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : type ?? 'button'}
        aria-busy={loading || undefined}
        aria-disabled={loading || undefined}
        data-loading={loading ? (keepLabel ? 'label' : '') : undefined}
        onClick={guardedClick}
        className={cn(
          'adm-btn',
          `adm-btn--${variant}`,
          size === 'sm' && 'adm-btn--sm',
          className
        )}
        {...props}
      />
    )
  }
)

export type IconButtonProps = ButtonProps & {
  /** Accessible name and tooltip text */
  label: string
}

/** Square icon-only button, named by `label`, which also shows as a tooltip */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton({ label, variant = 'ghost', className, ...props }, ref) {
    return (
      <Tooltip content={label}>
        <Button
          ref={ref}
          aria-label={label}
          variant={variant}
          className={cn('adm-btn--icon', className)}
          {...props}
        />
      </Tooltip>
    )
  }
)
