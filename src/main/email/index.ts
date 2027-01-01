import type { SyncResult, TestResult } from '@shared/types'
import type { Claude } from '../claude'
import { explainMailError } from './errors'
import { runSync, type SyncStore } from './sync'
import { openImap } from './transport'
import type { EmailConfig, MailTransport } from './types'
import { pollForCode } from './verification'

export type { EmailConfig } from './types'
export type { SyncStore } from './sync'
export { nextStatus } from './status'

export async function testConnection(config: EmailConfig): Promise<TestResult> {
  if (!config.address.trim() || !config.password || !config.host.trim()) {
    return { ok: false, message: 'Enter your email address, app password and IMAP host first.' }
  }
  let transport: MailTransport | null = null
  try {
    transport = await openImap(config)
    await transport.envelopes({ path: 'INBOX', junk: false }, new Date())
    return { ok: true, message: `Connected to ${config.address.trim()}.` }
  } catch (err) {
    return { ok: false, message: await explainMailError(err, config) }
  } finally {
    await transport?.close()
  }
}

/** Reads new mail and records updates. Advance the store's lastSyncAt only when the result is ok. */
export function syncMailbox(config: EmailConfig, store: SyncStore, claude: Claude | null): Promise<SyncResult> {
  return runSync(openImap, config, store, claude)
}

/**
 * Newest one-time sign-in/verification code, or verification link (starting with https://), received since `since` whose sender
 * or subject relates to `hint` (site or company); polls up to timeoutMs.
 * Null on timeout or abort. Throws a readable error if the login is refused.
 */
export function findVerificationCode(
  config: EmailConfig,
  hint: string,
  since: Date,
  timeoutMs: number,
  signal?: AbortSignal,
  seen?: (line: string) => void
): Promise<string | null> {
  return pollForCode(openImap, config, hint, since, timeoutMs, signal, undefined, seen)
}
