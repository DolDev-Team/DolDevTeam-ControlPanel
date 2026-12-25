import 'server-only'
import { createHash, createHmac } from 'node:crypto'
import { resolveBaseFetch } from './db/supabase'
import { parseSupabaseUrl } from './env'

/**
 * Talking to a website that reads its content from here. It needs one route,
 * `/api/revalidate`, which answers to a secret both sides know:
 *
 *   GET   says whether the secret is right, and which address it reads
 *   POST  makes the website read its content again at once
 *
 * A website without it works as well: it just finds new content by itself, later.
 */

const TIMEOUT_MS = 10_000
const PREVIEW_MINUTES = 60

export interface SiteAnswer {
  ok: boolean
  message: string
}

const fail = (message: string): SiteAnswer => ({ ok: false, message })

/** The website's origin; https unless it runs on this machine. null when unusable */
export function siteOrigin(url: string): string | null {
  try {
    // The same rule as for a Supabase address, which is the one a secret may go to
    return parseSupabaseUrl(url)
  } catch {
    return null
  }
}

/** Names an address without showing it, so both sides can compare */
export function addressId(url: string): string {
  return createHash('sha256').update(url.trim()).digest('hex').slice(0, 16)
}

async function ask(
  url: string,
  secret: string | null,
  method: 'GET' | 'POST'
): Promise<{ status: number; body: unknown } | SiteAnswer> {
  const origin = siteOrigin(url)
  if (!origin) return fail('Địa chỉ website phải bắt đầu bằng https://.')
  if (!secret) {
    return fail('Kết nối này chưa có khoá, hoặc khoá đã lưu không đọc được.')
  }
  try {
    const response = await resolveBaseFetch()(`${origin}/api/revalidate`, {
      method,
      headers: { Authorization: `Bearer ${secret}` },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      // Any other server's page; the status says enough
    }
    return { status: response.status, body }
  } catch {
    return fail(
      'Không kết nối được website. Nếu địa chỉ có chuyển hướng, hãy dùng địa chỉ cuối cùng.'
    )
  }
}

function refusal(status: number): SiteAnswer {
  if (status === 401 || status === 403) {
    return fail(
      'Website từ chối khoá. CONTENT_SECRET của website phải giống khoá của kết nối này.'
    )
  }
  if (status === 404) {
    return fail(
      'Website này chưa có /api/revalidate. Hãy triển khai bản mới của nó.'
    )
  }
  if (status === 503) {
    return fail('Website chưa có biến CONTENT_SECRET.')
  }
  return fail(`Website trả lời lỗi ${status}.`)
}

/** Tells a website to read its content again */
export async function refreshSite(
  url: string,
  secret: string | null
): Promise<SiteAnswer> {
  const answer = await ask(url, secret, 'POST')
  if ('ok' in answer) return answer
  return answer.status === 200
    ? { ok: true, message: 'Website đang lấy nội dung mới.' }
    : refusal(answer.status)
}

/**
 * Whether a website answers to this secret and reads one of these addresses, or this
 * panel's own database. Each is compared by its id, so the website never has to say
 * which one it was given.
 */
export async function checkSite(
  url: string,
  secret: string | null,
  { files, database }: { files: string[]; database: string }
): Promise<SiteAnswer> {
  const answer = await ask(url, secret, 'GET')
  if ('ok' in answer) return answer
  if (answer.status !== 200) return refusal(answer.status)
  const content = (answer.body as { content?: unknown } | null)?.content
  if (typeof content !== 'string' || content === '') {
    return fail(
      'Khoá đúng, nhưng website chưa có biến CONTENT_URL nên vẫn hiện nội dung có sẵn trong mã.'
    )
  }
  if (addressId(database) === content) {
    return {
      ok: true,
      message:
        'Website đọc thẳng cơ sở dữ liệu của trang này. Khách thấy nội dung đã xuất bản ở môi trường production.',
    }
  }
  if (!files.some((address) => addressId(address) === content)) {
    return fail(
      'Khoá đúng, nhưng CONTENT_URL của website trỏ tới nơi khác, không phải môi trường của kết nối này.'
    )
  }
  return { ok: true, message: 'Website đang đọc đúng nội dung từ đây.' }
}

/** Lets whoever opens the link see one preview file for an hour, and nothing else */
export function signPreviewToken(
  file: string,
  secret: string,
  now: number = Date.now()
): string {
  const payload = Buffer.from(
    JSON.stringify({ file, exp: now + PREVIEW_MINUTES * 60_000 })
  ).toString('base64url')
  const signature = createHmac('sha256', secret)
    .update(`preview.${payload}`)
    .digest('base64url')
  return `${payload}.${signature}`
}
