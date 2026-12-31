import { copyFile, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { app, clipboard, dialog, ipcMain, nativeTheme, shell, type BrowserWindow } from 'electron'
import { API_METHODS, type AddLinksResult, type Api } from '@shared/api'
import { APPLIED_STATUSES, PENDING_STATUSES } from '@shared/types'
import { aiClient, providerName } from './ai'
import { explainClaudeError } from './claude'
import { baseResume, resumeToPdf } from './documents'
import type { EmailSync } from './email-sync'
import type { Engine } from './engine'
import type { ProfileStore } from './profile'
import { decrypt, type SettingsStore } from './settings'
import type { JobFinder } from './jobs/finder'
import type { Logs } from './logs'
import type { Store } from './store'

/** A copied password does not stay on the clipboard. */
const CLIPBOARD_MS = 60_000

interface Deps {
  window: BrowserWindow
  store: Store
  settings: SettingsStore
  profile: ProfileStore
  engine: Engine
  email: EmailSync
  documentsDir: string
  pushApplications(): void
  pushUpdates(): void
  logs: Logs
  jobs: JobFinder
}

/** LinkedIn needs a sign-in and does not allow automated tools, so its jobs are applied to on the company's site. */
export const isLinkedIn = (url: string): boolean => /(^|\.)(linkedin\.com|lnkd\.in)$/i.test(new URL(url).hostname)

/** Links can be pasted with text around them, so pull out anything that looks like one. */
export function extractLinks(text: string): { links: string[]; invalid: string[] } {
  const links = new Set<string>()
  const invalid: string[] = []
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const found = line.match(/https?:\/\/[^\s<>"']+/gi) ?? (/^[\w-]+(\.[\w-]+)+\/\S*$/.test(line) ? [`https://${line}`] : [])
    if (!found.length) invalid.push(line)
    for (const raw of found) {
      const link = raw.replace(/[),.;]+$/, '')
      if (URL.canParse(link)) links.add(link)
      else invalid.push(link)
    }
  }
  return { links: [...links], invalid }
}

export function registerApi(deps: Deps): void {
  const { window, store, settings, profile, engine, email, logs, jobs, documentsDir, pushApplications, pushUpdates } = deps

  const documentPath = (id: string, kind: 'resume' | 'cover'): string => {
    const item = store.application(id)
    const path = kind === 'resume' ? item?.resumePath : item?.coverLetterPath
    if (!path) throw new Error('That document does not exist.')
    return path
  }
  const open = async (path: string) => {
    const problem = await shell.openPath(path)
    if (problem) throw new Error(problem)
  }
  const assertIdle = (id: string) => {
    if (engine.isActive(id)) throw new Error('Stop this application first.')
  }

  const api: Api = {
    listApplications: async () => store.applications(),
    addLinks: async (text) => {
      const { links, invalid } = extractLinks(text)
      const result: AddLinksResult = { added: [], skipped: invalid.map((url) => ({ url, reason: 'Not a web link' })) }
      for (const url of links) {
        const existing = store.findByUrl(url)
        if (isLinkedIn(url)) result.skipped.push({ url, reason: 'LinkedIn link', linkedIn: true })
        else if (existing) result.skipped.push({ url, reason: 'Already tracked', existingId: existing.id })
        else result.added.push(store.addApplication(url))
      }
      logs.app.write('Links added', { added: result.added.map((a) => a.url), skipped: result.skipped })
      pushApplications()
      if (result.added.length) engine.start()
      return result
    },
    retryApplication: async (id) => {
      assertIdle(id)
      if (isLinkedIn(store.application(id)?.url ?? 'https://x/')) throw new Error('Hirelane cannot apply on LinkedIn. Paste the job link from the company\'s own site.')
      store.updateApplication(id, { status: 'queued', statusNote: 'Waiting to start' })
      pushApplications()
      // Retrying means "go", even if an earlier error held the queue.
      engine.resume()
    },
    setApplicationStatus: async (id, status) => {
      assertIdle(id)
      if (![...APPLIED_STATUSES, ...PENDING_STATUSES].includes(status)) throw new Error('Unknown status.')
      store.updateApplication(id, { status, statusNote: 'Set by you' })
      pushApplications()
    },
    deleteApplication: async (id) => {
      assertIdle(id)
      if (!store.application(id)) return
      store.deleteApplication(id)
      await rm(join(documentsDir, basename(id)), { recursive: true, force: true })
      pushApplications()
    },
    openDocument: async (id, kind) => open(documentPath(id, kind)),
    downloadDocument: async (id, kind) => {
      const from = documentPath(id, kind)
      const { filePath } = await dialog.showSaveDialog(window, {
        defaultPath: join(app.getPath('downloads'), basename(from)), filters: [{ name: 'PDF', extensions: ['pdf'] }]
      })
      if (!filePath) return null
      await copyFile(from, filePath)
      return filePath
    },
    listActivity: async (id) => store.activity(id),

    findJobs: async (refresh) => jobs.search(refresh),
    hideJob: async (url) => jobs.hide(url),
    findCompanyPage: async (company, title) => jobs.companyPage(company, title),

    getRunState: async () => engine.state(),
    pauseRun: async (lane) => engine.pause(lane),
    resumeRun: async (lane) => engine.resume(lane),
    stopRun: async (lane) => engine.stop(lane),
    respond: async (response) => engine.respond(response),

    setBrowserBounds: async (bounds, lane) => engine.show(bounds, lane),
    browserNavigate: async (action, lane) => engine.control(action, lane),

    listUpdates: async () => store.updates(),
    markUpdateRead: async (id) => {
      store.markUpdateRead(id)
      pushUpdates()
    },
    syncEmail: async () => email.sync(),
    getEmailState: async () => email.state(),

    getProfile: async () => profile.get(),
    saveProfile: async (next) => profile.save(next),
    previewResume: async () => {
      const path = join(documentsDir, 'Resume_preview.pdf')
      await resumeToPdf(baseResume(profile.get()), path)
      await open(path)
    },
    getSettings: async () => settings.get(),
    saveSettings: async (patch) => {
      const saved = settings.save(patch)
      nativeTheme.themeSource = saved.theme
      if (['emailAddress', 'emailPassword', 'imapHost', 'imapPort', 'emailSyncMinutes'].some((k) => k in patch)) email.start()
      if ('noResponseDays' in patch) pushApplications()
      if (['addKey', 'removeKey', 'model', 'apiKey', 'geminiKey'].some((k) => k in patch)) engine.sync()
      return saved
    },
    testClaude: async () => {
      const apiKey = settings.aiKey()
      const { model: id } = settings.get()
      if (!apiKey) return { ok: false, message: `Add your ${providerName(id)} API key first.` }
      try {
        const model = await aiClient(id, apiKey).models.retrieve(id)
        return { ok: true, message: `Connected. Using ${model.display_name}.` }
      } catch (err) {
        return { ok: false, message: explainClaudeError(err, providerName(id)) }
      }
    },
    testEmail: async () => email.test(),
    listAnswers: async () => store.answers(),
    saveAnswer: async ({ id, question, answer }) => store.saveAnswer(question.trim(), answer.trim(), id),
    deleteAnswer: async (id) => store.deleteAnswer(id),
    listLogins: async () => store.logins(),
    copyLoginPassword: async (host) => {
      const secret = store.loginSecret(host)
      if (!secret) throw new Error('No password is saved for this site.')
      const password = decrypt(secret)
      await clipboard.writeText(password)
      const forget = async () => { if (await clipboard.readText() === password) await clipboard.writeText('') }
      setTimeout(() => void forget().catch(() => {}), CLIPBOARD_MS)
    },
    deleteLogin: async (host) => store.deleteLogin(host),
    openExternal: async (url) => {
      if (!/^https?:\/\//i.test(url)) throw new Error('Only web links can be opened.')
      await shell.openExternal(url)
    }
  }

  for (const name of API_METHODS) {
    ipcMain.handle(`api:${name}`, async (event, ...args: unknown[]) => {
      // Only our own UI may call this, never the job site in the live browser.
      if (event.sender !== window.webContents) return { error: 'Not allowed' }
      try {
        return { ok: await (api[name] as (...a: unknown[]) => Promise<unknown>)(...args) }
      } catch (err) {
        logs.app.write(`Request failed: ${name}`, err instanceof Error ? err.message : String(err))
        return { error: err instanceof Error ? err.message : String(err) }
      }
    })
  }
}
