export interface EmailConfig {
  address: string
  password: string
  host: string
  port: number
}

export interface MailFolder {
  path: string
  junk: boolean
}

/** What we know about a message before downloading its body. */
export interface Envelope {
  uid: number
  folder: MailFolder
  /** Message-ID, or a stable stand-in when the header is missing. */
  id: string
  fromName: string
  fromAddress: string
  subject: string
  receivedAt: Date
}

export interface Mail extends Envelope {
  text: string
}

/** Read-only view of a mailbox. The only part that touches the network. */
export interface MailTransport {
  folders(): Promise<MailFolder[]>
  /** IMAP searches by day, so a few older messages may be included. */
  envelopes(folder: MailFolder, since: Date): Promise<Envelope[]>
  text(envelope: Envelope): Promise<string>
  /** Links in the message with their words, for verification emails. */
  links?(envelope: Envelope): Promise<{ url: string; text: string }[]>
  close(): Promise<void>
}

export type OpenTransport = (config: EmailConfig) => Promise<MailTransport>
