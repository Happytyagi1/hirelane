import { appendFileSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const KEEP_DAYS = 90
const two = (n: number, size = 2) => String(n).padStart(size, '0')
const dateOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
const clock = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${two(d.getMilliseconds(), 3)}`

const asText = (body: unknown): string => (typeof body === 'string' ? body : JSON.stringify(body, null, 2))

/** One text file. Writing a log must never break what is being logged, so failures are ignored. */
export class LogFile {
  private started = Date.now()
  private secrets: string[] = []

  constructor(private path: string) {}

  /** Keeps a value such as a password or an emailed code out of the file. */
  hide(secret: string | null | undefined): void {
    if (secret && secret.length >= 4) this.secrets.push(secret)
  }

  write(title: string, body?: unknown): void {
    const now = new Date()
    let entry = `[${clock(now)}  +${((now.getTime() - this.started) / 1000).toFixed(1)}s] ${title}\n`
    if (body !== undefined && body !== '') entry += `${asText(body).replace(/^/gm, '    ')}\n`
    for (const secret of this.secrets) entry = entry.replaceAll(secret, '(hidden)')
    try { appendFileSync(this.path, entry) } catch { /* see above */ }
  }

  /** Saves a picture next to the log, with the same name. */
  picture(name: string, jpegBase64: string): void {
    try {
      writeFileSync(this.path.replace(/\.log$/, ` ${name}.jpg`), Buffer.from(jpegBase64, 'base64'))
      this.write(`Picture saved: ${name}.jpg`)
    } catch { /* see above */ }
  }
}

/** The logs folder: one file per application run, and one for the app itself each month. */
export class Logs {
  readonly app: LogFile

  constructor(readonly dir: string) {
    mkdirSync(dir, { recursive: true })
    this.prune()
    this.app = new LogFile(join(dir, `app ${dateOf(new Date()).slice(0, 7)}.log`))
  }

  run(url: string): LogFile {
    mkdirSync(this.dir, { recursive: true })
    const now = new Date()
    const host = new URL(url).hostname.replace(/^www\./, '')
    return new LogFile(join(this.dir, `${dateOf(now)} ${clock(now).slice(0, 8).replaceAll(':', '-')} ${host}.log`))
  }

  private prune(): void {
    const oldest = Date.now() - KEEP_DAYS * 86_400_000
    for (const name of readdirSync(this.dir)) {
      if (!/\.(log|jpg)$/.test(name)) continue
      const path = join(this.dir, name)
      try { if (statSync(path).mtimeMs < oldest) rmSync(path) } catch { /* in use */ }
    }
  }
}
