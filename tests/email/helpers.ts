import type { Application, EmailUpdate } from '@shared/types'
import type { Claude } from '../../src/main/claude'
import type { SyncStore } from '../../src/main/email/sync'
import type { EmailConfig, Mail, MailFolder, MailTransport } from '../../src/main/email/types'

export const INBOX: MailFolder = { path: 'INBOX', junk: false }
export const JUNK: MailFolder = { path: '[Gmail]/Spam', junk: true }
export const ALL: MailFolder = { path: '[Gmail]/All Mail', junk: false }
export const NOW = new Date('2026-12-18T12:00:00Z')

export const config: EmailConfig = { address: 'me@example.com', password: 'secret', host: 'localhost', port: 993 }

export function app(over: Partial<Application> = {}): Application {
  return {
    id: 'a1', url: '', company: 'Acme', title: 'Software Engineer', location: '', status: 'applied', statusNote: '',
    createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', appliedAt: '2026-12-01T00:00:00Z',
    lastReplyAt: null, resumePath: null, coverLetterPath: null, addedSkills: [], changes: [], noResponse: false, ...over
  }
}

let nextUid = 1
export function mail(over: Partial<Mail> = {}): Mail {
  const uid = nextUid++
  return {
    uid, folder: INBOX, id: `<m${uid}@test>`, fromName: 'Acme Recruiting', fromAddress: 'jobs@acme.com',
    subject: 'Your application', receivedAt: new Date('2026-12-18T10:00:00Z'), text: '', ...over
  }
}

export class FakeTransport implements MailTransport {
  downloaded: string[] = []
  since: Date[] = []
  closed = 0
  failOnText = false
  constructor(public mails: Mail[]) {}
  async folders(): Promise<MailFolder[]> {
    return [INBOX, JUNK, ALL]
  }
  async envelopes(folder: MailFolder, since: Date): Promise<Mail[]> {
    this.since.push(since)
    return this.mails.filter((m) => m.folder.path === folder.path)
  }
  async text(m: { uid: number; id: string }): Promise<string> {
    if (this.failOnText) throw Object.assign(new Error('gone'), { code: 'NoConnection' })
    this.downloaded.push(m.id)
    return this.mails.find((x) => x.uid === m.uid)!.text
  }
  async close(): Promise<void> {
    this.closed++
  }
}

export class FakeStore implements SyncStore {
  seen = new Map<string, EmailUpdate | null>()
  constructor(public apps: Application[], public last: string | null = null) {}
  applications(): Application[] {
    return this.apps
  }
  hasSeen(id: string): boolean {
    return this.seen.has(id)
  }
  record(id: string, update: EmailUpdate | null): void {
    this.seen.set(id, update)
  }
  lastSyncAt(): string | null {
    return this.last
  }
  updates(): EmailUpdate[] {
    return [...this.seen.values()].filter((u) => u !== null)
  }
}

/** Claude that returns `answer`, or throws it when it is an Error. Remembers the prompts. */
export function fakeClaude(answer: unknown): Claude & { prompts: string[]; systems: string[] } {
  const prompts: string[] = []
  const systems: string[] = []
  return {
    prompts,
    systems,
    async json({ system, prompt }) {
      prompts.push(prompt)
      systems.push(system)
      if (answer instanceof Error) throw answer
      return answer as never
    }
  }
}
