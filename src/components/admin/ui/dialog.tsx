'use client'

import * as RadixDialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { ReactNode, useRef } from 'react'
import { Button } from './button'
import { suppressFocusTooltip } from './tooltip'

export interface DialogProps {
  open: boolean
  onOpenChange: (o: boolean) => void
  title: string
  description?: ReactNode
  children?: ReactNode
  /** Action buttons, cancel first; they stack with the main action on top on phones */
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
  /** Choose what takes focus on opening; call preventDefault to skip the first control */
  onOpenAutoFocus?: (event: Event) => void
}

const STAND_IN_MS = 100
let focusStandIn: HTMLElement | null = null

/**
 * Says where focus should return to for a dialog about to open from a layer that is
 * closing with it. That layer's own control is what has focus now, and it will be gone
 * by the time the dialog closes: the palette's input, when an unsaved form objects.
 */
export function handFocusTo(element: HTMLElement | null): void {
  focusStandIn = element
  window.setTimeout(() => {
    focusStandIn = null
  }, STAND_IN_MS)
}

/**
 * Sends focus back to where it was when the dialog closes. Radix only returns
 * it to its own Trigger, which these controlled dialogs do not use. An item in
 * a closing menu is about to vanish, so its menu button stands in for it.
 */
export function useFocusReturn() {
  const previous = useRef<HTMLElement | null>(null)
  return {
    onOpenAutoFocus() {
      const active = document.activeElement
      const menuId = active
        ?.closest('[role="menu"]')
        ?.getAttribute('aria-labelledby')
      const target = menuId ? document.getElementById(menuId) : active
      previous.current =
        focusStandIn ?? (target instanceof HTMLElement ? target : null)
      focusStandIn = null
    },
    onCloseAutoFocus(event: Event) {
      event.preventDefault()
      suppressFocusTooltip()
      // What opened the dialog may be gone, as a palette's input is. Never the body:
      // the keyboard would start over from the top of the page
      const target = previous.current?.isConnected
        ? previous.current
        : document.getElementById('adm-main')
      target?.focus({ preventScroll: !previous.current?.isConnected })
    },
  }
}

/**
 * Radix stacks layers only within one installed copy, and Select brings its own.
 * Escape reaches this dialog first even when a Select is open on top of it, and only
 * the top one should close. ConfirmDialog shares this copy, so it needs no such help.
 */
function selectIsOpen(): boolean {
  return document.querySelector('[data-radix-select-viewport]') !== null
}

/**
 * Modal dialog: no blur, 180 ms. The close button comes last in the DOM, so
 * focus lands on the first control of the content rather than on the X. It has
 * no tooltip: a focused tooltip would swallow the first Escape.
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = 'md',
  onOpenAutoFocus,
}: DialogProps) {
  const focusReturn = useFocusReturn()
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className='admin-portal adm-overlay'>
          <RadixDialog.Content
            className={`adm-dialog adm-dialog--${size}`}
            onOpenAutoFocus={(event) => {
              focusReturn.onOpenAutoFocus()
              onOpenAutoFocus?.(event)
            }}
            onCloseAutoFocus={focusReturn.onCloseAutoFocus}
            onEscapeKeyDown={(event) => {
              if (selectIsOpen()) event.preventDefault()
            }}
            {...(description ? {} : { 'aria-describedby': undefined })}
          >
            <div className='adm-dialog-head'>
              <RadixDialog.Title className='adm-section-title'>
                {title}
              </RadixDialog.Title>
              {description && (
                <RadixDialog.Description className='adm-dialog-desc'>
                  {description}
                </RadixDialog.Description>
              )}
            </div>
            {children && <div className='adm-dialog-body'>{children}</div>}
            {footer && <div className='adm-dialog-foot'>{footer}</div>}
            <RadixDialog.Close asChild>
              <Button
                aria-label='Đóng'
                variant='ghost'
                size='sm'
                className='adm-btn--icon adm-dialog-close'
              >
                <X aria-hidden='true' />
              </Button>
            </RadixDialog.Close>
          </RadixDialog.Content>
        </RadixDialog.Overlay>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}
