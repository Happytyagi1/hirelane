import { createHash } from 'node:crypto'
import type { ConnectionOptions } from 'node:tls'
import { ImapFlow, type FetchMessageObject } from 'imapflow'
import { simpleParser } from 'mailparser'
import { htmlToText, tidy } from './text'
import type { EmailConfig, Envelope, MailFolder, MailTransport } from './types'

const MAX_SOURCE = 256 * 1024
const MAX_TEXT = 20_000
const FETCH_CHUNK = 300
const LOGOUT_WAIT = 3000

/** Google shows app passwords as "abcd efgh ijkl mnop"; the spaces are not part of them. */
export function cleanPassword(password: string): string {
  const compact = password.replace(/\s/g, '')
  return /^[a-z]{16}$/i.test(compact) ? compact : password
}

function toDate(...values: (Date | string | undefined)[]): Date {
  for (const value of values) {
    const date = value === undefined ? null : new Date(value)
    if (date && !Number.isNaN(date.getTime())) return date
  }
  return new Date()
}

function toEnvelope(message: FetchMessageObject, folder: MailFolder): Envelope {
  const env = message.envelope
  const from = env?.from?.[0] ?? env?.sender?.[0]
  const receivedAt = toDate(message.internalDate, env?.date)
  const fromAddress = from?.address ?? ''
  const subject = (env?.subject ?? '').slice(0, 500)
  const fingerprint = `${fromAddress}\n${subject}\n${toDate(env?.date, receivedAt).toISOString()}`
  const id = env?.messageId?.trim() || `no-id:${createHash('sha256').update(fingerprint).digest('hex')}`
  return { uid: message.uid, folder, id, fromName: from?.name ?? '', fromAddress, subject, receivedAt }
}

/** Every link in a message, with the words it is shown as. */
export async function readLinks(source: Buffer): Promise<{ url: string; text: string }[]> {
  const mail = await simpleParser(source, { skipImageLinks: true, skipTextToHtml: true, maxHtmlLengthToParse: MAX_SOURCE })
  const links: { url: string; text: string }[] = []
  for (const m of String(mail.html || '').matchAll(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    links.push({ url: m[1]!.replace(/&amp;/gi, '&').trim(), text: htmlToText(m[2]!).replace(/\s+/g, ' ').trim() })
  }
  for (const m of (mail.text ?? '').matchAll(/https?:\/\/[^\s<>"')\]]+/gi)) links.push({ url: m[0], text: '' })
  return links
}

async function readText(source: Buffer): Promise<string> {
  const mail = await simpleParser(source, { skipImageLinks: true, skipTextToHtml: true, maxHtmlLengthToParse: MAX_SOURCE })
  const plain = tidy(mail.text ?? '')
  // Some senders put only "view this in a browser" in the plain part.
  const text = plain.length < 80 && mail.html ? tidy(htmlToText(mail.html)) || plain : plain
  return text.slice(0, MAX_TEXT)
}

/**
 * Opens a TLS connection. Folders are opened with EXAMINE and bodies are read
 * with BODY.PEEK, so nothing in the mailbox ever changes.
 */
export async function openImap(config: EmailConfig, tls?: ConnectionOptions): Promise<MailTransport> {
  const client = new ImapFlow({
    host: config.host.trim(),
    port: config.port,
    secure: true,
    auth: { user: config.address.trim(), pass: cleanPassword(config.password) },
    ...(tls ? { tls } : {}),
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: 20_000,
    greetingTimeout: 10_000,
    socketTimeout: 45_000,
    maxLiteralSize: 4 * 1024 * 1024
  })
  // Pending commands reject on their own; without a listener Node would crash.
  client.on('error', () => {})
  try {
    await client.connect()
  } catch (err) {
    client.close()
    throw err
  }

  let current: string | null = null
  const examine = async (path: string): Promise<void> => {
    current = null
    await client.mailboxOpen(path, { readOnly: true })
    current = path
  }

  return {
    async folders() {
      const list = await client.list()
      const special = (use: string): MailFolder[] =>
        list
          .filter((f) => f.specialUse === use && !f.flags.has('\\Noselect'))
          .map((f) => ({ path: f.path, junk: use === '\\Junk' }))
      return [{ path: 'INBOX', junk: false }, ...special('\\Junk'), ...special('\\All')]
    },

    async envelopes(folder, since) {
      try {
        await examine(folder.path)
      } catch (err) {
        // An extra folder the server lists but refuses to open is not worth failing for.
        if (folder.path !== 'INBOX' && client.usable) return []
        throw err
      }
      // IMAP searches by the server's calendar day, which may already be tomorrow or still yesterday here.
      const uids = await client.search({ since: new Date(since.getTime() - 86_400_000) }, { uid: true })
      if (!Array.isArray(uids)) throw new Error('The mailbox search failed.')
      const out: Envelope[] = []
      for (let i = 0; i < uids.length; i += FETCH_CHUNK) {
        const query = { uid: true, envelope: true, internalDate: true }
        const messages = await client.fetchAll(uids.slice(i, i + FETCH_CHUNK), query, { uid: true })
        out.push(...messages.map((m) => toEnvelope(m, folder)))
      }
      return out
    },

    async text(envelope) {
      if (current !== envelope.folder.path) await examine(envelope.folder.path)
      const message = await client.fetchOne(String(envelope.uid), { source: { maxLength: MAX_SOURCE } }, { uid: true })
      return message && message.source ? readText(message.source) : ''
    },

    async links(envelope) {
      if (current !== envelope.folder.path) await examine(envelope.folder.path)
      const message = await client.fetchOne(String(envelope.uid), { source: { maxLength: MAX_SOURCE } }, { uid: true })
      return message && message.source ? readLinks(message.source) : []
    },

    async close() {
      let timer: NodeJS.Timeout | undefined
      const wait = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, LOGOUT_WAIT)
      })
      await Promise.race([client.logout().catch(() => {}), wait])
      clearTimeout(timer)
      client.close()
    }
  }
}
