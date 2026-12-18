import type { Application, EmailUpdate, SyncResult } from '@shared/types'
import type { Claude } from '../claude'
import { classifyBatch } from './classify'
import { explainMailError } from './errors'
import { isLikelyJobMail, worthDownloading, type FilterContext } from './prefilter'
import type { EmailConfig, Envelope, Mail, MailTransport, OpenTransport } from './types'

export interface SyncStore {
  applications(): Application[]
  hasSeen(messageId: string): boolean
  /** Saves the update if given, and always records the message as seen. */
  record(messageId: string, update: EmailUpdate | null): void
  lastSyncAt(): string | null
}

const HOUR = 3_600_000
const DAY = 24 * HOUR
const BATCH = 10
/** The next sync looks back one day, so only newer messages can be left for it. */
const RETRY_WINDOW = 20 * HOUR

export function syncStart(lastSyncAt: string | null, now: Date): Date {
  const last = lastSyncAt ? Date.parse(lastSyncAt) : NaN
  return new Date(Number.isNaN(last) ? now.getTime() - 30 * DAY : Math.min(last, now.getTime()) - DAY)
}

/** Unseen messages worth a look, oldest first, each Message-ID once. */
async function collect(transport: MailTransport, store: SyncStore, ctx: FilterContext, since: Date): Promise<Envelope[]> {
  const found = new Map<string, Envelope>()
  for (const folder of await transport.folders()) {
    for (const envelope of await transport.envelopes(folder, since)) {
      if (found.has(envelope.id) || !worthDownloading(envelope, ctx) || store.hasSeen(envelope.id)) continue
      found.set(envelope.id, envelope)
    }
  }
  return [...found.values()].sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime())
}

export async function runSync(
  open: OpenTransport,
  config: EmailConfig,
  store: SyncStore,
  claude: Claude | null,
  now = new Date()
): Promise<SyncResult> {
  let transport: MailTransport | null = null
  let newUpdates = 0
  let postponed = 0
  const save = (id: string, update: EmailUpdate): void => {
    store.record(id, update)
    newUpdates++
  }
  try {
    const applications = store.applications().filter((a) => a.status !== 'queued')
    const ctx: FilterContext = { ownAddress: config.address, companies: [...new Set(applications.map((a) => a.company))] }
    transport = await open(config)
    const envelopes = await collect(transport, store, ctx, syncStart(store.lastSyncAt(), now))

    for (let i = 0; i < envelopes.length; i += BATCH) {
      const likely: Mail[] = []
      for (const envelope of envelopes.slice(i, i + BATCH)) {
        const mail = { ...envelope, text: await transport.text(envelope) }
        if (isLikelyJobMail(mail, ctx)) likely.push(mail)
        else store.record(mail.id, null)
      }
      const results = await classifyBatch(likely, applications, claude)
      results.forEach((result, n) => {
        const mail = likely[n]!
        if (result.kind === 'update') save(mail.id, result.update)
        else if (result.kind === 'irrelevant') store.record(mail.id, null)
        else if (now.getTime() - mail.receivedAt.getTime() < RETRY_WINDOW) postponed++
        else save(mail.id, result.fallback)
      })
    }
    return { ok: true, newUpdates, message: describe(newUpdates, postponed) }
  } catch (err) {
    return { ok: false, newUpdates, message: await explainMailError(err, config) }
  } finally {
    await transport?.close()
  }
}

function describe(newUpdates: number, postponed: number): string {
  const found = newUpdates === 0 ? 'No new replies.' : newUpdates === 1 ? '1 new update.' : `${newUpdates} new updates.`
  if (postponed === 0) return found
  return `${found} Claude could not read ${postponed === 1 ? '1 email' : `${postponed} emails`}; the next check will try again.`
}
