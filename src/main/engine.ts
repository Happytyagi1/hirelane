import { randomUUID } from 'node:crypto'
import Anthropic from '@anthropic-ai/sdk'
import type {
  ActivityEntry, ActivityKind, BrowserState, InputRequest, InputResponse, LaneState, Profile, RunState
} from '@shared/types'
import type { Rect } from '@shared/api'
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
  /** A new live browser for a lane; `onState` hears its address and loading changes. */
  browser(onState: (state: BrowserState) => void): BrowserController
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

const BLANK: BrowserState = { url: '', title: '', loading: false, canGoBack: false, canGoForward: false }

/**
 * Works through the queue with one lane per API key, so several applications can run at once.
 * Each lane has its own browser, pause, question and cost.
 */
export class Engine {
  private lanes: Lane[] = []
  private closing = false
  private shown: { rect: Rect | null; lane: string } = { rect: null, lane: 'main' }

  constructor(private deps: EngineDeps) {
    this.sync(false)
  }

  /** Match the lanes to the saved keys: a new key starts a lane, a removed one ends its lane. */
  sync(go = true): void {
    const wanted = this.deps.settings.lanes()
    for (const lane of this.lanes) if (!wanted.some((w) => w.id === lane.id)) this.retire(lane)
    for (const w of wanted) {
      if (this.lanes.some((l) => l.id === w.id && !l.retired)) continue
      const lane: Lane = new Lane(this.deps, w.id, () => this.push(), () => this.kick(), () => this.done(lane))
      this.lanes.push(lane)
    }
    const order = wanted.map((w) => w.id)
    this.lanes.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
    this.place()
    if (!go) return
    this.push()
    this.kick()
  }

  state(): RunState {
    const lanes = this.lanes.filter((l) => !l.retired).map((l, i) => l.state(i + 1))
    // The lane that needs the user, else a busy one, else the first.
    const focus = lanes.find((l) => l.request) ?? lanes.find((l) => l.activeApplicationId) ?? lanes[0]
    const { activeApplicationId = null, paused = false, holdReason = null, request = null, browser = BLANK, costUsd = 0 } = focus ?? {}
    return { activeApplicationId, paused, holdReason, request, browser, costUsd, lanes }
  }

  push(): void {
    if (!this.closing) this.deps.onRun(this.state())
  }

  isActive(id: string): boolean {
    return this.lanes.some((l) => l.activeId === id)
  }

  private lane(id?: string): Lane[] {
    return id ? this.lanes.filter((l) => l.id === id) : this.lanes
  }

  /** Without a lane, pauses every lane. */
  pause(laneId?: string): void { for (const l of this.lane(laneId)) l.pause() }
  resume(laneId?: string): void { for (const l of this.lane(laneId)) l.resume() }
  /** Adding a link means "go" for every free lane. */
  start(): void { for (const l of this.lanes) l.start() }
  stop(laneId?: string): void {
    const focus = this.state().lanes.find((l) => l.activeApplicationId)?.id
    for (const l of this.lane(laneId ?? focus)) l.stop()
  }

  shutdown(): void {
    this.closing = true
    for (const l of this.lanes) l.shutdown()
  }

  respond(response: InputResponse): void {
    for (const l of this.lanes) l.respond(response)
  }

  /** Give each free lane the next queued application. */
  kick(): void {
    if (this.closing) return
    for (const l of this.lanes) l.kick()
  }

  /** The chosen lane's browser goes on top; the others stay underneath, still drawing, so their pictures work. */
  show(rect: Rect | null, laneId = this.shown.lane): void {
    this.shown = { rect, lane: laneId }
    this.place()
  }

  control(action: 'back' | 'forward' | 'reload' | 'external', laneId = this.shown.lane): void {
    this.lanes.find((l) => l.id === laneId)?.browser.control(action)
  }

  private place(): void {
    const { rect, lane } = this.shown
    const top = this.lanes.find((l) => l.id === lane && !l.retired) ?? this.lanes[0]
    for (const l of this.lanes) if (l !== top) l.browser.setBounds(l.retired ? null : rect)
    top?.browser.setBounds(rect, true)
  }

  private retire(lane: Lane): void {
    lane.retired = true
    lane.stop()
    if (!lane.activeId) this.done(lane)
  }

  private done(lane: Lane): void {
    if (!lane.retired || lane.activeId) return
    this.lanes = this.lanes.filter((l) => l !== lane)
    lane.browser.destroy()
    this.push()
  }
}

/** One API key working through the queue, one application at a time. */
class Lane {
  readonly browser: BrowserController
  browserState: BrowserState = BLANK
  retired = false
  activeId: string | null = null

  private paused = false
  private holdReason: string | null = null
  private closing = false
  private cost = 0
  private request: InputRequest | null = null
  private answer: { resolve(r: InputResponse): void; reject(e: Error): void } | null = null
  private abort: AbortController | null = null
  private waiting: (() => void)[] = []

  constructor(
    private deps: EngineDeps, readonly id: string,
    private changed: () => void, private next: () => void, private finished: () => void
  ) {
    this.browser = deps.browser((state) => {
      this.browserState = state
      this.push()
    })
  }

  state(n: number): LaneState {
    return {
      id: this.id, name: `Key ${n}`, model: this.deps.settings.laneModel(this.id),
      activeApplicationId: this.activeId, paused: this.paused, holdReason: this.holdReason, request: this.request,
      browser: this.browserState, costUsd: this.cost
    }
  }

  push(): void {
    if (!this.closing) this.changed()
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
    this.next()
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
    if (this.activeId || this.paused || this.closing || this.retired) return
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
        this.finished()
        this.next()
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
    const model = settings.laneModel(this.id)
    const { reviewBeforeSubmit } = settings.get()
    file.write(`Hirelane ${deps.version}`, {
      job: job.url, lane: this.id, model, reviewBeforeSubmit, submitPressedInEarlierRun: store.submitWasClicked(id)
    })
    const log = (kind: ActivityKind, text: string) => {
      file.write(`* ${kind}: ${text}`)
      if (!this.closing) deps.onActivity(store.addActivity(id, kind, text))
    }
    store.updateApplication(id, { status: 'running', statusNote: 'Applying now' })
    deps.onApplications()
    this.push()

    const apiKey = settings.laneKey(this.id)
    const who = providerName(model)
    file.hide(apiKey)
    try {
      if (!apiKey) throw new Error(`Add your ${who} API key in Settings, then retry.`)
      const run = new ApplicationRun(store.application(id)!, {
        client: aiClient(model, apiKey, 4),
        settings: { ...settings.get(), model },
        profile: deps.profile(),
        browser: this.browser,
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
          if (!config) {
            file.write('No email account is set up, so the code cannot be read.')
            return null
          }
          file.write('Looking for a code from', hint)
          return findVerificationCode(config, hint, since, 90_000, abort.signal, (line) => file.write(`  mail ${line}`))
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
