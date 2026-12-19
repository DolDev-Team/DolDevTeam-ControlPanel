import Link from 'next/link'

/** Any address outside /admin */
export default function NotFound() {
  return (
    <main className='mx-auto grid min-h-screen max-w-md content-center gap-4 p-6 text-center'>
      <h1 className='font-serif text-3xl'>Không có trang này</h1>
      <p className='text-muted-foreground'>
        Địa chỉ có thể đã gõ sai, hoặc trang đã bị xoá.
      </p>
      <p>
        <Link href='/admin' className='font-medium text-brand-deep underline'>
          Về trang quản trị
        </Link>
      </p>
    </main>
  )
}
