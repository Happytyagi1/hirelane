import type { AddressInfo, Socket } from 'node:net'
import { createServer } from 'node:tls'

// Self-signed for "localhost", used only by this test server.
const KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgQlYFZ7MEglv03+M2
YNwMtldsbRpG8qTfWJvLPm6TPLmhRANCAARwWWs99tmvxRINRjygQCVMKIpFLy2P
NCOKPjx7SOhKDzTkHiQ98zQydmlaLUAZQxVBPDNCarYaeFH6Th3RMtWZ
-----END PRIVATE KEY-----`
export const CERT = `-----BEGIN CERTIFICATE-----
MIIBljCCATugAwIBAgIUDOPgj6P5AtDp6siBLkGbsDSxILYwCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI2MTIxODE1MzI0MFoYDzIxMjYxMTI0
MTUzMjQwWjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwWTATBgcqhkjOPQIBBggqhkjO
PQMBBwNCAARwWWs99tmvxRINRjygQCVMKIpFLy2PNCOKPjx7SOhKDzTkHiQ98zQy
dmlaLUAZQxVBPDNCarYaeFH6Th3RMtWZo2kwZzAdBgNVHQ4EFgQU9lZK7oQimyST
u7DJNmUnPXs5XygwHwYDVR0jBBgwFoAU9lZK7oQimySTu7DJNmUnPXs5XygwDwYD
VR0TAQH/BAUwAwEB/zAUBgNVHREEDTALgglsb2NhbGhvc3QwCgYIKoZIzj0EAwID
SQAwRgIhAMe93BEuVagOaJHJoqGCddUGdrhiDTFI76NGamTjGtcZAiEAq/YB24WL
DXCFEJEFKnA47aLBL0npZky4g6rqjOEoJtU=
-----END CERTIFICATE-----`

export interface RawMail {
  uid: number
  from: [name: string, user: string, host: string]
  subject: string
  messageId: string
  date: Date
  body: string
  contentType?: string
}

export interface FakeImap {
  port: number
  commands: string[]
  openSockets(): number
  stop(): Promise<void>
}

const quote = (s: string): string => (s ? `"${s}"` : 'NIL')

function source(m: RawMail): string {
  return [
    `From: ${m.from[0]} <${m.from[1]}@${m.from[2]}>`, `Subject: ${m.subject}`, `Message-ID: ${m.messageId}`,
    `Date: ${m.date.toUTCString()}`, 'MIME-Version: 1.0', `Content-Type: ${m.contentType ?? 'text/plain'}; charset=utf-8`, '', m.body
  ].join('\r\n')
}

function internalDate(d: Date): string {
  const [, day, month, year, time] = d.toUTCString().split(' ')
  return `${day}-${month}-${year} ${time} +0000`
}

/** Just enough IMAP over TLS for the transport: LOGIN, LIST, EXAMINE, UID SEARCH, UID FETCH. */
export async function startFakeImap(password: string, mailboxes: Record<string, RawMail[]>): Promise<FakeImap> {
  const commands: string[] = []
  const sockets = new Set<Socket>()

  const server = createServer({ key: KEY, cert: CERT }, (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => {})
    let open: RawMail[] = []
    const send = (line: string): void => void socket.write(`${line}\r\n`)

    const handle = (line: string): void => {
      const [tag = '', ...rest] = line.split(' ')
      const command = rest.join(' ')
      commands.push(command)
      const ok = (text = 'done'): void => send(`${tag} OK ${text}`)
      if (/^CAPABILITY/i.test(command)) send('* CAPABILITY IMAP4rev1 SPECIAL-USE')
      else if (/^LOGIN/i.test(command)) {
        if (!command.replace(/"/g, '').endsWith(` ${password}`)) return send(`${tag} NO [AUTHENTICATIONFAILED] Invalid credentials`)
      } else if (/^LIST "" ""$/i.test(command)) send('* LIST (\\Noselect) "/" ""')
      else if (/^LIST/i.test(command)) {
        for (const path of Object.keys(mailboxes)) {
          const flag = /Spam/.test(path) ? '\\Junk' : /All/.test(path) ? '\\All' : '\\HasNoChildren'
          send(`* LIST (${flag}) "/" "${path}"`)
        }
      } else if (/^EXAMINE/i.test(command)) {
        open = mailboxes[command.slice(8).replace(/"/g, '')] ?? []
        send(`* ${open.length} EXISTS`)
        send('* OK [UIDVALIDITY 1] ok')
        return ok('[READ-ONLY] done')
      } else if (/^UID SEARCH/i.test(command)) send(`* SEARCH ${open.map((m) => m.uid).join(' ')}`.trim())
      else if (/^UID FETCH/i.test(command)) fetch(command)
      else if (/^LOGOUT/i.test(command)) {
        send('* BYE')
        ok()
        return void socket.end()
      } else if (!/^(NOOP|LSUB|NAMESPACE|ID|ENABLE)/i.test(command)) return send(`${tag} BAD unknown`)
      ok()
    }

    const fetch = (command: string): void => {
      const range = command.split(' ')[2]!
      const wanted = range.split(',').flatMap((r) => {
        const [a, b = a] = r.split(':').map(Number)
        return Array.from({ length: b! - a! + 1 }, (_, i) => a! + i)
      })
      open.forEach((m, i) => {
        if (!wanted.includes(m.uid)) return
        if (/BODY\.PEEK/.test(command)) {
          const raw = source(m)
          socket.write(`* ${i + 1} FETCH (UID ${m.uid} BODY[]<0> {${Buffer.byteLength(raw)}}\r\n${raw})\r\n`)
        } else {
          const from = `((${quote(m.from[0])} NIL ${quote(m.from[1])} ${quote(m.from[2])}))`
          const envelope = `(${quote(m.date.toUTCString())} ${quote(m.subject)} ${from} ${from} ${from} NIL NIL NIL NIL ${quote(m.messageId)})`
          send(`* ${i + 1} FETCH (UID ${m.uid} INTERNALDATE "${internalDate(m.date)}" ENVELOPE ${envelope})`)
        }
      })
    }

    send('* OK ready')
    let buffer = ''
    socket.on('data', (chunk) => {
      buffer += chunk.toString()
      for (let at = buffer.indexOf('\r\n'); at >= 0; at = buffer.indexOf('\r\n')) {
        const line = buffer.slice(0, at)
        buffer = buffer.slice(at + 2)
        handle(line)
      }
    })
  })

  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve))
  return {
    port: (server.address() as AddressInfo).port,
    commands,
    openSockets: () => sockets.size,
    stop: () =>
      new Promise((resolve) => {
        for (const s of sockets) s.destroy()
        server.close(() => resolve())
      })
  }
}
