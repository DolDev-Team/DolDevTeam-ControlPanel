'use client'

import { useState } from 'react'
import type { ChangeEvent } from 'react'
import { useFormContext } from 'react-hook-form'
import { VARIABLE_FILE_MAX_BYTES } from '~/lib/variables'

/** The bytes of a small file as base64 text */
function toBase64(bytes: Uint8Array): string {
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
}

/**
 * Puts a chosen file into the form's value as base64. The file is read in the browser and
 * goes nowhere until the form is saved.
 */
export function useFileValue() {
  const { setValue, getValues, clearErrors } = useFormContext()
  const [fileName, setFileName] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setProblem(null)
    try {
      if (file.size === 0 || file.size > VARIABLE_FILE_MAX_BYTES) {
        setProblem(
          file.size === 0
            ? 'Tệp này trống'
            : 'Tệp lớn hơn 14 KB, không lưu được ở đây'
        )
        return
      }
      const text = toBase64(new Uint8Array(await file.arrayBuffer()))
      setValue('value', text, { shouldDirty: true })
      if (!getValues('note')) {
        setValue('note', `Tệp ${file.name}, dạng base64`, { shouldDirty: true })
      }
      clearErrors('value')
      setFileName(file.name)
    } catch {
      setProblem('Không đọc được tệp này')
    } finally {
      // So the same file can be chosen again after it changed on disk
      input.value = ''
    }
  }

  return { fileName, problem, choose }
}
