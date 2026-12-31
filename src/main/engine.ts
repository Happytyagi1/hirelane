import { randomUUID } from 'node:crypto'
import Anthropic from '@anthropic-ai/sdk'
import type {
  ActivityEntry, ActivityKind, BrowserState, InputRequest, InputResponse, Profile, RunState
} from '@shared/types'
import { ApplicationRun } from './agent/runner'
import type { BrowserController } from './browser/controller'
import { aiClient, providerName } from './ai'
import { explainClaudeError } from './claude'
import { findVerificationCode, type EmailConfig } from './email'
import type { Logs } from './logs'
import { decrypt, encrypt, type SettingsStore } from './settings'
import type { Store } from './store'

class Stopped extends Error {
  constructor() { super('Stopped by you') }
}

export interface EngineDeps {
  store: Store
  settings: SettingsStore
  browser(): BrowserController
  profile(): Profile
  emailConfig(): EmailConfig | null
  documentsDir: string
  logs: Logs
  version: string
  onRun(state: RunState): void
  onActivity(entry: ActivityEntry): void
  onApplications(): void
  /** The user is needed; the window may be in the background. */
  onAttention(title: string, needsKeyboard: boolean): void
}

/** Works through the queue, one application at a time. */
export class Engine {
  browserState: BrowserState = { url: '', title: '', loading: false, canGoBack: false, canGoForward: false }

  private activeId: string | null = null
  private paused = false
  private holdReason: string | null = null
  private closing = false
  private cost = 0
  private request: InputRequest | null = null
  private answer: { resolve(r: InputResponse): void; reject(e: Error): void } | null = null
  private abort: AbortController | null = null
  private waiting: (() => void)[] = []

  constructor(private deps: EngineDeps) {}

  state(): RunState {
    return {
      activeApplicationId: this.activeId, paused: this.paused, holdReason: this.holdReason, request: this.request,
      browser: this.browserState, costUsd: this.cost
    }
  }

  push(): void {
    if (!this.closing) this.deps.onRun(this.state())
  }

  pause(): void {
    this.paused = true
    this.push()
  }

  resume(): void {
    this.paused = false
    this.holdReason = null
    this.release()
    this.push()
    this.kick()
  }

  /** Adding a link means "go", but never overrides a pause on the job being worked on. */
  start(): void {
    if (this.activeId) return
    this.resume()
  }

  stop(): void {
    // The pause belonged to this job. Left on, it would hold the rest of the queue.
    this.paused = false
    this.holdReason = null
    this.abort?.abort(new Stopped())
    this.answer?.reject(new Stopped())
    this.release()
  }

  shutdown(): void {
    this.closing = true
    this.stop()
  }

  respond(response: InputResponse): void {
    if (this.request?.id !== response.requestId) return
    if (response.action === 'cancel') this.stop()
    else this.answer?.resolve(response)
  }

  /** Start the next queued application if nothing is running. */
  kick(): void {
    if (this.activeId || this.paused || this.closing) return
    const next = this.deps.store.nextQueued()
    if (!next) return
    this.activeId = next.id
    void this.work(next.id)
      .catch((err) => console.error('Run failed:', err))
      .finally(() => {
        this.activeId = null
        this.abort = null
        if (this.closing) return
        this.push()
        this.deps.onApplications()
        this.kick()
      })
  }

  private release(): void {
    for (const go of this.waiting.splice(0)) go()
  }

  private async work(id: string): Promise<void> {
    const { deps } = this
    const { store, settings } = deps
    const abort = (this.abort = new AbortController())
    this.cost = 0
    const job = store.application(id)!
    const file = deps.logs.run(job.url)
    const startedAt = Date.now()
    const { model, reviewBeforeSubmit } = settings.get()
    file.write(`Hirelane ${deps.version}`, {
      job: job.url, model, reviewBeforeSubmit, submitPressedInEarlierRun: store.submitWasClicked(id)
    })
    const log = (kind: ActivityKind, text: string) => {
      file.write(`* ${kind}: ${text}`)
      if (!this.closing) deps.onActivity(store.addActivity(id, kind, text))
    }
    store.updateApplication(id, { status: 'running', statusNote: 'Applying now' })
    deps.onApplications()
    this.push()

    const apiKey = settings.aiKey()
    const who = providerName(model)
    file.hide(apiKey)
    try {
      if (!apiKey) throw new Error(`Add your ${who} API key in Settings, then retry.`)
      const run = new ApplicationRun(store.application(id)!, {
        client: aiClient(model, apiKey, 4),
        settings: settings.get(),
        profile: deps.profile(),
        browser: deps.browser(),
        documentsDir: deps.documentsDir,
        signal: abort.signal,
        changed: deps.onApplications,
        store, log, file, encrypt, decrypt,
        gate: () => this.gate(abort.signal),
        ask: (request) => this.ask(id, { ...request, id: randomUUID(), applicationId: id } as InputRequest, abort.signal),
        addCost: (usd) => {
          this.cost += usd
          file.write(`${who} cost $${usd.toFixed(4)}, $${this.cost.toFixed(4)} so far`)
          this.push()
        },
        emailCode: async (hint, since) => {
          const config = deps.emailConfig()
          return config ? findVerificationCode(config, hint, since, 90_000, abort.signal) : null
        }
      })
      const { result, note } = await run.run()
      const sent = result === 'submitted'
      store.updateApplication(id, { status: sent ? 'applied' : 'failed', statusNote: note })
      log(sent ? 'success' : 'error', sent ? 'Application sent' : note)
    } catch (err) {
      if (this.closing) return // recoverInterrupted() handles it at the next start
      const stopped = abort.signal.aborted
      const reason = stopped ? 'Stopped by you' : explainClaudeError(err, who)
      store.updateApplication(id, {
        status: stopped ? 'paused' : 'failed',
        statusNote: store.submitWasClicked(id) ? 'May already be sent. Check before retrying.' : reason
      })
      log(stopped ? 'info' : 'error', reason)
      if (!stopped) file.write('Error details', err instanceof Error ? err.stack ?? err.message : String(err))
      // A bad key or an outage would fail every other job too, so hold the queue.
      if (!stopped && (!apiKey || err instanceof Anthropic.APIError)) {
        this.paused = true
        this.holdReason = reason
      }
    } finally {
      const end = store.application(id)
      file.write('End of run', {
        status: this.closing ? 'the app was closed' : end?.status, note: end?.statusNote, company: end?.company, title: end?.title,
        submitPressed: store.submitWasClicked(id), seconds: Math.round((Date.now() - startedAt) / 1000), costUsd: Number(this.cost.toFixed(4))
      })
    }
  }

  private async gate(signal: AbortSignal): Promise<void> {
    while (this.paused && !signal.aborted) await new Promise<void>((resolve) => this.waiting.push(resolve))
    if (signal.aborted) throw new Stopped()
  }

  private async ask(id: string, request: InputRequest, signal: AbortSignal): Promise<InputResponse> {
    if (signal.aborted) throw new Stopped()
    const { store, onApplications, onAttention } = this.deps
    this.request = request
    store.updateApplication(id, {
      status: 'needs_input',
      statusNote: request.kind === 'review' ? 'Waiting for your review' : 'Waiting for your answer'
    })
    const answered = new Promise<InputResponse>((resolve, reject) => { this.answer = { resolve, reject } })
    onApplications()
    this.push()
    onAttention(request.title, request.kind !== 'handoff')
    try {
      const response = await answered
      store.updateApplication(id, { status: 'running', statusNote: 'Applying now' })
      return response
    } finally {
      this.request = null
      this.answer = null
      if (!this.closing) {
        onApplications()
        this.push()
      }
    }
  }
}
