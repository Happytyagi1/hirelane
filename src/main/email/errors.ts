import { lookup } from 'node:dns/promises'
import type { EmailConfig } from './types'

const OFFLINE = new Set(['EAI_AGAIN', 'ENETUNREACH', 'ENETDOWN', 'EHOSTUNREACH'])
const UNREACHABLE = new Set(['ECONNREFUSED', 'ETIMEDOUT', 'CONNECT_TIMEOUT', 'GREETING_TIMEOUT', 'UPGRADE_TIMEOUT'])
const DROPPED = new Set(['ECONNRESET', 'EPIPE', 'ETIMEOUT', 'NoConnection', 'EConnectionClosed', 'ClosedAfterConnectTLS', 'StateLogout'])

async function canResolveNames(): Promise<boolean> {
  return lookup('example.com').then(
    () => true,
    () => false
  )
}

function field(err: unknown, key: string): unknown {
  return typeof err === 'object' && err !== null ? (err as Record<string, unknown>)[key] : undefined
}

export function isAuthError(err: unknown): boolean {
  return field(err, 'authenticationFailed') === true
}

/** One sentence a person can act on. Never repeats raw server text, which could echo credentials. */
export async function explainMailError(err: unknown, config: EmailConfig, isOnline = canResolveNames): Promise<string> {
  const host = config.host.trim()
  const code = String(field(err, 'code') ?? '')
  if (isAuthError(err)) {
    return /gmail|google/i.test(`${host} ${config.address}`)
      ? 'Gmail did not accept the password. Use a Gmail app password, not your normal one: create it at myaccount.google.com/apppasswords.'
      : 'The mail server did not accept the address or password. If you use two-step verification, create an app password and use that.'
  }
  if (code === 'ENOTFOUND') {
    return (await isOnline())
      ? `There is no mail server called "${host}". Check the IMAP host in Settings.`
      : 'No internet connection. Check your network and try again.'
  }
  if (OFFLINE.has(code)) return 'No internet connection. Check your network and try again.'
  if (UNREACHABLE.has(code)) return `Could not connect to ${host} on port ${config.port}. Check the IMAP host and port (usually 993).`
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code)) {
    return `The security certificate of ${host} could not be verified. Check the IMAP host, or whether an antivirus scans your mail.`
  }
  if (/SSL|EPROTO/.test(code)) return `${host} does not use a secure connection on port ${config.port}. Use the IMAP port for TLS, usually 993.`
  if (DROPPED.has(code)) return 'The mail server closed the connection. Try again in a minute.'
  return `Could not read the mailbox${code ? ` (${code})` : ''}. Try again in a minute.`
}
