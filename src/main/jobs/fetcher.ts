const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', ndash: '–', mdash: '—' }

export const decodeHtml = (s: string): string =>
  s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) =>
    dec || hex ? String.fromCodePoint(Math.min(dec ? Number(dec) : parseInt(hex, 16), 0x10ffff)) : ENTITIES[String(name).toLowerCase()] ?? all)

export const plainText = (html: string): string =>
  decodeHtml(html.replace(/<(script|style)[^]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()

/** The largest list is about 12 MB. */
const MAX_BYTES = 60_000_000

async function readLimited(reply: Response): Promise<string> {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of reply.body ?? []) {
    if ((size += part.length) > MAX_BYTES) throw new Error('The answer is too large')
    parts.push(part)
  }
  return Buffer.concat(parts).toString('utf8')
}

/** Reads public pages for the job search. A few requests run at once; the rest wait their turn. */
export class Fetcher {
  private running = 0
  private waiting: (() => void)[] = []

  /** `via` sends every request to a test server instead. */
  constructor(private via = '', private limit = 8) {}

  async text(url: string): Promise<string> {
    if (this.running >= this.limit) await new Promise<void>((go) => this.waiting.push(go))
    else this.running++
    try {
      const reply = await fetch(this.via ? this.via + encodeURIComponent(url) : url, {
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; JobFinder/1.0)' }, signal: AbortSignal.timeout(30_000)
      })
      if (!reply.ok) throw new Error(`${new URL(url).host} answered ${reply.status}`)
      return await readLimited(reply)
    } finally {
      // The place passes straight to the next one in line.
      const next = this.waiting.shift()
      if (next) next()
      else this.running--
    }
  }

  async json<T>(url: string): Promise<T> { return JSON.parse(await this.text(url)) as T }
}
