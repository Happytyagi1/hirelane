import type { ApiEvents, HirelaneBridge } from '@shared/api'
import type { ActivityKind, Application, RunState, Settings } from '@shared/types'
import * as data from './mockData'
import { drawFakePage } from './mockPage'

type Handlers = { [K in keyof ApiEvents]: Set<(payload: ApiEvents[K]) => void> }

/**
 * An in-memory stand-in for the main process, for running the UI in a browser.
 * ?state= empty | running | question | one | handoff | review | updates (default: idle with data)
 */
export function installMock(): void {
  const params = new URLSearchParams(location.search)
  const state = params.get('state') ?? ''
  const empty = state === 'empty'
  const requestKind = state as keyof typeof data.requests
  const live = state === 'running' || state in data.requests

  let applications: Application[] = empty ? [] : data.applications(live, state in data.requests)
  let updates = empty ? [] : data.updates()
  let answers = empty ? [] : data.answers()
  let logins = empty ? [] : data.logins()
  let profile = data.profile()
  const activity = empty ? [] : data.activity()
  let email = { connected: !empty, syncing: false, lastSyncAt: empty ? null : data.ago(0.1), error: null as string | null }
  let settings: Settings = {
    model: 'claude-opus-5-5', hasApiKey: !empty, hasClaudeKey: !empty, hasGeminiKey: false, extraKeys: [], reviewBeforeSubmit: false, noResponseDays: 14,
    emailAddress: empty ? '' : 'alex.rivera@example.com', imapHost: 'imap.gmail.com', imapPort: 993,
    hasEmailPassword: !empty, emailSyncMinutes: 15, theme: (params.get('theme') as Settings['theme']) ?? 'system'
  }
  let run: RunState = {
    activeApplicationId: live ? 'a1' : null,
    paused: false,
    holdReason: null,
    request: data.requests[requestKind] ?? null,
    browser: { url: live ? 'https://jobs.northwind.example/apply/8841' : '', title: 'Apply', loading: state === 'running', canGoBack: live, canGoForward: false },
    costUsd: live ? 0.14 : 0,
    lanes: []
  }
  const withLane = (r: RunState): RunState => {
    const { lanes: _, ...fields } = r
    return { ...r, lanes: [{ ...fields, id: 'main', name: 'Key 1', model: settings.model }] }
  }
  run = withLane(run)

  const handlers: Handlers = { applications: new Set(), activity: new Set(), run: new Set(), updates: new Set(), email: new Set() }
  const emit = <K extends keyof ApiEvents>(event: K, payload: ApiEvents[K]) => handlers[event].forEach((h) => h(payload))
  const setRun = (patch: Partial<RunState>) => emit('run', (run = withLane({ ...run, ...patch })))
  const setEmail = (patch: Partial<typeof email>) => emit('email', (email = { ...email, ...patch }))
  const setApps = (next: Application[]) => emit('applications', (applications = next))
  const patchApp = (id: string, patch: Partial<Application>) =>
    setApps(applications.map((a) => (a.id === id ? { ...a, ...patch, updatedAt: new Date().toISOString() } : a)))
  const log = (kind: ActivityKind, text: string) => {
    const entry = { id: activity.length + 1, applicationId: run.activeApplicationId ?? 'a1', at: new Date().toISOString(), kind, text }
    activity.push(entry)
    emit('activity', entry)
  }
  const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms))

  const bridge: HirelaneBridge = {
    on(event, handler) {
      handlers[event].add(handler)
      return () => handlers[event].delete(handler)
    },
    listApplications: async () => applications,
    async addLinks(text) {
      await wait()
      const added: Application[] = []
      const skipped: { url: string; reason: string; existingId?: string }[] = []
      for (const url of text.split(/\s+/).filter(Boolean)) {
        const existing = applications.find((a) => a.url === url)
        if (!/^https?:\/\//.test(url)) skipped.push({ url, reason: 'Not a link' })
        else if (existing) skipped.push({ url, reason: 'Already added', existingId: existing.id })
        else added.push(data.newApplication(url, `n${applications.length + added.length}`))
      }
      if (added[0] && !run.activeApplicationId) added[0].status = 'running'
      setApps([...applications, ...added])
      if (added[0]?.status === 'running') setRun({ activeApplicationId: added[0].id, browser: { ...run.browser, url: added[0].url, loading: true } })
      return { added, skipped }
    },
    retryApplication: async (id) => patchApp(id, { status: 'queued', statusNote: '' }),
    setApplicationStatus: async (id, status) => patchApp(id, { status, appliedAt: applications.find((a) => a.id === id)?.appliedAt ?? new Date().toISOString() }),
    deleteApplication: async (id) => setApps(applications.filter((a) => a.id !== id)),
    openDocument: async () => {},
    downloadDocument: async () => 'C:\\Users\\Alex\\Downloads\\Alex Rivera Resume.pdf',
    listActivity: async (id) => activity.filter((e) => e.applicationId === id),
    getRunState: async () => run,
    pauseRun: async () => setRun({ paused: true }),
    resumeRun: async () => setRun({ paused: false }),
    async stopRun() {
      const id = run.activeApplicationId
      setRun({ activeApplicationId: null, request: null, paused: false })
      if (id) patchApp(id, { status: 'paused', statusNote: 'Stopped by you' })
    },
    async respond(response) {
      console.info('respond', JSON.stringify(response))
      await wait(250)
      if (response.action === 'cancel') return bridge.stopRun()
      setRun({ request: null })
      patchApp(run.activeApplicationId ?? '', { status: 'running', statusNote: 'Filling in the form' })
      log('answer', 'Got your answer')
    },
    setBrowserBounds: async (bounds) => {
      console.info('bounds', JSON.stringify(bounds))
      drawFakePage(bounds)
    },
    browserNavigate: async () => {},
    listUpdates: async () => updates,
    markUpdateRead: async (id) => emit('updates', (updates = updates.map((u) => (u.id === id ? { ...u, read: true } : u)))),
    async syncEmail() {
      setEmail({ syncing: true })
      await wait(900)
      setEmail({ syncing: false, lastSyncAt: new Date().toISOString() })
      return { ok: true, newUpdates: 0, message: 'No new replies' }
    },
    getEmailState: async () => email,
    getProfile: async () => profile,
    saveProfile: async (next) => { profile = next },
    previewResume: async () => {},
    async findJobs() {
      await wait(700)
      const jobs = empty ? [] : data.foundJobs.map((j) => ({ ...j, applicationId: applications.find((a) => a.url === j.url)?.id ?? null }))
      return { jobs, at: new Date().toISOString(), failed: [] }
    },
    hideJob: async () => {},
    async findCompanyPage(company, title) {
      await wait(500)
      return { url: 'https://jobs.example/company/1', title, company, location: 'Toronto, ON' }
    },
    getSettings: async () => settings,
    async saveSettings({ apiKey, emailPassword, ...patch }) {
      settings = { ...settings, ...patch }
      if (apiKey !== undefined) settings.hasApiKey = !!apiKey
      if (emailPassword !== undefined) settings.hasEmailPassword = !!emailPassword
      return settings
    },
    testClaude: async () => { await wait(500); return { ok: true, message: 'Claude is working.' } },
    testEmail: async () => { await wait(500); return { ok: false, message: 'Gmail did not accept the password.' } },
    listAnswers: async () => answers,
    async saveAnswer({ id, question, answer }) {
      const entry = { id: id ?? `s${Date.now()}`, question, answer, updatedAt: new Date().toISOString() }
      answers = id ? answers.map((a) => (a.id === id ? entry : a)) : [...answers, entry]
    },
    deleteAnswer: async (id) => { answers = answers.filter((a) => a.id !== id) },
    listLogins: async () => logins,
    copyLoginPassword: async () => {},
    deleteLogin: async (host) => { logins = logins.filter((l) => l.host !== host) },
    openExternal: async (url) => { console.info('openExternal', url) }
  }
  window.hirelane = bridge

  if (state === 'running') {
    const steps: [ActivityKind, string][] = [['fill', 'Filled in LinkedIn profile'], ['click', 'Opened the next step'], ['fill', 'Filled in education']]
    steps.forEach(([kind, text], index) => setTimeout(() => log(kind, text), 2500 * (index + 1)))
  }
}
