'use client'

/** The last resort, when the root layout itself failed: no styles can be relied on */
export default function GlobalError({ reset }: { reset: () => void }) {
  return (
    <html lang='vi'>
      <body
        style={{
          fontFamily: 'system-ui, sans-serif',
          margin: '20vh auto',
          maxWidth: '28rem',
          padding: '1.5rem',
          textAlign: 'center',
        }}
      >
        <h1>Trang quản trị gặp lỗi</h1>
        <p>Hãy thử lại. Nếu vẫn lỗi, hãy xem log của máy chủ.</p>
        <button type='button' onClick={reset}>
          Thử lại
        </button>
      </body>
    </html>
  )
}
