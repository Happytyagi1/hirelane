const VERIFY = /verif|confirm|activat|validat/i
const NOT_IT = /unsubscribe|privacy|preferences|help|support|terms|policy|facebook|linkedin|twitter|instagram|youtube|glassdoor|mailto:/i

/** The link that verifies an email address, from a message about verifying it, or null. */
export function verificationLink(subject: string, body: string, links: { url: string; text: string }[]): string | null {
  if (!VERIFY.test(`${subject}\n${body}`)) return null
  const ok = links.filter((l) => /^https:\/\//i.test(l.url) && !NOT_IT.test(`${l.url} ${l.text}`))
  const unique = [...new Set(ok.map((l) => l.url))]
  return ok.find((l) => VERIFY.test(l.text))?.url ?? ok.find((l) => VERIFY.test(l.url))?.url ?? (unique.length === 1 ? unique[0]! : null)
}

const KEYWORD = /\b(code|passcode|otp|pin|verify|verification|one[- ]time|security)\b/gi
const REACH = 140

/** Things that look like codes but are not. Replaced by spaces so positions stay the same. */
const NOISE = [
  /https?:\/\/\S+|\S{1,64}@\S+/gi,
  // phone numbers
  /\+?\d{0,3}[ .-]?\(\d{3}\)[ .-]?\d{3}[ .-]?\d{4}\b/g,
  /(?<!\d)(\+?\d{1,3}[ .-])?\d{3}[ .-]\d{3}[ .-]\d{4}(?!\d)/g,
  /\+\d[\d .-]{7,}\d/g,
  // dates and years
  /\b\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}\b/g,
  /\b(19|20)\d{2}\b/g,
  // postal codes and street addresses
  /\b[A-Z]{2},? \d{5}(-\d{4})?\b/g,
  /\b[A-Z]\d[A-Z][ -]?\d[A-Z]\d\b/g,
  /\b\d{1,6} ([NSEW]\.? )?([A-Z][a-z]+ ){1,3}(street|st|avenue|ave|road|rd|blvd|boulevard|drive|dr|lane|ln|way|suite|floor|parkway|pkwy|place|plaza)\b/gi,
  // money, durations, reference numbers
  /[$€£]\s?[\d,.]+/g,
  /\b\d+ ?(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)\b/gi,
  /\b(job|req|requisition|reference|ref|case|ticket|order|account|application|candidate|posting|zip|postal)( ?(code|id|number|no\.?|#))*\s*[:#]?\s*(is )?[A-Z]{0,3}-?\d{3,10}\b/gi
]

/** Also "123 456", "123-456" and "G-123456". */
const TOKEN = /(?<![\p{L}\p{N}_-])(?:[A-Z]{1,3}-(?=\d{4,8}(?!\d)))?(\d{3}[ -]\d{3,4}|[A-Za-z0-9]{4,8})(?![\p{L}\p{N}_]|-\w)/gu

/** Letters alone count only when they look random: "kQzRtBxw", not "Security". */
function looksRandom(token: string): boolean {
  if (/^\d+$/.test(token)) return true
  if (/\d/.test(token)) return !/^\d+(st|nd|rd|th|am|pm|px|k|gb|mb)$/i.test(token)
  return token.length >= 6 && !/^[A-Z]?[a-z]+$/.test(token)
}

/** The one-time code in a message, or null. A code needs wording like "code" or "verify" close by. */
export function extractCode(subject: string, body: string): string | null {
  let text = `${subject}\n${body}`
  for (const noise of NOISE) text = text.replace(noise, (m) => ' '.repeat(m.length))
  const keywords = [...text.matchAll(KEYWORD)].map((m) => ({ start: m.index, end: m.index + m[0].length }))

  let best: { code: string; score: number } | null = null
  for (const match of text.matchAll(TOKEN)) {
    const code = match[1]!.replace(/[ -]/g, '')
    if (!looksRandom(code)) continue
    const start = match.index
    const end = start + match[0].length
    const before = keywords.some((k) => k.end <= start && start - k.end <= REACH)
    const after = keywords.some((k) => k.start >= end && k.start - end <= REACH / 2)
    if (!before && !after) continue

    const lineStart = text.lastIndexOf('\n', start - 1) + 1
    const nextBreak = text.indexOf('\n', end)
    const lineRest = text.slice(lineStart, start) + text.slice(end, nextBreak < 0 ? undefined : nextBreak)
    const alone = !/[\p{L}\p{N}]/u.test(lineRest)
    const announced = /\b(code|passcode|otp|pin|password)\b[^.\n]{0,60}?(\bis\b|:)\s*["'*]*$/i.test(text.slice(Math.max(0, start - 90), start))
    const introduces = /^["'*]*\s+is your\b/i.test(text.slice(end, end + 15))
    const hasDigit = /\d/.test(code)
    if (!hasDigit) {
      // Words need a clear position; all capitals on their own line could be a heading.
      if (/^[A-Z]+$/.test(code) ? !announced : !announced && !alone) continue
    }

    const score = (announced ? 4 : 0) + (introduces ? 4 : 0) + (alone ? 3 : 0) + (before ? 2 : 0) + (hasDigit ? 1 : 0)
    if (score >= 3 && (!best || score > best.score)) best = { code, score }
  }
  return best?.code ?? null
}
