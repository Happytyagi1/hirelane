import type { EmailSyncState, SyncResult, TestResult } from '@shared/types'
import { aiClient } from './ai'
import { createClaude } from './claude'
import { nextStatus, syncMailbox, testConnection, type EmailConfig } from './email'
import type { SettingsStore } from './settings'
import type { Store } from './store'

interface Events {
  onState(state: EmailSyncState): void
  onUpdates(): void
  onChecked(result: SyncResult): void
}

const NOT_CONNECTED = 'Add your Gmail address and app password in Settings first.'

/** Checks the mailbox on a timer and moves applications along. */
export class EmailSync {
  private timer: NodeJS.Timeout | null = null
  private syncing = false
  private error: string | null = null

  constructor(private store: Store, private settings: SettingsStore, private events: Events) {}

  config(): EmailConfig | null {
    const { emailAddress, imapHost, imapPort } = this.settings.get()
    const password = this.settings.secret('emailPassword')
    return emailAddress && password ? { address: emailAddress, password, host: imapHost, port: imapPort } : null
  }

  state(): EmailSyncState {
    return { connected: !!this.config(), syncing: this.syncing, lastSyncAt: this.store.get('lastEmailSync'), error: this.error }
  }

  /** Also called after settings change. */
  start(): void {
    this.stop()
    this.events.onState(this.state())
    if (!this.config()) return
    this.timer = setInterval(() => void this.sync(), this.settings.get().emailSyncMinutes * 60_000)
    void this.sync()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  async test(): Promise<TestResult> {
    const config = this.config()
    return config ? testConnection(config) : { ok: false, message: NOT_CONNECTED }
  }

  async sync(): Promise<SyncResult> {
    const config = this.config()
    if (!config) return { ok: false, newUpdates: 0, message: NOT_CONNECTED }
    if (this.syncing) return { ok: true, newUpdates: 0, message: 'Already checking.' }
    this.syncing = true
    this.events.onState(this.state())
    try {
      const { store } = this
      const apiKey = this.settings.aiKey()
      const { model } = this.settings.get()
      const claude = apiKey ? createClaude(aiClient(model, apiKey), model) : null
      const startedAt = new Date().toISOString()
      const result = await syncMailbox(config, {
        applications: () => store.applications().filter((a) => a.appliedAt),
        hasSeen: (id) => store.hasSeenMail(id),
        lastSyncAt: () => store.get('lastEmailSync'),
        record: (id, update) => {
          store.recordMail(id, update)
          const app = update?.applicationId ? store.application(update.applicationId) : null
          if (!update || !app) return
          const status = nextStatus(app.status, update.category)
          const isLatest = !app.lastReplyAt || update.receivedAt > app.lastReplyAt
          store.updateApplication(app.id, {
            ...(status && { status, statusNote: update.summary }),
            // An automatic receipt is not a reply from a person.
            ...(update.category !== 'received' && update.category !== 'other' && isLatest && { lastReplyAt: update.receivedAt })
          })
        }
      }, claude)
      this.error = result.ok ? null : result.message
      if (result.ok) store.set('lastEmailSync', startedAt)
      this.events.onChecked(result)
      return result
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err)
      const failed = { ok: false, newUpdates: 0, message: this.error }
      this.events.onChecked(failed)
      return failed
    } finally {
      this.syncing = false
      this.events.onState(this.state())
      this.events.onUpdates()
    }
  }
}
