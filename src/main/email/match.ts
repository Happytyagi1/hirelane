import { APPLIED_STATUSES, type Application } from '@shared/types'
import { domainOf, isAts } from './senders'
import { cached, containsWords, squash, stripLegalSuffix, words } from './text'
import type { Envelope, Mail } from './types'

type Sender = Pick<Envelope, 'fromName' | 'fromAddress'>

const DOMAIN_EXTRAS = /^(hq|inc|corp|careers|jobs|recruiting|talent|mail|team|app|ai)$/

/** Case-sensitive, so "Ramp" does not match "ramp up". All capitals also count. */
const namePattern = cached((name) => {
  const pattern = (s: string): string =>
    `(?<![\\p{L}\\p{N}])${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`
  return new RegExp(`${pattern(name)}|${pattern(name.toUpperCase())}`, 'u')
})

function mentionsName(text: string, company: string): boolean {
  const name = stripLegalSuffix(company)
  return name.length >= 2 && namePattern(name).test(text)
}

export function sentByCompany(sender: Sender, company: string): boolean {
  const name = stripLegalSuffix(company)
  const key = squash(name)
  if (!key) return false
  if (containsWords(sender.fromName, name)) return true
  // Workday and others send as acme@myworkday.com.
  if (isAts(sender.fromAddress)) return squash(sender.fromAddress.split('@')[0]!) === key
  const labels = domainOf(sender.fromAddress).split('.').slice(0, -1).map(squash)
  return labels.some((l) => l === key || (key.length > 2 && l.startsWith(key) && DOMAIN_EXTRAS.test(l.slice(key.length))))
}

/** The sender or subject names this company. */
export function namesCompany(mail: Envelope, company: string): boolean {
  return sentByCompany(mail, company) || mentionsName(mail.subject, company)
}

/** Loose check that the company appears somewhere in the message. */
export function mentionsCompany(mail: Mail, company: string): boolean {
  return namesCompany(mail, company) || containsWords(`${mail.subject}\n${mail.text}`, stripLegalSuffix(company))
}

function bodyNamesCompany(mail: Mail, company: string): boolean {
  if (!mentionsName(mail.text, company)) return false
  // A stranger mentioning Acme is not a reply from Acme.
  const firstWord = words(company).split(' ')[0]!
  return isAts(mail.fromAddress) || (firstWord.length > 3 && sentByCompany(mail, firstWord))
}

/** "for the Data Analyst role" names a role; if it shares no word with the title, it is another job. */
function namesOtherRole(text: string, app: Application): boolean {
  const named = /\b(?:for|to|in) (?:the|our|an?) ((?:[A-Z][\w+#/&.,()-]*\s+){1,8})(?:position|role)\b/.exec(text)?.[1]
  if (!named) return false
  const company = new Set(words(app.company).split(' '))
  const roleWords = words(named).split(' ').filter((w) => !company.has(w))
  const title = new Set(words(app.title).split(' '))
  return roleWords.length > 0 && app.title !== '' && !roleWords.some((w) => title.has(w))
}

/** The application a message is about, or null when that is not clear. */
export function matchApplication(mail: Mail, applications: Application[]): Application | null {
  let found = applications.filter((a) => namesCompany(mail, a.company))
  if (found.length === 0) found = applications.filter((a) => bodyNamesCompany(mail, a.company))

  const sent = found.filter((a) => APPLIED_STATUSES.includes(a.status))
  if (sent.length > 0) found = sent
  if (new Set(found.map((a) => squash(stripLegalSuffix(a.company)))).size > 1) return null

  const text = `${mail.subject}\n${mail.text}`
  if (found.length === 1) return namesOtherRole(text, found[0]!) ? null : found[0]!

  const byTitle = found.filter((a) => containsWords(text, a.title))
  // "Senior Engineer" in the text also contains "Engineer"; keep the fuller title.
  const fullest = byTitle.filter(
    (a) => !byTitle.some((b) => words(b.title) !== words(a.title) && containsWords(b.title, a.title))
  )
  return fullest.length === 1 ? fullest[0]! : null
}
