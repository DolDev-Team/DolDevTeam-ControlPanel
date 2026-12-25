import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  spyOn,
  test,
} from 'bun:test'
import { randomBytes } from 'node:crypto'
import { NextRequest } from 'next/server'
import {
  PASSWORD,
  addPerson,
  addProject,
  call,
  startPanel,
} from './helpers/panel'
import type { Panel, Person } from './helpers/panel'
import * as variableRoute from '~/app/api/admin/projects/[project]/variables/[id]/route'
import * as importRoute from '~/app/api/admin/projects/[project]/variables/import/route'
import * as variablesRoute from '~/app/api/admin/projects/[project]/variables/route'
import * as buildRoute from '~/app/api/v1/variables/route'
import { resetKeyRequests } from '~/app/api/v1/variables/server-key'
import {
  VARIABLE_FILE_MAX_BYTES,
  VARIABLE_VALUE_MAX,
  looksLikeVariable,
  parseEnvText,
  restoreFileCommand,
  writeEnvText,
} from '~/lib/variables'
import { getServerEnv } from '~/server/env'
import {
  createClientKey,
  revokeClientKey,
} from '~/server/repositories/client-keys'
import { listEnvironments } from '~/server/repositories/projects'
import type { Environment, Project } from '~/server/repositories/projects'
import { resolveVariables } from '~/server/repositories/variables'

describe('reading .env text', () => {
  const read = (text: string) =>
    Object.fromEntries(
      parseEnvText(text).entries.map(({ name, value }) => [name, value])
    )

  test('comments, export, quotes, and = or # inside a value', () => {
    const text = [
      '\uFEFF# ghi chú',
      '',
      'PLAIN=abc  ',
      'export EXPO_TOKEN = tok=en==',
      'SPACED="  a # b  " # ghi chú',
      "SINGLE='$HOME \\n'",
      'ESCAPED="x\\ny \\"z\\" \\$1"',
      'HASH=ab#cd # ghi chú',
      'COLOR=#fff',
      'EMPTY= # ghi chú',
    ].join('\r\n')
    expect(parseEnvText(text).problems).toEqual([])
    expect(read(text)).toEqual({
      PLAIN: 'abc',
      EXPO_TOKEN: 'tok=en==',
      SPACED: '  a # b  ',
      SINGLE: '$HOME \\n',
      ESCAPED: 'x\ny "z" $1',
      HASH: 'ab#cd',
      COLOR: '#fff',
      EMPTY: '',
    })
  })

  test('a quoted value over several lines, and the last of two', () => {
    const key = '-----BEGIN KEY-----\nMIIE==\n-----END KEY-----'
    expect(read(`A=1\nP8="${key}"\nA=2`)).toEqual({ P8: key, A: '2' })
  })

  test('reports a bad line by number, never by what it says', () => {
    const { entries, problems } = parseEnvText(
      'GOOD=1\nsk_live_secret\nbad-name=hidden\nOPEN="hidden\nNEXT="ok"\nTAIL="a"b'
    )
    expect(entries.map(({ name }) => name)).toEqual(['GOOD', 'NEXT'])
    expect(problems.map(({ line }) => line)).toEqual([2, 3, 4, 6])
    expect(JSON.stringify(problems)).not.toMatch(/hidden|sk_live/)
  })

  test('counts lines after a value that spans some', () => {
    expect(parseEnvText('A="1\n2\n3"\nnope').problems[0].line).toBe(4)
  })
})

describe('writing .env text', () => {
  const values = {
    PLAIN: 'a.b/c=d',
    SPACES: ' a  b ',
    SHELL: '$(touch pwned) `id` $HOME "x" \\n',
    QUOTE: 'it\'s $(id) `id` \\ "x"',
    LINES: '-----BEGIN-----\nab\n-----END-----',
    EMPTY: '',
  }

  test('reads back the same', () => {
    const { entries, problems } = parseEnvText(writeEnvText(values))
    expect(problems).toEqual([])
    expect(
      Object.fromEntries(entries.map(({ name, value }) => [name, value]))
    ).toEqual(values)
  })

  test('a real shell reads it the same, and runs none of it', async () => {
    const script = `${writeEnvText(values)}printf '%s\\0' ${Object.keys(values)
      .map((name) => `"$${name}"`)
      .join(' ')}`
    const shell = Bun.spawn(['/bin/sh', '-c', script], { stdout: 'pipe' })
    const output = await new Response(shell.stdout).text()
    expect(output.split('\0').slice(0, -1)).toEqual(Object.values(values))
  })

  test('a file fits as base64, and its name cannot add a command', () => {
    expect(Math.ceil(VARIABLE_FILE_MAX_BYTES / 3) * 4).toBeLessThanOrEqual(
      VARIABLE_VALUE_MAX
    )
    expect(restoreFileCommand('KEYSTORE', 'upload.jks')).toBe(
      `printf '%s' "$KEYSTORE" | base64 --decode > upload.jks`
    )
    expect(restoreFileCommand('K', "a'; rm -rf ~ #.p8")).toEndWith(
      `> 'a'\\''; rm -rf ~ #.p8'`
    )
  })
})

test('an environment named like a variable is noticed, a real one is not', () => {
  for (const key of [
    'admin-username',
    'expo-token',
    'keystore-path',
    'keystore-password',
    'payos-api-key',
  ]) {
    expect(looksLikeVariable(key), key).toBe(true)
  }
  for (const key of [
    'staging',
    'production',
    'preview',
    'dev',
    'qa',
    'beta',
    'demo',
    'uat',
    'staging-2',
    'key-accounts',
  ]) {
    expect(looksLikeVariable(key), key).toBe(false)
  }
})

describe('the vault', () => {
  const SECRET = 'expo-SUPER-secret-value-9x7q'
  let panel: Panel
  let owner: Person
  let project: Project
  let staging: Environment
  let production: Environment

  beforeAll(async () => {
    panel = await startPanel()
  })
  afterAll(() => panel.stop())
  beforeEach(async () => {
    resetKeyRequests()
    await panel.reset()
    owner = await addPerson(panel.db, 'owner', { isOwner: true })
    project = await addProject(panel.db, owner, 'dol-share', ['variables'])
    ;[staging, production] = await listEnvironments(panel.db, project.id)
  })

  const send = (
    handler: Parameters<typeof call>[0],
    method: string,
    body?: object,
    { person = owner, id = '', slug = project.slug } = {}
  ) =>
    call(handler, {
      method,
      person,
      params: { project: slug, id },
      body: body && { currentPassword: PASSWORD, ...body },
    })

  const add = (input: object) =>
    send(variablesRoute.POST, 'POST', {
      name: 'EXPO_TOKEN',
      environmentId: null,
      value: SECRET,
      isSecret: true,
      ...input,
    })

  const paste = (text: string, environmentId: string | null = null) =>
    send(importRoute.POST, 'POST', { environmentId, text, isSecret: true })

  /** Calls the route of build machines, which has its own shape of answer */
  async function build(key: string | null, query = '') {
    const response = await buildRoute.GET(
      new NextRequest(`http://localhost:3000/api/v1/variables${query}`, {
        headers: key === null ? {} : { authorization: `Bearer ${key}` },
      })
    )
    return { response, text: await response.text() }
  }

  const issue = (kind: 'public' | 'server', environment = staging) =>
    createClientKey(
      panel.db,
      {
        projectId: project.id,
        environmentId: environment.id,
        kind,
        name: 'CI',
      },
      owner
    )

  test('a secret is encrypted, and in no answer and no log', async () => {
    const created = await add({})
    expect(created.status).toBe(201)
    expect(created.data).toMatchObject({ value: null, hint: '…9x7q' })
    const { id, updatedAt } = created.data
    const updated = await send(
      variableRoute.PATCH,
      'PATCH',
      {
        name: 'EXPO_TOKEN',
        value: `${SECRET}-2`,
        isSecret: true,
        note: 'CI',
        expectedUpdatedAt: updatedAt,
      },
      { id }
    )
    expect(updated.status).toBe(200)
    const imported = await paste(`EXPO_TOKEN=${SECRET}-3\nGH_TOKEN=${SECRET}`)
    expect(imported.data).toEqual({
      added: ['GH_TOKEN'],
      changed: ['EXPO_TOKEN'],
      unchanged: [],
      skipped: [],
    })
    const listed = await send(variablesRoute.GET, 'GET')
    const removed = await send(variableRoute.DELETE, 'DELETE', {}, { id })
    expect(removed.status).toBe(200)

    const rows = await panel.db.select('variables', {
      columns: ['name', 'value', 'hint'],
    })
    expect(rows).toHaveLength(1)
    const logs = await panel.db.select('audit_logs', {
      columns: ['action', 'entity_label', 'before', 'after'],
    })
    expect(logs.map(({ action }) => action).sort()).toEqual([
      'variable.create',
      'variable.delete',
      'variable.import',
      'variable.update',
    ])
    const seen = [created, updated, imported, listed, removed].map(
      ({ data }) => data
    )
    expect(JSON.stringify([rows, logs, seen])).not.toContain('SUPER')
  })

  test('a plain value is shown, though encrypted all the same', async () => {
    const { data } = await add({
      name: 'API_URL',
      value: 'https://a.vn/x',
      isSecret: false,
    })
    expect(data.value).toBe('https://a.vn/x')
    const [row] = await panel.db.select('variables', { columns: ['value'] })
    expect(row.value).toStartWith('v1.')
  })

  test('taking the secret mark off needs the value again', async () => {
    const { data } = await add({})
    const edit = (value: string) =>
      send(
        variableRoute.PATCH,
        'PATCH',
        {
          name: 'EXPO_TOKEN',
          value,
          isSecret: false,
          expectedUpdatedAt: data.updatedAt,
        },
        { id: data.id }
      )
    const refused = await edit('')
    expect(refused.status).toBe(422)
    expect(refused.error?.fieldErrors?.value).toBeDefined()
    expect((await edit('new-value')).data.value).toBe('new-value')
  })

  test('an empty value keeps the stored one, an old stamp is refused', async () => {
    const { data } = await add({})
    const rename = () =>
      send(
        variableRoute.PATCH,
        'PATCH',
        {
          name: 'EXPO_TOKEN_2',
          value: '',
          isSecret: true,
          expectedUpdatedAt: data.updatedAt,
        },
        { id: data.id }
      )
    expect((await rename()).status).toBe(200)
    const { values } = await resolveVariables(panel.db, project.id, staging.id)
    expect(values).toEqual({ EXPO_TOKEN_2: SECRET })
    const late = await rename()
    expect(late.status).toBe(409)
    expect(late.error?.details?.updatedBy).toBe('owner')
  })

  test('a name is taken once per place', async () => {
    await add({})
    expect((await add({ environmentId: staging.id })).status).toBe(201)
    const again = await add({})
    expect(again.status).toBe(409)
    expect(again.error?.fieldErrors?.name).toBeDefined()
  })

  test('the environment wins over what is shared', async () => {
    await paste('A=shared\nB=shared')
    await paste('B=staging\nC=staging', staging.id)
    await paste('B=production', production.id)
    const of = async ({ id }: Environment) =>
      (await resolveVariables(panel.db, project.id, id)).values
    expect(await of(staging)).toEqual({
      A: 'shared',
      B: 'staging',
      C: 'staging',
    })
    expect(await of(production)).toEqual({ A: 'shared', B: 'production' })
  })

  test('pasting twice changes nothing, and blanks wipe nothing', async () => {
    await paste('A=1\nB=2')
    const again = await paste('A=1\nB=\nC=')
    expect(again.data).toEqual({
      added: [],
      changed: [],
      unchanged: ['A'],
      skipped: ['B', 'C'],
    })
    const broken = await paste('D=4\nkhong co dau bang')
    expect(broken.status).toBe(422)
    expect(broken.error?.fieldErrors?.text?.[0]).toStartWith('Dòng 2')
    const { values } = await resolveVariables(panel.db, project.id, staging.id)
    expect(values).toEqual({ A: '1', B: '2' })
  })

  test('who may not, cannot', async () => {
    const person = async (
      name: string,
      role: string,
      platforms: 'all' | 'mobile'
    ) =>
      addPerson(panel.db, name, {
        assignments: [{ role, projectId: null, platforms }],
      })
    const viewer = await person('viewer', 'viewer', 'all')
    const mobile = await person('mobile', 'admin', 'mobile')
    const input = { name: 'A', environmentId: null, value: '1', isSecret: true }
    expect(
      (await send(variablesRoute.GET, 'GET', undefined, { person: viewer }))
        .status
    ).toBe(200)
    for (const someone of [viewer, mobile]) {
      const answer = await send(variablesRoute.POST, 'POST', input, {
        person: someone,
      })
      expect(answer.status).toBe(403)
    }
    const wrong = await add({ currentPassword: 'sai' })
    expect(wrong.error?.code).toBe('wrong_password')
    expect(await panel.db.count('variables')).toBe(0)
  })

  test('another project, or the module off, is a 404', async () => {
    const other = await addProject(panel.db, owner, 'other', ['remote-config'])
    const { data } = await add({})
    const off = { slug: other.slug }
    expect((await send(variablesRoute.GET, 'GET', undefined, off)).status).toBe(
      404
    )
    expect(
      (
        await send(
          variablesRoute.POST,
          'POST',
          { name: 'A', environmentId: null, value: '1', isSecret: true },
          off
        )
      ).status
    ).toBe(404)
    const third = await addProject(panel.db, owner, 'third', ['variables'])
    expect(
      (
        await send(
          variableRoute.DELETE,
          'DELETE',
          {},
          {
            slug: third.slug,
            id: data.id,
          }
        )
      ).status
    ).toBe(404)
    const [foreign] = await listEnvironments(panel.db, third.id)
    expect((await add({ name: 'X', environmentId: foreign.id })).status).toBe(
      422
    )
  })

  test('a server key gives a build its variables', async () => {
    await paste(`TOKEN=${SECRET}\nNOTE="hai chữ"`)
    await paste('TOKEN=staging', staging.id)
    const { value } = await issue('server')
    const { response, text } = await build(value)
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(JSON.parse(text)).toEqual({
      project: 'dol-share',
      environment: 'staging',
      variables: { NOTE: 'hai chữ', TOKEN: 'staging' },
    })
    const dotenv = await build(value, '?format=dotenv')
    expect(dotenv.response.headers.get('content-type')).toStartWith(
      'text/plain'
    )
    expect(dotenv.text).toBe("NOTE='hai chữ'\nTOKEN=staging\n")
    expect((await build(value, '?format=xml')).response.status).toBe(400)
  })

  test('every key that does not work gets the same answer', async () => {
    const revoked = await issue('server')
    await revokeClientKey(panel.db, project.id, revoked.key.id)
    const open = await issue('public')
    const answers = await Promise.all(
      [null, '', 'csk_khong-co-khoa-nay-dau-ca', revoked.value, open.value].map(
        (key) => build(key)
      )
    )
    expect(answers.map(({ response }) => response.status)).toEqual(
      answers.map(() => 401)
    )
    expect(new Set(answers.map(({ text }) => text)).size).toBe(1)
  })

  test('a build stops when a value cannot be read, or asks too often', async () => {
    await paste(`TOKEN=${SECRET}`)
    const { value } = await issue('server')
    const before = getServerEnv().APP_ENCRYPTION_KEY
    getServerEnv().APP_ENCRYPTION_KEY = randomBytes(32).toString('base64')
    const lost = await build(value)
    getServerEnv().APP_ENCRYPTION_KEY = before
    expect(lost.response.status).toBe(503)
    expect(lost.text).toContain('TOKEN')
    expect(lost.text).not.toContain('SUPER')

    const statuses: number[] = []
    for (let count = 0; count < 300; count += 1) {
      statuses.push((await build(null)).response.status)
    }
    expect(statuses.at(-1)).toBe(429)
  })

  test('a database that fails says so without details', async () => {
    const { value } = await issue('server')
    const log = spyOn(console, 'error').mockImplementation(() => undefined)
    const select = spyOn(panel.db, 'select').mockImplementation(async () => {
      throw new Error(`leak ${value}`)
    })
    const { response, text } = await build(value)
    select.mockRestore()
    const logged = JSON.stringify(log.mock.calls)
    log.mockRestore()
    expect(response.status).toBe(503)
    expect(text + logged).not.toContain(value)
  })
})
