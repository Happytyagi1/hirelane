import { extractCode, verificationLink } from './code'
import { explainMailError, isAuthError } from './errors'
import { atsFamily, domainOf } from './senders'
import { containsWords, squash, stripLegalSuffix } from './text'
import type { EmailConfig, Envelope, MailTransport, OpenTransport } from './types'

const POLL_EVERY = 4000
/** Allows for small differences between this clock and the mail server's. */
const CLOCK_SLACK = 30_000
const GENERIC_LABEL =
  /^(www\d?|com|net|org|app|jobs?|careers?|boards?|job-boards|apply|login|accounts?|auth|mail|email|hire|wd\d+)$/

/** `hint` is a company name, a host name, or both, e.g. "Acme" or "boards.greenhouse.io". */
export function relatesTo(mail: Pick<Envelope, 'fromName' | 'fromAddress' | 'subject'>, hint: string): boolean {
  const parts = hint.trim().split(/\s+/)
  const isHost = (p: string): boolean => /^(https?:\/\/)?[\w-]+(\.[\w-]+)+([:/]\S*)?$/i.test(p)
  const shown = `${mail.fromName}\n${mail.subject}`
  const labels = domainOf(mail.fromAddress).split('.').map(squash)

  for (const part of parts.filter(isHost)) {
    const host = part.replace(/^https?:\/\//i, '').split(/[:/]/)[0]!.toLowerCase()
    const family = atsFamily(host)
    if (family && atsFamily(mail.fromAddress) === family) return true
    const names = host.split('.').filter((l) => l.length > 2 && !GENERIC_LABEL.test(l))
    if (names.some((n) => labels.includes(squash(n)) || containsWords(shown, n))) return true
  }
  // Names like "Booking.com" look like hosts; they are handled above.
  const name = stripLegalSuffix(parts.filter((p) => !isHost(p)).join(' '))
  const key = squash(name)
  if (!key) return false
  return containsWords(shown, name) || labels.includes(key) || squash(mail.fromAddress.split('@')[0]!) === key
}

/** What was seen while waiting, for the run log: sender and subject only. */
export type SeenMail = (line: string) => void

async function checkOnce(transport: MailTransport, hint: string, since: Date, checked: Set<string>, seen?: SeenMail): Promise<string | null> {
  const fresh = new Map<string, Envelope>()
  for (const folder of await transport.folders()) {
    for (const mail of await transport.envelopes(folder, since)) {
      const recent = mail.receivedAt.getTime() >= since.getTime()
      if (!recent || checked.has(mail.id)) continue
      if (relatesTo(mail, hint)) fresh.set(mail.id, mail)
      else {
        checked.add(mail.id)
        seen?.(`not about this site: ${mail.fromAddress} "${mail.subject}" in ${folder.path}`)
      }
    }
  }
  const newestFirst = [...fresh.values()].sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime() || b.uid - a.uid)
  for (const mail of newestFirst) {
    const text = await transport.text(mail)
    const code = extractCode(mail.subject, text)
    if (code) return code
    // Some sites send a link instead of a code.
    const link = transport.links ? verificationLink(mail.subject, text, await transport.links(mail)) : null
    if (link) return link
    checked.add(mail.id)
    seen?.(`no code or link found: ${mail.fromAddress} "${mail.subject}"`)
  }
  return null
}

export async function pollForCode(
  open: OpenTransport,
  config: EmailConfig,
  hint: string,
  since: Date,
  timeoutMs: number,
  signal?: AbortSignal,
  pollEvery = POLL_EVERY,
  seen?: SeenMail
): Promise<string | null> {
  const timeout = AbortSignal.timeout(Math.max(0, timeoutMs))
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout
  const stopped = new Promise<null>((resolve) => {
    if (stop.aborted) resolve(null)
    else stop.addEventListener('abort', () => resolve(null), { once: true })
  })
  const pause = async (): Promise<void> => {
    let timer: NodeJS.Timeout | undefined
    const wait = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, pollEvery)
    })
    await Promise.race([stopped, wait])
    clearTimeout(timer)
  }

  const from = new Date(since.getTime() - CLOCK_SLACK)
  const checked = new Set<string>()
  while (!stop.aborted) {
    const opening = open(config)
    try {
      const transport = await Promise.race([opening, stopped])
      while (transport && !stop.aborted) {
        const code = await Promise.race([checkOnce(transport, hint, from, checked, seen), stopped])
        if (code) return code
        await pause()
      }
    } catch (err) {
      if (isAuthError(err)) throw new Error(await explainMailError(err, config))
      // A dropped connection is worth another try while there is time.
      await pause()
    } finally {
      // Not awaited: the caller should not wait for a polite goodbye.
      void opening.then((t) => t.close()).catch(() => {})
    }
  }
  return null
}
