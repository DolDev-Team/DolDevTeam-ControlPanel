'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { moduleHref, settingsHref } from '~/components/admin/shell/nav'
import { adminFetch, Button, errorMessage, toast } from '~/components/admin/ui'
import { DEFAULT_ENVIRONMENTS } from '~/lib/project-schema'
import { looksLikeVariable } from '~/lib/variables'
import type { Environment } from '~/server/repositories/projects'

/**
 * Explains environments that are really variables, such as `expo-token`. It names them by
 * key only: the display name may be the secret itself. Nothing is moved or deleted here.
 */
export function MisplacedVariablesNotice({
  slug,
  environments,
  canManage,
}: {
  slug: string
  environments: Environment[]
  canManage: boolean
}) {
  const router = useRouter()
  const [adding, setAdding] = useState(false)
  const misplaced = environments.filter(({ key }) => looksLikeVariable(key))
  if (misplaced.length === 0) return null
  const missing = DEFAULT_ENVIRONMENTS.filter(
    ({ key }) => !environments.some((row) => row.key === key)
  )
  const names = missing.map(({ name }) => name).join(' và ')

  const addMissing = async () => {
    setAdding(true)
    try {
      for (const environment of missing) {
        await adminFetch<Environment>(
          `/projects/${encodeURIComponent(slug)}/environments`,
          { method: 'POST', body: environment }
        )
      }
      toast({ title: `Đã thêm ${names}`, tone: 'success' })
    } catch (error) {
      toast({
        title: 'Chưa thêm đủ môi trường',
        description: errorMessage(error),
        tone: 'danger',
      })
    } finally {
      setAdding(false)
      // Also after a failure: the first of the two may be there already
      router.refresh()
    }
  }

  return (
    <section
      aria-label='Môi trường đặt nhầm chỗ'
      className='adm-card mb-6 grid gap-3 p-5 text-[14px] leading-5'
    >
      <p>
        {misplaced.map(({ key }, index) => (
          <span key={key}>
            {index > 0 && ', '}
            <code className='text-[13px]'>{key}</code>
          </span>
        ))}{' '}
        giống tên biến hơn là môi trường. Môi trường là nơi app chạy, như
        Staging và Production; token và mật khẩu thuộc về Biến môi trường, nơi
        giá trị được mã hoá.
      </p>
      <p className='adm-help'>
        Hãy chuyển giá trị sang đó rồi tự xoá các môi trường này. Nếu từng gõ
        mật khẩu hay token vào tên môi trường thì nên đổi cái mới, vì ai xem
        được project cũng đọc được tên.
      </p>
      <div className='flex flex-wrap items-center gap-x-4 gap-y-2'>
        {canManage && missing.length > 0 && (
          <Button size='sm' loading={adding} onClick={() => void addMissing()}>
            Thêm {names}
          </Button>
        )}
        <Link
          href={moduleHref(slug, 'variables')}
          className='adm-link text-[13px]'
        >
          Mở Biến môi trường
        </Link>
        <Link
          href={settingsHref(slug, 'modules')}
          className='adm-link text-[13px]'
        >
          Chưa mở được? Bật ở thẻ Module
        </Link>
      </div>
    </section>
  )
}
