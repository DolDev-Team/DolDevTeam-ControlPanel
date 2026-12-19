'use client'

import { ArrowDown, ArrowUp, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import {
  type UseFormReturn,
  get,
  useFormContext,
  useWatch,
} from 'react-hook-form'
import { Button, IconButton } from './button'
import { Field } from './field'
import { useFieldError } from './form-fields'
import { cn } from '~/lib/utils'

export interface RepeatableFieldProps {
  name: string
  label: string
  /** Keeps the label for screen readers only, where the heading above says it */
  labelHidden?: boolean
  /** What one row is called, in the row and its buttons: 'Tính năng 1'. Default 'Mục' */
  itemLabel?: string
  addLabel: string
  /** A new row: an object, or a string for a list of plain values */
  newItem: () => unknown
  /** Draws row `index`, with fields named `${name}.${index}.x` or `${name}.${index}` */
  renderItem: (index: number) => ReactNode
  min?: number
  max?: number
  help?: ReactNode
  /** 'row' sits in the settings grid like the fields around it */
  layout?: 'stacked' | 'row'
  /** False where the order means nothing, which hides the move buttons */
  sortable?: boolean
  /**
   * Names a row, for rows with many fields. They are then folded until opened; a new
   * row and one with an error open by themselves.
   */
  titleOf?: (item: unknown, index: number) => string
}

/**
 * Writes a list and keeps `isDirty` true to it. RHF compares again only when it writes
 * a field, and a list with no rows left writes none: the last row's removal would go
 * unnoticed, or an emptied list would stay dirty after an undo. Unregistering nothing,
 * with `keepDirty`, is its one public call that compares and does nothing else.
 */
export function writeListValue(
  { setValue, unregister }: Pick<UseFormReturn, 'setValue' | 'unregister'>,
  name: string,
  next: unknown[]
) {
  setValue(name, next, { shouldDirty: true })
  unregister([], { keepDirty: true, keepIsValid: true })
}

/**
 * A list the user can grow, reorder and trim. Not useFieldArray, because that refuses
 * lists of plain strings. Rows are drawn by position and the
 * whole array is set on each change, which RHF writes back into the mounted inputs.
 */
export function RepeatableField({
  name,
  label,
  labelHidden,
  itemLabel = 'Mục',
  addLabel,
  newItem,
  renderItem,
  min = 0,
  max,
  help,
  layout,
  sortable = true,
  titleOf,
}: RepeatableFieldProps) {
  const form = useFormContext()
  const { clearErrors, formState, trigger } = form
  const watched: unknown = useWatch({ name })
  const items: unknown[] = Array.isArray(watched) ? watched : []
  const error = useFieldError(name)
  const listRef = useRef<HTMLOListElement>(null)
  const [announcement, setAnnouncement] = useState('')
  /** The rows someone opened, by position like everything else here */
  const [opened, setOpened] = useState<number[]>([])
  const pendingFocus = useRef<{ index: number; selector: string } | null>(null)
  const noun = itemLabel.toLocaleLowerCase('vi')

  useEffect(() => {
    const focus = pendingFocus.current
    if (!focus) return
    pendingFocus.current = null
    const row = listRef.current?.children[focus.index]
    row?.querySelector<HTMLElement>(focus.selector)?.focus()
  })

  /** Writes the array. Errors point at positions, so they are worked out again */
  const write = (next: unknown[]) => {
    writeListValue(form, name, next)
    clearErrors(name)
    if (formState.isSubmitted) void trigger(name)
  }

  /** Adds a row and puts the cursor in it */
  const add = () => {
    pendingFocus.current = {
      index: items.length,
      selector: 'input, textarea, button[role="combobox"]',
    }
    write([...items, newItem()])
    setOpened([...opened, items.length])
    setAnnouncement(`Đã thêm ${noun} ${items.length + 1}`)
  }

  /** Removes a row and moves focus to what took its place */
  const remove = (index: number) => {
    const next = items.filter((_, position) => position !== index)
    pendingFocus.current = next.length
      ? {
          index: Math.min(index, next.length - 1),
          selector: 'button[data-remove]',
        }
      : null
    write(next)
    setOpened(
      opened.flatMap((row) =>
        row === index ? [] : [row > index ? row - 1 : row]
      )
    )
    setAnnouncement(`Đã xoá ${noun} ${index + 1}`)
  }

  /** Swaps a row with its neighbour; focus stays on the same button of that row */
  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= items.length) return
    const next = [...items]
    ;[next[index], next[target]] = [next[target], next[index]]
    pendingFocus.current = {
      index: target,
      selector: delta < 0 ? 'button[data-move-up]' : 'button[data-move-down]',
    }
    write(next)
    setOpened(
      opened.map((row) =>
        row === index ? target : row === target ? index : row
      )
    )
    setAnnouncement(`Đã chuyển ${noun} ${index + 1} tới vị trí ${target + 1}`)
  }

  const atMax = max !== undefined && items.length >= max

  return (
    <Field
      label={label}
      labelHidden={labelHidden}
      help={help}
      error={error}
      layout={layout}
    >
      <div data-field={name} className='space-y-3'>
        {items.length > 0 ? (
          <ol ref={listRef} className='space-y-3'>
            {items.map((item, index) => {
              const isOpen =
                !titleOf ||
                opened.includes(index) ||
                get(formState.errors, `${name}.${index}`) !== undefined
              return (
                <li
                  key={index}
                  className='rounded-[10px] border border-border bg-surface p-3'
                >
                  <div
                    className={cn(
                      'flex items-center justify-between gap-2',
                      isOpen && 'mb-2'
                    )}
                  >
                    {titleOf ? (
                      <button
                        type='button'
                        aria-expanded={isOpen}
                        onClick={() =>
                          setOpened(
                            isOpen
                              ? opened.filter((row) => row !== index)
                              : [...opened, index]
                          )
                        }
                        className='flex min-w-0 flex-1 items-center gap-2 rounded-[6px] py-1 text-left text-[14px] font-medium leading-5'
                      >
                        <ChevronRight
                          aria-hidden='true'
                          strokeWidth={1.75}
                          className={cn(
                            'h-4 w-4 shrink-0 text-muted-foreground transition-transform',
                            isOpen && 'rotate-90'
                          )}
                        />
                        <span className='min-w-0 [overflow-wrap:anywhere]'>
                          {titleOf(item, index)}
                        </span>
                      </button>
                    ) : (
                      <span className='text-[12px] font-medium tabular-nums leading-4 text-muted-foreground'>
                        {itemLabel} {index + 1}
                      </span>
                    )}
                    <div className='flex items-center gap-1'>
                      {sortable && (
                        <>
                          <IconButton
                            label={`Chuyển ${noun} ${index + 1} lên`}
                            size='sm'
                            variant='ghost'
                            data-move-up
                            disabled={index === 0}
                            onClick={() => move(index, -1)}
                          >
                            <ArrowUp aria-hidden='true' />
                          </IconButton>
                          <IconButton
                            label={`Chuyển ${noun} ${index + 1} xuống`}
                            size='sm'
                            variant='ghost'
                            data-move-down
                            disabled={index === items.length - 1}
                            onClick={() => move(index, 1)}
                          >
                            <ArrowDown aria-hidden='true' />
                          </IconButton>
                        </>
                      )}
                      <IconButton
                        label={`Xoá ${noun} ${index + 1}`}
                        size='sm'
                        variant='ghost'
                        data-remove
                        disabled={items.length <= min}
                        onClick={() => remove(index)}
                      >
                        <Trash2 aria-hidden='true' />
                      </IconButton>
                    </div>
                  </div>
                  <div hidden={!isOpen}>{renderItem(index)}</div>
                </li>
              )
            })}
          </ol>
        ) : null}
        <div className='flex items-center gap-3'>
          <Button type='button' size='sm' disabled={atMax} onClick={add}>
            <Plus aria-hidden='true' />
            {addLabel}
          </Button>
          {atMax ? (
            <span className='adm-help'>
              Đã đạt tối đa {max} {noun}
            </span>
          ) : null}
        </div>
        <span aria-live='polite' className='sr-only'>
          {announcement}
        </span>
      </div>
    </Field>
  )
}
