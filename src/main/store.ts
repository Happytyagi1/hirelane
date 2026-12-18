import { randomUUID } from 'node:crypto'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import {
  APPLIED_STATUSES, type ActivityEntry, type ActivityKind, type Application, type ApplicationStatus,
  type EmailUpdate, type SavedAnswer, type SiteLogin
} from '@shared/types'

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS applications (
    id TEXT PRIMARY KEY, url TEXT NOT NULL, url_key TEXT NOT NULL UNIQUE,
    company TEXT NOT NULL DEFAULT '', title TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL, status_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, applied_at TEXT, last_reply_at TEXT,
    resume_path TEXT, cover_letter_path TEXT,
    added_skills TEXT NOT NULL DEFAULT '[]', changes TEXT NOT NULL DEFAULT '[]',
    submit_clicked INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    application_id TEXT NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
    at TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS activity_by_application ON activity(application_id, id);
  CREATE TABLE IF NOT EXISTS updates (
    id TEXT PRIMARY KEY,
    application_id TEXT REFERENCES applications(id) ON DELETE SET NULL,
    received_at TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS seen_mail (message_id TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS answers (
    id TEXT PRIMARY KEY, question TEXT NOT NULL UNIQUE, answer TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS logins (
    host TEXT PRIMARY KEY, username TEXT NOT NULL, secret BLOB NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`

const now = () => new Date().toISOString()
const DAY = 86_400_000

/** The same job shared from different places should count once. */
export function urlKey(raw: string): string {
  const url = new URL(raw)
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|gh_src$|src$|source$|ref$|refid$|trk|trackingid$|lever-|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key)
  }
  url.searchParams.sort()
  const path = url.pathname.replace(/\/+$/, '')
  return `${url.host.toLowerCase().replace(/^www\./, '')}${path}${url.search}${/^#\/?.*(job|posting|\d{4})/i.test(url.hash) ? url.hash : ''}`
}

type Row = Record<string, string | number | null>

const COLUMNS = {
  company: 'company', title: 'title', location: 'location', status: 'status', statusNote: 'status_note',
  appliedAt: 'applied_at', lastReplyAt: 'last_reply_at', resumePath: 'resume_path', coverLetterPath: 'cover_letter_path',
  addedSkills: 'added_skills', changes: 'changes'
} as const

export type ApplicationPatch = Partial<Pick<Application, keyof typeof COLUMNS>>

export class Store {
  private db: DatabaseSync

  constructor(path: string, private noResponseDays: () => number) {
    this.db = new DatabaseSync(path)
    this.db.exec(SCHEMA)
  }

  close(): void { this.db.close() }

  private all(sql: string, ...args: SQLInputValue[]): Row[] { return this.db.prepare(sql).all(...args) as Row[] }
  private one(sql: string, ...args: SQLInputValue[]): Row | undefined { return this.db.prepare(sql).get(...args) as Row | undefined }
  private run(sql: string, ...args: SQLInputValue[]): void { this.db.prepare(sql).run(...args) }

  // ---------- Applications ----------

  private toApplication = (r: Row): Application => {
    const status = r['status'] as ApplicationStatus
    const appliedAt = r['applied_at'] as string | null
    const waiting = status === 'applied' && !r['last_reply_at'] && appliedAt !== null
    return {
      id: r['id'] as string, url: r['url'] as string, company: r['company'] as string, title: r['title'] as string,
      location: r['location'] as string, status, statusNote: r['status_note'] as string,
      createdAt: r['created_at'] as string, updatedAt: r['updated_at'] as string,
      appliedAt, lastReplyAt: r['last_reply_at'] as string | null,
      resumePath: r['resume_path'] as string | null, coverLetterPath: r['cover_letter_path'] as string | null,
      addedSkills: JSON.parse(r['added_skills'] as string), changes: JSON.parse(r['changes'] as string),
      noResponse: waiting && Date.now() - Date.parse(appliedAt) > this.noResponseDays() * DAY
    }
  }

  applications(): Application[] {
    return this.all('SELECT * FROM applications ORDER BY COALESCE(applied_at, created_at) DESC').map(this.toApplication)
  }
  application(id: string): Application | null {
    const row = this.one('SELECT * FROM applications WHERE id = ?', id)
    return row ? this.toApplication(row) : null
  }
  findByUrl(url: string): Application | null {
    const row = this.one('SELECT * FROM applications WHERE url_key = ?', urlKey(url))
    return row ? this.toApplication(row) : null
  }
  nextQueued(): Application | null {
    const row = this.one("SELECT * FROM applications WHERE status = 'queued' ORDER BY updated_at, rowid LIMIT 1")
    return row ? this.toApplication(row) : null
  }
  addApplication(url: string): Application {
    const id = randomUUID()
    const at = now()
    this.run("INSERT INTO applications (id, url, url_key, status, status_note, created_at, updated_at) VALUES (?, ?, ?, 'queued', 'Waiting to start', ?, ?)",
      id, url, urlKey(url), at, at)
    return this.application(id)!
  }
  updateApplication(id: string, patch: ApplicationPatch): void {
    const current = this.application(id)
    if (!current) return
    if (patch.status && APPLIED_STATUSES.includes(patch.status) && !current.appliedAt && !patch.appliedAt) patch = { ...patch, appliedAt: now() }
    const keys = Object.keys(patch) as (keyof typeof COLUMNS)[]
    if (!keys.length) return
    const values = keys.map((k) => { const v = patch[k] ?? null; return Array.isArray(v) ? JSON.stringify(v) : v })
    this.run(`UPDATE applications SET ${keys.map((k) => `${COLUMNS[k]} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...values, now(), id)
  }
  deleteApplication(id: string): void { this.run('DELETE FROM applications WHERE id = ?', id) }

  markSubmitClicked(id: string): void { this.run('UPDATE applications SET submit_clicked = 1 WHERE id = ?', id) }
  submitWasClicked(id: string): boolean { return this.one('SELECT submit_clicked FROM applications WHERE id = ?', id)?.['submit_clicked'] === 1 }

  /** Runs cut off by a crash or shutdown are paused, never silently repeated. */
  recoverInterrupted(): void {
    for (const row of this.all("SELECT id, submit_clicked FROM applications WHERE status IN ('running', 'needs_input')")) {
      this.updateApplication(row['id'] as string, {
        status: 'paused',
        statusNote: row['submit_clicked'] ? 'May already be sent. Check before retrying.' : 'Stopped when Hirelane closed'
      })
    }
  }

  // ---------- Activity ----------

  addActivity(applicationId: string, kind: ActivityKind, text: string): ActivityEntry {
    const at = now()
    const { lastInsertRowid } = this.db.prepare('INSERT INTO activity (application_id, at, kind, text) VALUES (?, ?, ?, ?)').run(applicationId, at, kind, text)
    return { id: Number(lastInsertRowid), applicationId, at, kind, text }
  }
  activity(applicationId: string): ActivityEntry[] {
    return this.all('SELECT * FROM activity WHERE application_id = ? ORDER BY id', applicationId).map((r) => ({
      id: r['id'] as number, applicationId, at: r['at'] as string, kind: r['kind'] as ActivityKind, text: r['text'] as string
    }))
  }

  // ---------- Email ----------

  updates(): EmailUpdate[] {
    return this.all('SELECT * FROM updates ORDER BY received_at DESC').map((r) => ({
      ...JSON.parse(r['data'] as string), applicationId: r['application_id'], read: r['read'] === 1
    }))
  }
  hasSeenMail(messageId: string): boolean { return !!this.one('SELECT 1 AS x FROM seen_mail WHERE message_id = ?', messageId) }
  recordMail(messageId: string, update: EmailUpdate | null): void {
    if (update) {
      this.run('INSERT OR REPLACE INTO updates (id, application_id, received_at, read, data) VALUES (?, ?, ?, ?, ?)',
        update.id, update.applicationId, update.receivedAt, update.read ? 1 : 0, JSON.stringify(update))
    }
    this.run('INSERT OR IGNORE INTO seen_mail (message_id) VALUES (?)', messageId)
  }
  markUpdateRead(id: string): void { this.run('UPDATE updates SET read = 1 WHERE id = ?', id) }

  // ---------- Answers ----------

  answers(): SavedAnswer[] {
    return this.all('SELECT * FROM answers ORDER BY question').map((r) => ({
      id: r['id'] as string, question: r['question'] as string, answer: r['answer'] as string, updatedAt: r['updated_at'] as string
    }))
  }
  saveAnswer(question: string, answer: string, id?: string): void {
    if (id) this.run('UPDATE answers SET question = ?, answer = ?, updated_at = ? WHERE id = ?', question, answer, now(), id)
    else {
      this.run('INSERT INTO answers (id, question, answer, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(question) DO UPDATE SET answer = excluded.answer, updated_at = excluded.updated_at',
        randomUUID().slice(0, 8), question, answer, now())
    }
  }
  deleteAnswer(id: string): void { this.run('DELETE FROM answers WHERE id = ?', id) }

  // ---------- Site accounts ----------

  logins(): SiteLogin[] {
    return this.all('SELECT host, username, created_at FROM logins ORDER BY host').map((r) => ({
      host: r['host'] as string, username: r['username'] as string, createdAt: r['created_at'] as string
    }))
  }
  loginSecret(host: string): Uint8Array | null {
    return (this.db.prepare('SELECT secret FROM logins WHERE host = ?').get(host) as { secret: Uint8Array } | undefined)?.secret ?? null
  }
  saveLogin(host: string, username: string, secret: Uint8Array): void {
    this.run('INSERT OR REPLACE INTO logins (host, username, secret, created_at) VALUES (?, ?, ?, ?)', host, username, secret, now())
  }
  deleteLogin(host: string): void { this.run('DELETE FROM logins WHERE host = ?', host) }

  // ---------- Key/value ----------

  get(key: string): string | null { return (this.one('SELECT value FROM kv WHERE key = ?', key)?.['value'] as string | undefined) ?? null }
  set(key: string, value: string | null): void {
    if (value === null) this.run('DELETE FROM kv WHERE key = ?', key)
    else this.run('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', key, value)
  }
}
