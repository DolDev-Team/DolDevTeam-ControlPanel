'use client'

import * as RadixTooltip from '@radix-ui/react-tooltip'
import { ReactElement, ReactNode, useState } from 'react'

export interface TooltipProps {
  content: ReactNode
  children: ReactElement
  side?: 'top' | 'right' | 'bottom' | 'left'
}

let focusIsBeingReturned = false

/**
 * Call just before a closing menu or dialog hands focus back to its button, so
 * the button does not pop its tooltip with no one having asked for it.
 */
export function suppressFocusTooltip() {
  focusIsBeingReturned = true
  setTimeout(() => {
    focusIsBeingReturned = false
  }, 0)
}

/** Short hint on hover and keyboard focus; children must accept a ref */
export function Tooltip({ content, children, side = 'top' }: TooltipProps) {
  const [open, setOpen] = useState(false)
  return (
    <RadixTooltip.Provider delayDuration={300} skipDelayDuration={200}>
      <RadixTooltip.Root
        open={open}
        onOpenChange={(next) => {
          if (!next || !focusIsBeingReturned) setOpen(next)
        }}
      >
        <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
        <RadixTooltip.Portal>
          <RadixTooltip.Content
            side={side}
            sideOffset={6}
            collisionPadding={8}
            className='admin-portal adm-tooltip'
          >
            {content}
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      </RadixTooltip.Root>
    </RadixTooltip.Provider>
  )
}
