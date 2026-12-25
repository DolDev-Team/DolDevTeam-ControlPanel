import type { NextRequest } from 'next/server'
import { writeEnvText } from '~/lib/variables'
import { variables } from '~/modules/variables/manifest'
import { getDb, isDbError } from '~/server/db'
import { listEnvironments, listProjects } from '~/server/repositories/projects'
import { resolveVariables } from '~/server/repositories/variables'
import { findServerKey, takeKeyRequest } from './server-key'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

/** A refusal a build log can show: a code and a sentence, never a value */
function refuse(
  status: number,
  code: string,
  message: string,
  headers: Record<string, string> = {}
): Response {
  return Response.json(
    { error: { code, message } },
    { status, headers: { ...NO_STORE, ...headers } }
  )
}

/** One answer for every key that does not work, so it says nothing about why */
function badKey(): Response {
  return refuse(
    401,
    'invalid_key',
    'Cần một khoá máy chủ còn hiệu lực trong header Authorization',
    { 'WWW-Authenticate': 'Bearer' }
  )
}

/** Finds what the key opens and answers with its variables */
async function answer(request: NextRequest): Promise<Response> {
  const db = await getDb()
  const scope = await findServerKey(db, request.headers.get('authorization'))
  if (!scope) return badKey()
  const [projects, environments] = await Promise.all([
    listProjects(db),
    listEnvironments(db, scope.projectId),
  ])
  const project = projects.find(({ id }) => id === scope.projectId)
  const environment = environments.find(({ id }) => id === scope.environmentId)
  if (!project || !environment) return badKey()
  if (!project.modules.includes(variables.id)) {
    return refuse(
      404,
      'module_off',
      `Module ${variables.name} đang tắt ở project này`
    )
  }
  const { values, unreadable } = await resolveVariables(
    db,
    project.id,
    environment.id
  )
  if (unreadable.length > 0) {
    return refuse(
      503,
      'unreadable',
      `Không giải mã được ${unreadable.join(', ')}. Hãy nhập lại ở trang ${
        variables.name
      }`
    )
  }
  if (request.nextUrl.searchParams.get('format') === 'dotenv') {
    return new Response(writeEnvText(values), {
      headers: { ...NO_STORE, 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }
  return Response.json(
    {
      project: project.slug,
      environment: environment.key,
      variables: values,
    },
    { headers: NO_STORE }
  )
}

/**
 * The variables of one environment, for a machine that builds the app. The server key in
 * the header is the whole proof: no session and no cookie is read or set.
 */
export async function GET(request: NextRequest): Promise<Response> {
  const { allowed, retryAfterSeconds } = takeKeyRequest(request.headers)
  if (!allowed) {
    return refuse(429, 'too_many_requests', 'Quá nhiều yêu cầu, thử lại sau', {
      'Retry-After': String(retryAfterSeconds),
    })
  }
  const format = request.nextUrl.searchParams.get('format')
  if (format !== null && format !== 'json' && format !== 'dotenv') {
    return refuse(400, 'bad_format', 'format chỉ nhận json hoặc dotenv')
  }
  try {
    return await answer(request)
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(
      `Variables API failed (${isDbError(error) ? error.code : 'unhandled'})`
    )
    return refuse(
      503,
      'service_unavailable',
      'Tạm thời không kết nối được, hãy thử lại sau'
    )
  }
}
