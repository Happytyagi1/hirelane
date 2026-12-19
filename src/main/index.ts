import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, nativeTheme, Notification, session, shell } from 'electron'
import type { ApiEvents } from '@shared/api'
import { BrowserController } from './browser/controller'
import { EmailSync } from './email-sync'
import { Engine } from './engine'
import { registerApi } from './ipc'
import { Fetcher } from './jobs/fetcher'
import { JobFinder } from './jobs/finder'
import { Logs } from './logs'
import { ProfileStore } from './profile'
import { SettingsStore } from './settings'
import { Store } from './store'

// Tests run against a throwaway folder.
if (process.env['HIRELANE_DATA_DIR']) app.setPath('userData', process.env['HIRELANE_DATA_DIR'])
app.setAppUserModelId('com.happytyagi.hirelane')

const BAR = { light: { color: '#00000000', symbolColor: '#1c2b2a' }, dark: { color: '#00000000', symbolColor: '#e6edec' } }
const bar = () => ({ ...(nativeTheme.shouldUseDarkColors ? BAR.dark : BAR.light), height: 40 })

let window: BrowserWindow | null = null

function emit<K extends keyof ApiEvents>(event: K, payload: ApiEvents[K]): void {
  if (window && !window.isDestroyed()) window.webContents.send(`event:${event}`, payload)
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 640, show: false,
    title: 'Hirelane', titleBarStyle: 'hidden', titleBarOverlay: bar(),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#15191a' : '#ffffff',
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), sandbox: true, contextIsolation: true }
  })
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  nativeTheme.on('updated', () => { if (!win.isDestroyed()) win.setTitleBarOverlay(bar()) })
  return win
}

function attention(title: string, needsKeyboard: boolean): void {
  if (!window) return
  // Otherwise number keys and Enter would go to the job page instead of the question.
  if (needsKeyboard) window.webContents.focus()
  if (window.isFocused()) return
  window.flashFrame(true)
  const note = new Notification({ title: 'Hirelane needs you', body: title })
  note.on('click', () => { window?.show(); window?.focus() })
  note.show()
}

async function start(): Promise<void> {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, allow) => allow(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  const userData = app.getPath('userData')
  const documentsDir = join(userData, 'documents')
  mkdirSync(documentsDir, { recursive: true })

  const logs = new Logs(join(userData, 'logs'))
  logs.app.write(`Hirelane ${app.getVersion()} started`)
  process.on('uncaughtExceptionMonitor', (err) => logs.app.write('Crash', err.stack ?? String(err)))

  const settings = new SettingsStore(() => store)
  const store: Store = new Store(join(userData, 'hirelane.sqlite'), () => settings.get().noResponseDays)
  settings.load()
  store.recoverInterrupted()
  const profile = new ProfileStore(store)
  // Replies arrive at the address used to apply.
  if (!settings.get().emailAddress && profile.get().email) settings.save({ emailAddress: profile.get().email })
  nativeTheme.themeSource = settings.get().theme

  window = createWindow()
  window.on('focus', () => window?.flashFrame(false))

  const pushApplications = () => emit('applications', store.applications())
  const email = new EmailSync(store, settings, {
    onState: (state) => emit('email', state),
    onUpdates: () => { emit('updates', store.updates()); pushApplications() },
    onChecked: (result) => logs.app.write(result.ok ? 'Email checked' : 'Email check failed', `${result.newUpdates} new. ${result.message}`)
  })
  const browser = new BrowserController(window, (state) => {
    engine.browserState = state
    engine.push()
  })
  const engine: Engine = new Engine({
    store, settings, documentsDir, logs, version: app.getVersion(),
    browser: () => browser,
    profile: () => profile.get(),
    emailConfig: () => email.config(),
    onRun: (state) => emit('run', state),
    onActivity: (entry) => emit('activity', entry),
    onApplications: pushApplications,
    onAttention: attention
  })

  // Tests answer for the job sites themselves.
  const testSites = process.env['HIRELANE_JOB_SITES']
  const jobs = new JobFinder(store, () => profile.get(), new Fetcher(testSites), logs, testSites ? 0 : undefined)

  registerApi({ window, store, settings, profile, engine, browser, email, logs, jobs, documentsDir, pushApplications })

  app.on('before-quit', () => {
    engine.shutdown()
    email.stop()
  })
  app.on('will-quit', () => store.close())

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl && !app.isPackaged) await window.loadURL(devUrl)
  else await window.loadFile(join(import.meta.dirname, '../renderer/index.html'))

  email.start()
  engine.kick()
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.on('window-all-closed', () => app.quit())
  void app.whenReady().then(start).catch((err) => {
    console.error(err)
    app.exit(1)
  })
}
