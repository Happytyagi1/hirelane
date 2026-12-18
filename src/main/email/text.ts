const LEGAL_SUFFIX = /[\s,]+(inc|llc|ltd|limited|corp|corporation|co|company|gmbh|plc|ulc|lp|llp|sa|ag|bv|pty)\.?$/i

/** Every message is compared with every company, so results for short texts are kept. */
export function cached<T>(compute: (text: string) => T): (text: string) => T {
  const known = new Map<string, T>()
  return (text) => {
    if (text.length > 200) return compute(text)
    let value = known.get(text)
    if (value === undefined) {
      if (known.size >= 5000) known.clear()
      value = compute(text)
      known.set(text, value)
    }
    return value
  }
}

export const stripLegalSuffix = cached((name) => {
  let out = name.trim()
  while (LEGAL_SUFFIX.test(out)) out = out.replace(LEGAL_SUFFIX, '')
  return out
})

/** Lowercase words only: "Sr. Engineer (Web)" becomes "sr engineer web". */
export const words = cached((text) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim()
)

export function squash(text: string): string {
  return words(text).replace(/ /g, '')
}

export function containsWords(text: string, phrase: string): boolean {
  const needle = words(phrase)
  return needle !== '' && ` ${words(text)} `.includes(` ${needle} `)
}

export function oneLine(text: string, max: number): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)\b[\s\S]*?(<\/\1>|$)/gi, ' ')
    .replace(/<(br|\/p|\/div|\/tr|\/h\d|\/li)\b[^<>]*>/gi, '\n')
    .replace(/<[^<>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#39;|&rsquo;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
}

/** Plain quotes, no invisible characters, no tracking URLs, no runs of blank lines. */
export function tidy(text: string): string {
  return text
    .replace(/\r/g, '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u00ad|\u034f|[\u200b-\u200f]|\u2060|\ufeff/g, '')
    .replace(/\[?https?:\/\/[^\s\]>)]+\]?/gi, '[link]')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The new part of a reply, without the quoted conversation below it. */
export function withoutQuotes(text: string): string {
  const cut = text.search(/^(On [^\n]{5,120}(\n[^\n]{0,80})?\bwrote:|-{2,} ?Original Message ?-{2,}|_{10,}\nFrom:)/m)
  const own = (cut > 0 ? text.slice(0, cut) : text)
    .split('\n')
    .filter((line) => !line.startsWith('>'))
    .join('\n')
    .trim()
  return own || text
}
