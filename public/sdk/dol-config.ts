/**
 * Dol config client: reads what the control panel published for one environment, and
 * says what the app should do about it. One file without dependencies, for React Native,
 * Electron, Node and browsers. Copy it into the app and do not edit it, so that a newer
 * copy can replace it.
 *
 * It never throws, and it fails open: without a file, a network or a cache the answer is
 * always "nothing to do", and a copy the network has not confirmed for a while can no
 * longer lock the app.
 */

export type DolPlatform = 'ios' | 'android' | 'macos' | 'windows' | 'web'

/* The published file */

export interface DolDocument {
  number: number
  publishedAt: string | null
  value: unknown
}

export interface DolFile {
  format: 1
  project: string
  environment: string
  exportedAt: string
  documents: Record<string, Record<string, DolDocument>>
}

/** A value for every platform, plus what differs on some of them */
export interface DolLayered<T> {
  base: Partial<T>
  overrides: Partial<Record<DolPlatform, Partial<T>>>
}

/** `app-control/maintenance`, as DolLayered */
export interface DolMaintenanceValue {
  enabled: boolean
  startsAt: string
  endsAt: string
  titleVi: string
  titleEn: string
  messageVi: string
  messageEn: string
  statusUrl: string
}

/** `app-control/update`, as DolLayered */
export interface DolUpdateValue {
  minVersion: string
  minBuild: string
  latestVersion: string
  latestBuild: string
  storeUrl: string
  messageVi: string
  messageEn: string
}

export interface DolText {
  vi: string
  en: string
}

/** Who a flag or a message is for. Empty means everyone */
export interface DolTarget {
  platforms: string[]
  minVersion: string
  maxVersion: string
  /** '' for everyone, or '0' to '100' */
  rollout: string
}

/** One item of `feature-flags/flags` */
export interface DolFlag extends DolTarget {
  key: string
  description: string
  enabled: boolean
  value: string
  /** Install ids that are in, whatever the rollout says */
  testers: string[]
  owner: string
  removeBy: string
}

/** One item of `announcements/messages` */
export interface DolMessage extends DolTarget {
  id: string
  title: DolText
  body: DolText
  image: string
  actionLabel: DolText
  actionUrl: string
  style: 'banner' | 'popup' | 'fullscreen'
  enabled: boolean
  startsAt: string
  endsAt: string
  frequency: 'once' | 'daily' | 'always'
  priority: 'normal' | 'high'
  dismissible: boolean
}

/* What the app gets */

export interface DolMaintenance {
  active: boolean
  title: string
  message: string
  statusUrl: string | null
  /** ISO text, or null when nobody knows yet */
  endsAt: string | null
}

export interface DolUpdate {
  kind: 'none' | 'optional' | 'required'
  message: string
  storeUrl: string | null
  latestVersion: string | null
}

export interface DolAnnouncement {
  id: string
  title: string
  body: string
  image: string | null
  actionLabel: string | null
  actionUrl: string | null
  style: DolMessage['style']
  priority: DolMessage['priority']
  dismissible: boolean
}

export type DolSetting = string | number | boolean

/* What the app hands over */

/** AsyncStorage and localStorage fit as they are. Sync and async both work */
export interface DolStorage {
  getItem(key: string): string | null | Promise<string | null>
  setItem(key: string, value: string): unknown
}

/** The part of a response this file reads */
export interface DolResponse {
  ok: boolean
  status: number
  headers: { get(name: string): string | null }
  text(): Promise<string>
}

export type DolFetch = (
  url: string,
  init: { headers: Record<string, string> }
) => Promise<DolResponse>

export interface DolConfigOptions {
  /** The address on the page Tích hợp, of the environment this build belongs to */
  url: string
  platform: DolPlatform
  /** The version people see, such as 1.4.2 */
  version: string
  /** The build number. Without it only versions are compared */
  build?: string | number
  /** Random, made once per install and kept: it decides who a partial rollout reaches */
  installId: string
  /** Vietnamese for vi, English for the rest. A function where people can switch */
  language?: string | (() => string)
  /** Without it nothing survives a restart */
  storage?: DolStorage
  fetch?: DolFetch
  now?: () => number
  /** How long one request may take. Default 8 seconds */
  timeoutMs?: number
  /** How long an unconfirmed copy may still lock the app. Default one hour */
  staleAfterMs?: number
}

export interface DolConfig {
  /** Reads the cache, tells the listeners, then asks the network. True once confirmed */
  load(): Promise<boolean>
  /** Asks the network again. False when the copy in hand could not be confirmed */
  refresh(): Promise<boolean>
  /** Called after every load, refresh and dismissal. Returns how to stop */
  subscribe(listener: () => void): () => void
  maintenance(): DolMaintenance
  update(): DolUpdate
  /** `fallback` is for a flag nobody published. A flag switched off is always false */
  isEnabled(flag: string, fallback?: boolean): boolean
  /** The flag's value in the shape of `fallback`, or `fallback` when it is not on here */
  flagValue(flag: string, fallback: string): string
  flagValue(flag: string, fallback: number): number
  flagValue(flag: string, fallback: boolean): boolean
  flagValue<T extends object>(flag: string, fallback: T): T
  /** What to show now, high priority first */
  announcements(): DolAnnouncement[]
  /** Hides a message for as long as its frequency says */
  dismiss(id: string): void
  /** The settings of Cấu hình từ xa. A missing one is the app's own default */
  settings(): Record<string, DolSetting>
}

const FORMAT = 1
const DEFAULT_TIMEOUT_MS = 8_000
const DEFAULT_STALE_AFTER_MS = 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
/** Dismissals kept on the device, the oldest going first */
const MAX_DISMISSED = 200
/** Never handed to the app as an address to open */
const UNSAFE_SCHEMES =
  /^(?:javascript|data|vbscript|file|blob|content|intent|about):/i

type Fields = Record<string, unknown>

/** What the runtime may have, without the types of any one of them */
interface Host {
  fetch?: DolFetch
  setTimeout?: (run: () => void, ms: number) => unknown
  clearTimeout?: (timer: unknown) => void
  AbortController?: new () => { signal: unknown; abort(): void }
}

const host = globalThis as unknown as Host

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Text without spaces around it; anything that is not text is empty */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** Milliseconds of an ISO date, or null when there is none */
function timeOf(value: unknown): number | null {
  const time = Date.parse(textOf(value))
  return Number.isNaN(time) ? null : time
}

/** An address the app may open: of the web, a store or an app */
function linkOf(value: unknown): string | null {
  const link = textOf(value)
  return /^[a-z][a-z0-9+.-]*:/i.test(link) && !UNSAFE_SCHEMES.test(link)
    ? link
    : null
}

/** The numbers of a version: `v1.10.2-beta` is 1, 10, 2. null when it has none */
function versionParts(value: unknown): number[] | null {
  const match = /^v?(\d+(?:\.\d+)*)/i.exec(textOf(value))
  return match ? match[1].split('.').map(Number) : null
}

/** Below 0 when `a` is older, and null when one of them is not a version */
function compareVersions(a: unknown, b: unknown): number | null {
  const left = versionParts(a)
  const right = versionParts(b)
  if (!left || !right) return null
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

/** A build is a whole number; anything else is not compared */
function buildOf(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : textOf(value)
  return /^\d+$/.test(text) ? Number(text) : null
}

/** A whole number below 2^32, the same for the same text on every platform */
function hashOf(text: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  }
  // Texts that differ only in their last characters would end up side by side
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b)
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35)
  return (hash ^ (hash >>> 16)) >>> 0
}

/**
 * Where an install falls for one key, from 0 up to 100. It never moves, so raising a
 * share only adds people, and it differs between keys, so nobody is always first.
 */
function rolloutPoint(installId: string, key: string): number {
  return (hashOf(`${key}:${installId}`) / 0x100000000) * 100
}

/** Whether a value parsed from text can stand in for the fallback */
function hasShapeOf(value: unknown, fallback: object): boolean {
  return Array.isArray(fallback) ? Array.isArray(value) : isFields(value)
}

function isDolFile(value: unknown): value is DolFile {
  return isFields(value) && value.format === FORMAT && isFields(value.documents)
}

/** Gives up after `ms`, so a server that never answers cannot hold the app */
function withTimeout<T>(
  work: Promise<T>,
  ms: number,
  onTimeout?: () => void
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = host.setTimeout?.(() => {
      onTimeout?.()
      reject(new Error('Timed out'))
    }, ms)
    const stop = () => host.clearTimeout?.(timer)
    work.then(
      (value) => {
        stop()
        resolve(value)
      },
      (error: unknown) => {
        stop()
        reject(error)
      }
    )
  })
}

/** Opens the configuration of one environment. Nothing is read before `load()` */
export function createDolConfig(options: DolConfigOptions): DolConfig {
  const {
    url,
    platform,
    version,
    installId,
    storage,
    now = Date.now,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    staleAfterMs = DEFAULT_STALE_AFTER_MS,
  } = options

  // Staging and production keep apart on one device. Some stores take only these characters
  const storageKey = `dol-config.${hashOf(url).toString(36)}`
  const fileKey = `${storageKey}.file`
  const dismissedKey = `${storageKey}.dismissed`

  let file: DolFile | null = null
  let etag: string | null = null
  /** When the network last said that `file` is what is published */
  let confirmedAt: number | null = null
  /** When each message was dismissed, by its id */
  let dismissed: Record<string, number> = {}
  /** Dismissed since the app started, for the messages that come back every time */
  const hiddenThisRun = new Set<string>()
  const listeners = new Set<() => void>()
  let cacheRead: Promise<void> | null = null
  let inFlight: Promise<boolean> | null = null

  /** Tells every listener; one that throws does not stop the others */
  function notify(): void {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch {
        // The app's own mistake, and nothing this file can mend
      }
    }
  }

  async function readItem(key: string): Promise<unknown> {
    if (!storage) return null
    try {
      const text = await withTimeout(
        Promise.resolve(storage.getItem(key)),
        timeoutMs
      )
      return text ? (JSON.parse(text) as unknown) : null
    } catch {
      return null
    }
  }

  /** Writes in the background: a full or locked storage only costs the cache */
  async function writeItem(key: string, value: unknown): Promise<void> {
    try {
      await storage?.setItem(key, JSON.stringify(value))
    } catch {
      // The next answer tries again
    }
  }

  /** Reads what the last run left, once */
  function readCache(): Promise<void> {
    cacheRead ??= (async () => {
      const [stored, storedDismissed] = await Promise.all([
        readItem(fileKey),
        readItem(dismissedKey),
      ])
      if (isFields(storedDismissed)) {
        for (const [id, time] of Object.entries(storedDismissed)) {
          if (typeof time === 'number') dismissed[id] ??= time
        }
      }
      if (isFields(stored) && stored.url === url && isDolFile(stored.file)) {
        file = stored.file
        etag = textOf(stored.etag) || null
        confirmedAt =
          typeof stored.confirmedAt === 'number' ? stored.confirmedAt : null
      }
      notify()
    })()
    return cacheRead
  }

  /** Takes over a file the network has just confirmed */
  function accept(confirmed: DolFile, tag: string | null): void {
    file = confirmed
    etag = tag
    confirmedAt = now()
    void writeItem(fileKey, { url, etag, confirmedAt, file })
  }

  /** One request. Throws or answers false when it confirmed nothing */
  async function download(): Promise<boolean> {
    const send = options.fetch ?? host.fetch
    if (!send) return false
    const headers: Record<string, string> = {}
    // A browser revalidates by itself, and this header would cost it a preflight
    if (file && etag && platform !== 'web') headers['If-None-Match'] = etag
    const controller = host.AbortController ? new host.AbortController() : null
    const init = { headers, signal: controller?.signal }
    const answer = await withTimeout(
      (async () => {
        const response = await send(url, init)
        return {
          ok: response.ok,
          status: response.status,
          etag: response.headers.get('etag'),
          text: response.ok ? await response.text() : '',
        }
      })(),
      timeoutMs,
      () => controller?.abort()
    )
    if (answer.status === 304 && file) {
      accept(file, etag)
      return true
    }
    if (!answer.ok) return false
    const next: unknown = JSON.parse(answer.text)
    if (!isDolFile(next)) return false
    accept(next, answer.etag)
    return true
  }

  /** The cache first, so a failure leaves something. Callers at once share a request */
  function refresh(): Promise<boolean> {
    inFlight ??= (async () => {
      try {
        await readCache()
        return await download()
      } catch {
        return false
      } finally {
        inFlight = null
        // Also after a failure: time alone starts and ends things
        notify()
      }
    })()
    return inFlight
  }

  /** Not confirmed lately. A clock that was moved back counts as well */
  function isStale(): boolean {
    return confirmedAt === null || Math.abs(now() - confirmedAt) > staleAfterMs
  }

  function valueOf(module: string, key: string): unknown {
    const documents: unknown = file?.documents[module]
    const document = isFields(documents) ? documents[key] : null
    return isFields(document) ? document.value : null
  }

  /** What this platform ends up with: the common value, then its own */
  function layered<T>(module: string, key: string): Partial<T> {
    const value = valueOf(module, key)
    if (!isFields(value)) return {}
    const own = isFields(value.overrides) ? value.overrides[platform] : null
    return {
      ...(isFields(value.base) ? value.base : {}),
      ...(isFields(own) ? own : {}),
    } as Partial<T>
  }

  function itemsOf<T>(module: string, key: string): Partial<T>[] {
    const value = valueOf(module, key)
    return (isFields(value) ? listOf(value.items) : []).filter(
      isFields
    ) as Partial<T>[]
  }

  /** The text in the person's language, or in the only one that was written */
  function inLanguage(vi: unknown, en: unknown): string {
    const { language } = options
    const code = typeof language === 'function' ? language() : language
    const isVietnamese = /^vi(?:$|[-_])/i.test(code ?? '')
    const [first, second] = isVietnamese ? [vi, en] : [en, vi]
    return textOf(first) || textOf(second)
  }

  function localized(value: unknown): string {
    return isFields(value) ? inLanguage(value.vi, value.en) : ''
  }

  function isWithin(startsAt: unknown, endsAt: unknown): boolean {
    const start = timeOf(startsAt)
    const end = timeOf(endsAt)
    const time = now()
    return (start === null || time >= start) && (end === null || time < end)
  }

  /** Platform and version. An app whose version nobody can read matches no limit */
  function fitsDevice(target: Partial<DolTarget>): boolean {
    const platforms = listOf(target.platforms)
    if (platforms.length > 0 && !platforms.includes(platform)) return false
    const { minVersion, maxVersion } = target
    if (versionParts(minVersion)) {
      if ((compareVersions(version, minVersion) ?? -1) < 0) return false
    }
    if (versionParts(maxVersion)) {
      if ((compareVersions(version, maxVersion) ?? 1) > 0) return false
    }
    return true
  }

  /** A share nobody can read reaches no one, rather than everyone */
  function isInRollout({ rollout }: Partial<DolTarget>, key: string): boolean {
    const share =
      typeof rollout === 'number' ? String(rollout) : textOf(rollout)
    if (share === '') return true
    return rolloutPoint(installId, key) < Number(share)
  }

  function isOn(flag: Partial<DolFlag>, key: string): boolean {
    return (
      flag.enabled === true &&
      fitsDevice(flag) &&
      (listOf(flag.testers).includes(installId) || isInRollout(flag, key))
    )
  }

  function findFlag(key: string): Partial<DolFlag> | undefined {
    return itemsOf<DolFlag>('feature-flags', 'flags').find(
      (flag) => flag.key === key
    )
  }

  function isOlderThan(wantedVersion: unknown, wantedBuild: unknown): boolean {
    const order = compareVersions(version, wantedVersion)
    if (order !== 0) return order !== null && order < 0
    const mine = buildOf(options.build)
    const wanted = buildOf(wantedBuild)
    return mine !== null && wanted !== null && mine < wanted
  }

  /** A copy that may be out of date must not hold a screen nobody can close */
  function canDismiss({ dismissible }: Partial<DolMessage>): boolean {
    return dismissible !== false || isStale()
  }

  function isHidden({ frequency }: Partial<DolMessage>, id: string): boolean {
    if (hiddenThisRun.has(id) && frequency !== 'daily') return true
    if (frequency === 'always') return false
    const time = dismissed[id]
    if (time === undefined) return false
    return frequency !== 'daily' || Math.abs(now() - time) < DAY_MS
  }

  function messages(): Partial<DolMessage>[] {
    return itemsOf<DolMessage>('announcements', 'messages')
  }

  function flagValue(flag: string, fallback: string): string
  function flagValue(flag: string, fallback: number): number
  function flagValue(flag: string, fallback: boolean): boolean
  function flagValue<T extends object>(flag: string, fallback: T): T
  function flagValue(
    key: string,
    fallback: string | number | boolean | object
  ): string | number | boolean | object {
    const flag = findFlag(key)
    const text = flag && isOn(flag, key) ? textOf(flag.value) : ''
    if (text === '' || typeof fallback === 'string') return text || fallback
    try {
      const value: unknown = JSON.parse(text)
      const fits =
        typeof fallback === 'object'
          ? hasShapeOf(value, fallback)
          : typeof value === typeof fallback
      return fits ? (value as typeof fallback) : fallback
    } catch {
      return fallback
    }
  }

  return {
    load: refresh,
    refresh,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    maintenance() {
      const value = layered<DolMaintenanceValue>('app-control', 'maintenance')
      return {
        active:
          value.enabled === true &&
          !isStale() &&
          isWithin(value.startsAt, value.endsAt),
        title: inLanguage(value.titleVi, value.titleEn),
        message: inLanguage(value.messageVi, value.messageEn),
        statusUrl: linkOf(value.statusUrl),
        endsAt: timeOf(value.endsAt) === null ? null : textOf(value.endsAt),
      }
    },
    update() {
      const value = layered<DolUpdateValue>('app-control', 'update')
      const isTooOld = isOlderThan(value.minVersion, value.minBuild)
      const isBehind = isOlderThan(value.latestVersion, value.latestBuild)
      let kind: DolUpdate['kind'] = 'none'
      if (isTooOld && !isStale()) kind = 'required'
      else if (isTooOld || isBehind) kind = 'optional'
      return {
        kind,
        message: inLanguage(value.messageVi, value.messageEn),
        storeUrl: linkOf(value.storeUrl),
        latestVersion: textOf(value.latestVersion) || null,
      }
    },
    isEnabled(key, fallback = false) {
      const flag = findFlag(key)
      return flag ? isOn(flag, key) : fallback
    },
    flagValue,
    announcements() {
      const shown = messages().flatMap((message): DolAnnouncement[] => {
        const id = textOf(message.id)
        const title = localized(message.title)
        const body = localized(message.body)
        if (
          id === '' ||
          (title === '' && body === '') ||
          message.enabled !== true ||
          !isWithin(message.startsAt, message.endsAt) ||
          !fitsDevice(message) ||
          !isInRollout(message, id) ||
          isHidden(message, id)
        ) {
          return []
        }
        const actionUrl = linkOf(message.actionUrl)
        const { style, priority } = message
        return [
          {
            id,
            title,
            body,
            image: linkOf(message.image),
            // A button that opens nothing is worse than none
            actionLabel: (actionUrl && localized(message.actionLabel)) || null,
            actionUrl,
            style:
              style === 'popup' || style === 'fullscreen' ? style : 'banner',
            priority: priority === 'high' ? 'high' : 'normal',
            dismissible: canDismiss(message),
          },
        ]
      })
      return [
        ...shown.filter(({ priority }) => priority === 'high'),
        ...shown.filter(({ priority }) => priority !== 'high'),
      ]
    },
    dismiss(id) {
      const message = messages().find((item) => textOf(item.id) === id)
      if (!message || !canDismiss(message)) return
      hiddenThisRun.add(id)
      dismissed = Object.fromEntries(
        Object.entries({ ...dismissed, [id]: now() })
          .sort(([, a], [, b]) => b - a)
          .slice(0, MAX_DISMISSED)
      )
      void writeItem(dismissedKey, dismissed)
      notify()
    },
    settings() {
      const values: Record<string, DolSetting> = {}
      const stored = layered<Fields>('remote-config', 'system')
      for (const [key, value] of Object.entries(stored)) {
        if (
          typeof value === 'string' ||
          typeof value === 'number' ||
          typeof value === 'boolean'
        ) {
          values[key] = value
        }
      }
      return values
    },
  }
}
