/**
 * Code people copy into their app, with the address of the open environment in it. It
 * is written to be pasted as it is, so its comments are in Vietnamese like the page.
 */

export const SAMPLE_IDS = [
  'expo',
  'web',
  'electron',
  'swift',
  'kotlin',
] as const

export type SampleId = (typeof SAMPLE_IDS)[number]

export interface SampleFile {
  /** Where it goes in the app */
  label: string
  code: string
}

export interface Sample {
  id: SampleId
  label: string
  /** What to know before pasting it */
  notes: string[]
  files: SampleFile[]
}

const ADDRESS = '__ADDRESS__'
const ORIGIN = '__ORIGIN__'

const EXPO = `import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Application from 'expo-application'
import { randomUUID } from 'expo-crypto'
import { getLocales } from 'expo-localization'
import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import {
  AppState,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { createDolConfig } from './dol-config'
import type { DolConfig } from './dol-config'

const INSTALL_ID = 'dol-install-id'
const REFRESH_MS = 5 * 60 * 1000

/** Mã ngẫu nhiên của lần cài này, dùng để mở dần tính năng theo phần trăm */
async function readInstallId(): Promise<string> {
  const saved = await AsyncStorage.getItem(INSTALL_ID)
  if (saved) return saved
  const created = randomUUID()
  await AsyncStorage.setItem(INSTALL_ID, created)
  return created
}

let opened: Promise<DolConfig> | null = null

/** Cả app dùng chung một bản */
function openDolConfig(): Promise<DolConfig> {
  opened ??= readInstallId()
    .catch(() => randomUUID())
    .then((installId) =>
      createDolConfig({
        url: '${ADDRESS}',
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
        version: Application.nativeApplicationVersion ?? '',
        build: Application.nativeBuildVersion ?? undefined,
        installId,
        // App có chọn ngôn ngữ riêng thì trả về ngôn ngữ đó
        language: () => getLocales()[0]?.languageCode ?? 'vi',
        storage: AsyncStorage,
      })
    )
  return opened
}

/** Mỗi lần có thay đổi là một bản mới, nên React luôn vẽ lại đúng */
const readState = (config: DolConfig) => ({
  maintenance: config.maintenance(),
  update: config.update(),
  announcements: config.announcements(),
  settings: config.settings(),
  isEnabled: (flag: string, fallback?: boolean) =>
    config.isEnabled(flag, fallback),
  dismiss: (id: string) => config.dismiss(id),
  refresh: () => config.refresh(),
})

type DolState = ReturnType<typeof readState>

const DolContext = createContext<DolState | null>(null)

/** null khi chưa đọc xong lần đầu: cứ để app chạy bình thường */
export const useDol = (): DolState | null => useContext(DolContext)

/** Đọc lúc mở app, lúc quay lại app và mỗi 5 phút khi app đang mở */
function useDolState(): DolState | null {
  const [state, setState] = useState<DolState | null>(null)

  useEffect(() => {
    let isMounted = true
    let unsubscribe: (() => void) | undefined
    const refresh = () =>
      void openDolConfig().then((config) => config.refresh())

    void openDolConfig().then((config) => {
      if (!isMounted) return
      unsubscribe = config.subscribe(() => setState(readState(config)))
      void config.load()
    })
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') refresh()
    })
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') refresh()
    }, REFRESH_MS)

    return () => {
      isMounted = false
      unsubscribe?.()
      appState.remove()
      clearInterval(timer)
    }
  }, [])

  return state
}

interface DolGateProps {
  /** Đang có việc không được ngắt, như đang truyền tệp: chưa che màn hình */
  busy?: boolean
  children: ReactNode
}

/** Đặt quanh cả app. Che màn hình khi bảo trì hoặc khi bắt buộc cập nhật */
export function DolGate({ busy = false, children }: DolGateProps) {
  const state = useDolState()
  const isDown = state?.maintenance.active ?? false
  const mustUpdate = state?.update.kind === 'required'
  const storeUrl = state?.update.storeUrl

  return (
    <DolContext.Provider value={state}>
      <View style={styles.fill}>
        {children}
        {state && !busy && (isDown || mustUpdate) && (
          <View style={styles.cover} accessibilityViewIsModal>
            <Text style={styles.title}>
              {isDown
                ? state.maintenance.title || 'Đang bảo trì'
                : 'Cần cập nhật'}
            </Text>
            <Text style={styles.message}>
              {isDown ? state.maintenance.message : state.update.message}
            </Text>
            {isDown ? (
              <Pressable
                accessibilityRole='button'
                onPress={() => void state.refresh()}
              >
                <Text style={styles.action}>Thử lại</Text>
              </Pressable>
            ) : (
              storeUrl && (
                <Pressable
                  accessibilityRole='button'
                  onPress={() =>
                    void Linking.openURL(storeUrl).catch(() => undefined)
                  }
                >
                  <Text style={styles.action}>Cập nhật</Text>
                </Pressable>
              )
            )}
          </View>
        )}
      </View>
    </DolContext.Provider>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  cover: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 32,
    backgroundColor: '#ffffff',
  },
  title: { fontSize: 20, fontWeight: '600', textAlign: 'center' },
  message: { fontSize: 15, lineHeight: 22, textAlign: 'center' },
  action: { padding: 12, fontSize: 16, fontWeight: '600', color: '#0077cc' },
})
`

const EXPO_USE = `// app/_layout.tsx
export default function RootLayout() {
  const isTransferring = false // thay bằng trạng thái truyền tệp của app
  return (
    <DolGate busy={isTransferring}>
      <Stack />
    </DolGate>
  )
}

// Trong một màn hình bất kỳ
const dol = useDol()
const hasNewPlayer = dol?.isEnabled('new-player') ?? false
`

const WEB = `'use client'

import { useEffect, useState } from 'react'
import { createDolConfig } from './dol-config'
import type { DolConfig } from './dol-config'

const INSTALL_ID = 'dol-install-id'
const REFRESH_MS = 5 * 60 * 1000

/** Mã ngẫu nhiên của trình duyệt này, dùng để mở dần tính năng theo phần trăm */
function readInstallId(): string {
  const created = crypto.randomUUID()
  try {
    const saved = localStorage.getItem(INSTALL_ID)
    if (saved) return saved
    localStorage.setItem(INSTALL_ID, created)
  } catch {
    // Trình duyệt chặn lưu trữ: mã này chỉ dùng cho lần mở này
  }
  return created
}

let opened: DolConfig | null = null

/** Cả trang dùng chung một bản. Chỉ gọi trong trình duyệt */
function openDolConfig(): DolConfig {
  opened ??= createDolConfig({
    url: '${ADDRESS}',
    platform: 'web',
    version: '1.0.0',
    installId: readInstallId(),
    language: () => document.documentElement.lang,
    storage: {
      getItem: (key) => localStorage.getItem(key),
      setItem: (key, value) => localStorage.setItem(key, value),
    },
  })
  return opened
}

/** Mỗi lần có thay đổi là một bản mới, nên React luôn vẽ lại đúng */
const readState = (config: DolConfig) => ({
  maintenance: config.maintenance(),
  announcements: config.announcements(),
  settings: config.settings(),
  isEnabled: (flag: string, fallback?: boolean) =>
    config.isEnabled(flag, fallback),
  dismiss: (id: string) => config.dismiss(id),
})

type DolState = ReturnType<typeof readState>

/** null khi chưa đọc xong lần đầu: cứ để trang chạy bình thường */
export function useDol(): DolState | null {
  const [state, setState] = useState<DolState | null>(null)

  useEffect(() => {
    const config = openDolConfig()
    const unsubscribe = config.subscribe(() => setState(readState(config)))
    const refresh = () => {
      if (document.visibilityState === 'visible') void config.refresh()
    }
    void config.load()
    document.addEventListener('visibilitychange', refresh)
    const timer = setInterval(refresh, REFRESH_MS)
    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', refresh)
      clearInterval(timer)
    }
  }, [])

  return state
}
`

const ELECTRON_MAIN = `import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, net, shell } from 'electron'
import { createDolConfig } from './dol-config'
import type {
  DolAnnouncement,
  DolMaintenance,
  DolUpdate,
} from './dol-config'

/** Những gì cửa sổ cần để vẽ */
export interface DolSnapshot {
  maintenance: DolMaintenance
  update: DolUpdate
  announcements: DolAnnouncement[]
  flags: Record<string, boolean>
}

const INSTALL_ID = 'dol-install-id'
const REFRESH_MS = 5 * 60 * 1000

const storePath = () => join(app.getPath('userData'), 'dol-config.json')

function readStore(): Record<string, string> {
  try {
    return JSON.parse(readFileSync(storePath(), 'utf8')) as Record<
      string,
      string
    >
  } catch {
    return {}
  }
}

/** Tiến trình chính không có localStorage, nên giữ trong một tệp nhỏ */
const storage = {
  getItem: (key: string) => readStore()[key] ?? null,
  setItem: (key: string, value: string) =>
    writeFileSync(
      storePath(),
      JSON.stringify({ ...readStore(), [key]: value })
    ),
}

/** Mã ngẫu nhiên của lần cài này, dùng để mở dần tính năng theo phần trăm */
function readInstallId(): string {
  const saved = storage.getItem(INSTALL_ID)
  if (saved) return saved
  const created = randomUUID()
  try {
    storage.setItem(INSTALL_ID, created)
  } catch {
    // Không ghi được thì mã này chỉ dùng cho lần chạy này
  }
  return created
}

/** Gọi một lần, sau app.whenReady() */
export function startDolConfig(): void {
  const dol = createDolConfig({
    url: '${ADDRESS}',
    platform: process.platform === 'darwin' ? 'macos' : 'windows',
    version: app.getVersion(),
    installId: readInstallId(),
    language: () => app.getLocale(),
    storage,
    fetch: (url, init) => net.fetch(url, init),
  })
  const snapshot = (): DolSnapshot => ({
    maintenance: dol.maintenance(),
    update: dol.update(),
    announcements: dol.announcements(),
    flags: { 'new-player': dol.isEnabled('new-player') },
  })

  dol.subscribe(() => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send('dol:changed', snapshot())
    }
  })
  ipcMain.handle('dol:read', snapshot)
  ipcMain.handle('dol:dismiss', (_event, id: unknown) => {
    if (typeof id === 'string') dol.dismiss(id)
  })
  // Cửa sổ chỉ xin mở, địa chỉ luôn lấy ở đây
  ipcMain.handle('dol:open-store', async () => {
    const { storeUrl } = dol.update()
    if (storeUrl?.startsWith('https://')) await shell.openExternal(storeUrl)
  })

  void dol.load()
  const timer = setInterval(() => void dol.refresh(), REFRESH_MS)
  app.on('will-quit', () => clearInterval(timer))
}
`

const ELECTRON_PRELOAD = `import { contextBridge, ipcRenderer } from 'electron'
import type { IpcRendererEvent } from 'electron'
import type { DolSnapshot } from '../main/dol'

const api = {
  read: (): Promise<DolSnapshot> => ipcRenderer.invoke('dol:read'),
  dismiss: (id: string): Promise<void> => ipcRenderer.invoke('dol:dismiss', id),
  openStore: (): Promise<void> => ipcRenderer.invoke('dol:open-store'),
  /** Trả về hàm để ngừng nghe */
  onChange: (listener: (next: DolSnapshot) => void) => {
    const handle = (_event: IpcRendererEvent, next: DolSnapshot) =>
      listener(next)
    ipcRenderer.on('dol:changed', handle)
    return () => {
      ipcRenderer.removeListener('dol:changed', handle)
    }
  },
}

export type DolBridge = typeof api

contextBridge.exposeInMainWorld('dol', api)
`

const ELECTRON_RENDERER = `import { useEffect, useState } from 'react'
import type { DolSnapshot } from '../main/dol'
import type { DolBridge } from '../preload/dol'

declare global {
  interface Window {
    dol: DolBridge
  }
}

/** null khi chưa đọc xong lần đầu: cứ để app chạy bình thường */
export function useDol(): DolSnapshot | null {
  const [state, setState] = useState<DolSnapshot | null>(null)

  useEffect(() => {
    let isMounted = true
    const stop = window.dol.onChange(setState)
    void window.dol.read().then((next) => {
      if (isMounted) setState(next)
    })
    return () => {
      isMounted = false
      stop()
    }
  }, [])

  return state
}
`

const SWIFT = `import Foundation

struct DolStatus {
  var isDown = false
  var mustUpdate = false
  var message = ""
  var storeURL: URL?
}

enum DolConfig {
  static let address = URL(string: "${ADDRESS}")!

  /// Mất mạng hay tệp hỏng thì trả về trạng thái trống: app chạy bình thường
  static func load(platform: String = "ios") async -> DolStatus {
    var status = DolStatus()
    let request = URLRequest(url: address, timeoutInterval: 8)
    guard
      let (data, _) = try? await URLSession.shared.data(for: request),
      let json = try? JSONSerialization.jsonObject(with: data),
      let file = json as? [String: Any], file["format"] as? Int == 1,
      let documents = file["documents"] as? [String: Any],
      let control = documents["app-control"] as? [String: Any]
    else { return status }

    let update = values(control["update"], platform)
    let installed =
      Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
    if let minimum = update["minVersion"] as? String,
      isOlder(installed, than: minimum)
    {
      status.mustUpdate = true
      status.message = update["messageVi"] as? String ?? ""
      status.storeURL = (update["storeUrl"] as? String).flatMap(URL.init(string:))
    }

    let maintenance = values(control["maintenance"], platform)
    if maintenance["enabled"] as? Bool == true,
      isNow(from: maintenance["startsAt"], to: maintenance["endsAt"])
    {
      status.isDown = true
      status.message = maintenance["messageVi"] as? String ?? ""
    }
    return status
  }

  /// Giá trị chung, rồi tới giá trị riêng của hệ điều hành
  private static func values(_ document: Any?, _ platform: String) -> [String: Any] {
    let value = (document as? [String: Any])?["value"] as? [String: Any]
    let base = value?["base"] as? [String: Any] ?? [:]
    let own = (value?["overrides"] as? [String: Any])?[platform] as? [String: Any]
    return base.merging(own ?? [:]) { _, own in own }
  }

  private static func isNow(from start: Any?, to end: Any?) -> Bool {
    if let start = date(start), Date() < start { return false }
    if let end = date(end), Date() >= end { return false }
    return true
  }

  private static func date(_ value: Any?) -> Date? {
    guard let text = value as? String else { return nil }
    let format = ISO8601DateFormatter()
    if let date = format.date(from: text) { return date }
    format.formatOptions.insert(.withFractionalSeconds)
    return format.date(from: text)
  }

  /// 1.9 cũ hơn 1.10, và 1.2 bằng 1.2.0
  private static func isOlder(_ version: String, than minimum: String) -> Bool {
    let mine = version.split(separator: ".").map { Int($0) ?? 0 }
    let wanted = minimum.split(separator: ".").map { Int($0) ?? 0 }
    guard !mine.isEmpty else { return false }
    for index in 0..<max(mine.count, wanted.count) {
      let left = index < mine.count ? mine[index] : 0
      let right = index < wanted.count ? wanted[index] : 0
      if left != right { return left < right }
    }
    return false
  }
}
`

const KOTLIN = `import java.net.HttpURLConnection
import java.net.URL
import java.time.OffsetDateTime
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

data class DolStatus(
  val isDown: Boolean = false,
  val mustUpdate: Boolean = false,
  val message: String = "",
  val storeUrl: String? = null,
)

object DolConfig {
  private const val ADDRESS =
    "${ADDRESS}"

  /** Mất mạng hay tệp hỏng thì trả về trạng thái trống: app chạy bình thường */
  suspend fun load(versionName: String): DolStatus =
    withContext(Dispatchers.IO) {
      runCatching { read(versionName) }.getOrDefault(DolStatus())
    }

  private fun read(versionName: String): DolStatus {
    val connection = URL(ADDRESS).openConnection() as HttpURLConnection
    connection.connectTimeout = 8_000
    connection.readTimeout = 8_000
    val text = try {
      connection.inputStream.bufferedReader().use { it.readText() }
    } finally {
      connection.disconnect()
    }
    val file = JSONObject(text)
    if (file.optInt("format") != 1) return DolStatus()
    val control = file.getJSONObject("documents").optJSONObject("app-control")

    val maintenance = values(control, "maintenance")
    if (maintenance["enabled"] == true && isNow(maintenance)) {
      return DolStatus(isDown = true, message = text(maintenance, "messageVi"))
    }
    val update = values(control, "update")
    if (isOlder(versionName, text(update, "minVersion"))) {
      return DolStatus(
        mustUpdate = true,
        message = text(update, "messageVi"),
        storeUrl = text(update, "storeUrl").ifEmpty { null },
      )
    }
    return DolStatus()
  }

  /** Giá trị chung, rồi tới giá trị riêng của Android */
  private fun values(control: JSONObject?, key: String): Map<String, Any> {
    val value = control?.optJSONObject(key)?.optJSONObject("value")
    val own = value?.optJSONObject("overrides")?.optJSONObject("android")
    return listOfNotNull(value?.optJSONObject("base"), own)
      .flatMap { layer -> layer.keys().asSequence().map { it to layer.get(it) } }
      .toMap()
  }

  private fun text(values: Map<String, Any>, key: String): String =
    (values[key] as? String).orEmpty()

  private fun isNow(values: Map<String, Any>): Boolean {
    val now = OffsetDateTime.now()
    val start = text(values, "startsAt")
    val end = text(values, "endsAt")
    return (start.isEmpty() || !now.isBefore(OffsetDateTime.parse(start))) &&
      (end.isEmpty() || now.isBefore(OffsetDateTime.parse(end)))
  }

  /** 1.9 cũ hơn 1.10, và 1.2 bằng 1.2.0 */
  private fun isOlder(version: String, minimum: String): Boolean {
    if (version.isEmpty() || minimum.isEmpty()) return false
    val mine = version.split(".").map { it.toIntOrNull() ?: 0 }
    val wanted = minimum.split(".").map { it.toIntOrNull() ?: 0 }
    for (index in 0 until maxOf(mine.size, wanted.size)) {
      val left = mine.getOrElse(index) { 0 }
      val right = wanted.getOrElse(index) { 0 }
      if (left != right) return left < right
    }
    return false
  }
}
`

const SAMPLES: Sample[] = [
  {
    id: 'expo',
    label: 'Expo / React Native',
    notes: [
      'Cần bốn gói: npx expo install @react-native-async-storage/async-storage expo-application expo-crypto expo-localization. App chưa có gói nào trong số này thì phải build lại bản native.',
      'Màn hình chỉ bị che khi busy là false, nên việc đang chạy không bị ngắt.',
    ],
    files: [
      { label: 'src/lib/dol.tsx', code: EXPO },
      { label: 'Cách dùng', code: EXPO_USE },
    ],
  },
  {
    id: 'web',
    label: 'Web / Next.js',
    notes: [
      `Website có Content-Security-Policy thì thêm ${ORIGIN} vào connect-src.`,
      'Trang dựng ở máy chủ có thể đọc thẳng địa chỉ trên bằng fetch với next: { revalidate: 60 }.',
    ],
    files: [{ label: 'src/lib/use-dol.ts', code: WEB }],
  },
  {
    id: 'electron',
    label: 'Electron',
    notes: [
      'Chỉ tiến trình chính gọi mạng, rồi gửi kết quả cho cửa sổ qua IPC. Cửa sổ giữ nguyên connect-src none.',
      'Đặt dol-config.ts cạnh src/main/dol.ts.',
    ],
    files: [
      { label: 'src/main/dol.ts', code: ELECTRON_MAIN },
      { label: 'src/preload/dol.ts', code: ELECTRON_PRELOAD },
      { label: 'src/renderer/use-dol.ts', code: ELECTRON_RENDERER },
    ],
  },
  {
    id: 'swift',
    label: 'Swift',
    notes: [
      'Bản ngắn cho bảo trì và bắt buộc cập nhật, không cần dol-config.ts. Nó chỉ làm theo câu trả lời vừa tải được, nên mất mạng thì app chạy bình thường.',
      'App cho macOS thì gọi load(platform: "macos").',
    ],
    files: [{ label: 'DolConfig.swift', code: SWIFT }],
  },
  {
    id: 'kotlin',
    label: 'Kotlin',
    notes: [
      'Bản ngắn cho bảo trì và bắt buộc cập nhật, không cần dol-config.ts. Nó chỉ làm theo câu trả lời vừa tải được, nên mất mạng thì app chạy bình thường.',
      'Cần quyền INTERNET và Android 8 trở lên. Gọi DolConfig.load(BuildConfig.VERSION_NAME).',
    ],
    files: [{ label: 'DolConfig.kt', code: KOTLIN }],
  },
]

/** Every sample with this address in it */
export function samplesFor(address: string): Sample[] {
  const { origin } = new URL(address)
  const fill = (text: string) =>
    text.replaceAll(ADDRESS, address).replaceAll(ORIGIN, origin)
  return SAMPLES.map(({ notes, files, ...sample }) => ({
    ...sample,
    notes: notes.map(fill),
    files: files.map(({ label, code }) => ({ label, code: fill(code) })),
  }))
}
