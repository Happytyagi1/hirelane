import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { syncMailbox, testConnection } from '../../src/main/email'
import { runSync } from '../../src/main/email/sync'
import { cleanPassword, openImap } from '../../src/main/email/transport'
import type { EmailConfig } from '../../src/main/email/types'
import { pollForCode } from '../../src/main/email/verification'
import { CERT, startFakeImap, type FakeImap, type RawMail } from './fakeImap'
import { app, FakeStore } from './helpers'

const APP_PASSWORD = 'abcdefghijklmnop'
const recent = new Date(Date.now() - 3_600_000)
recent.setMilliseconds(0)

const invite: RawMail = {
  uid: 7, from: ['Acme Recruiting', 'jobs', 'acme.com'], subject: 'Next steps', messageId: '<invite@acme>', date: recent,
  contentType: 'text/html',
  body: '<style>p{}</style><p>We&rsquo;d like to <b>invite you to an interview</b> for the role.</p><a href="https://track.example/abc">Book</a>'
}
const code: RawMail = {
  uid: 9, from: ['Greenhouse', 'no-reply', 'us.greenhouse-mail.io'], subject: 'Security code for your application to Acme',
  messageId: '<code@gh>', date: recent, body: 'Paste this code into the security code field:\r\n\r\nkQzRtBxw\r\n'
}
const sale: RawMail = { uid: 3, from: ['Shop', 'a', 'shop.com'], subject: 'Big sale', messageId: '', date: recent, body: 'SALE' }

let server: FakeImap
let config: EmailConfig
const open = (c: EmailConfig) => openImap(c, { ca: CERT })

beforeAll(async () => {
  server = await startFakeImap(APP_PASSWORD, {
    INBOX: [sale, invite], '[Gmail]/Spam': [code], '[Gmail]/All Mail': [{ ...invite, uid: 70 }], Work: []
  })
  config = { address: ' me@gmail.com ', password: 'abcd efgh ijkl mnop', host: 'localhost', port: server.port }
})
afterAll(() => server.stop())

describe('IMAP transport', () => {
  it('lists INBOX, spam and all mail', async () => {
    const t = await open(config)
    expect((await t.folders()).map((f) => [f.path, f.junk])).toEqual([['INBOX', false], ['[Gmail]/Spam', true], ['[Gmail]/All Mail', false]])
    await t.close()
  })

  it('reads envelopes and text, and gives mail without a Message-ID a stable id', async () => {
    const t = await open(config)
    const folder = { path: 'INBOX', junk: false }
    const [first, second] = await t.envelopes(folder, recent)
    expect(first!.id).toMatch(/^no-id:[0-9a-f]{64}$/)
    expect((await t.envelopes(folder, recent))[0]!.id).toBe(first!.id)
    expect(second).toMatchObject({ uid: 7, id: '<invite@acme>', fromName: 'Acme Recruiting', fromAddress: 'jobs@acme.com', subject: 'Next steps', receivedAt: recent })
    const text = await t.text(second!)
    expect(text).toContain("We'd like to invite you to an interview for the role.")
    expect(text).not.toContain('track.example')
    await t.close()
  })

  it('syncs end to end without changing the mailbox, and closes the connection', async () => {
    server.commands.length = 0
    const store = new FakeStore([app()])
    expect(await runSync(open, config, store, null)).toEqual({ ok: true, newUpdates: 1, message: '1 new update.' })
    expect(store.updates()[0]).toMatchObject({ applicationId: 'a1', category: 'interview' })
    const bodies = server.commands.filter((c) => c.includes('BODY'))
    expect(bodies).toHaveLength(1)
    expect(bodies[0]).toMatch(/BODY\.PEEK\[\]<0\.262144>/)
    expect(server.commands.join('\n')).not.toMatch(/^(SELECT|STORE|UID STORE|EXPUNGE|APPEND|COPY|MOVE)/m)
    await vi.waitFor(() => expect(server.openSockets()).toBe(0))
  })

  it('finds a verification code in spam', async () => {
    expect(await pollForCode(open, config, 'boards.greenhouse.io', recent, 10_000)).toBe('kQzRtBxw')
  })

  it('explains a wrong password without repeating it', async () => {
    const result = await runSync(open, { ...config, password: 'hunter2' }, new FakeStore([]), null)
    expect(result.ok).toBe(false)
    expect(result.message).toMatch(/Gmail app password/)
    expect(result.message).not.toContain('hunter2')
    await vi.waitFor(() => expect(server.openSockets()).toBe(0))
  })

  it('refuses an untrusted certificate and a closed port', async () => {
    expect((await testConnection(config)).message).toMatch(/certificate/)
    expect((await syncMailbox({ ...config, port: 1 }, new FakeStore([]), null)).message).toMatch(/Could not connect to localhost on port 1/)
  })

  it('asks for missing settings before connecting', async () => {
    expect((await testConnection({ ...config, password: '' })).ok).toBe(false)
  })
})

it('removes spaces only from app passwords', () => {
  expect(cleanPassword(' abcd efgh ijkl mnop ')).toBe(APP_PASSWORD)
  expect(cleanPassword('my own pass phrase!')).toBe('my own pass phrase!')
})
