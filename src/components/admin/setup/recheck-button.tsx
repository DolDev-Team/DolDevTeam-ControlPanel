'use client'

import { useState } from 'react'
import { Button } from '~/components/admin/ui/button'

/** Re-checking is a page reload: there is deliberately no anonymous API */
export function RecheckButton() {
  const [reloading, setReloading] = useState(false)
  return (
    <Button
      variant='primary'
      loading={reloading}
      onClick={() => {
        setReloading(true)
        window.location.reload()
      }}
    >
      Kiểm tra lại
    </Button>
  )
}
