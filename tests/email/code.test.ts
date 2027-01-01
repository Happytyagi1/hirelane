import { describe, expect, it } from 'vitest'
import { extractCode } from '../../src/main/email/code'
import { pollForCode, relatesTo } from '../../src/main/email/verification'
import { verificationLink } from '../../src/main/email/code'
import { ALL, config, FakeTransport, mail } from './helpers'

describe('extractCode', () => {
  it.each([
    ['six digits', 'Your code', 'Your verification code is 482913. It expires in 10 minutes.', '482913'],
    ['four digits', 'Sign in', 'Use code: 7391', '7391'],
    ['code in subject', '553201 is your Acme verification code', 'Hello', '553201'],
    ['split digits', 'Sign in', 'Your security code is\n123 456', '123456'],
    ['Google style', 'Verify', 'G-482913 is your verification code.', '482913'],
    ['Greenhouse letters', 'Security code for your application to Acme', 'Hi Sam,\n\nCopy and paste this code into the security code field on your application:\n\nkQzRtBxw\n\nAfter you enter the code, resubmit your application.', 'kQzRtBxw'],
    ['Greenhouse mixed', 'Security code for your application to Acme', 'Copy and paste this code into the security code field:\n\nA7bK29xQ\n\n© 2026 Greenhouse', 'A7bK29xQ'],
    ['code before wording', 'Acme', '904512\nEnter this number to verify your email.', '904512'],
    ['with footer noise', 'Verify', 'Acme Inc, 1234 Market Street, San Francisco, CA 94107\nCall (415) 555-0199\nYour one-time code is 660184\nCopyright 2026', '660184']
  ])('finds %s', (_name, subject, body, expected) => {
    expect(extractCode(subject, body)).toBe(expected)
  })

  it.each([
    ['year', 'Security update', 'Verify your details before 2026.'],
    ['phone', 'Security', 'Verify by phone: 415-555-0199 or +1 (415) 555-0199'],
    ['postal codes', 'Verify', 'Acme, San Francisco, CA 94107. Toronto M5V 2T6. Postal code: 94107'],
    ['job number', 'Verify your application', 'Job code: 48291. Requisition ID 99812.'],
    ['no wording', 'Lunch', 'The total was 482913 points'],
    ['plain words', 'Security code', 'Please enter the code below\n\nThanks\nGREENHOUSE\nSUPPORT']
  ])('ignores %s', (_name, subject, body) => {
    expect(extractCode(subject, body)).toBeNull()
  })
})

describe('relatesTo', () => {
  const greenhouse = { fromName: 'Greenhouse', fromAddress: 'no-reply@us.greenhouse-mail.io', subject: 'Security code for your application to Acme' }
  it.each([
    ['Acme', true], ['Acme, Inc.', true], ['boards.greenhouse.io', true], ['https://job-boards.greenhouse.io/acme/jobs/1', true],
    ['careers.acme.com', true], ['Globex', false], ['jobs.lever.co', false], ['', false]
  ])('%s -> %s', (hint, expected) => {
    expect(relatesTo(greenhouse, hint)).toBe(expected)
  })
  it('matches Workday tenants', () => {
    const workday = { fromName: '', fromAddress: 'globex@myworkday.com', subject: 'Verify your account' }
    expect(relatesTo(workday, 'globex.wd5.myworkdayjobs.com')).toBe(true)
  })
})

describe('pollForCode', () => {
  const since = new Date('2026-12-18T10:00:00Z')
  const at = (time: string, code: string, over = {}) =>
    mail({ subject: 'Acme security code', text: `Your code is ${code}`, receivedAt: new Date(`2026-12-18T${time}Z`), ...over })

  it('returns the newest matching code and skips old ones', async () => {
    const t = new FakeTransport([at('09:00:00', '111111'), at('10:01:00', '222222'), at('10:02:00', '333333', { folder: ALL })])
    expect(await pollForCode(async () => t, config, 'Acme', since, 1000)).toBe('333333')
    expect(t.closed).toBe(1)
  })

  it('waits for the mail to arrive', async () => {
    const t = new FakeTransport([at('09:00:00', '111111')])
    setTimeout(() => t.mails.push(at('10:01:00', '444444')), 30)
    expect(await pollForCode(async () => t, config, 'Acme', since, 5000, undefined, 5)).toBe('444444')
  })

  it('gives up on timeout and on abort', async () => {
    const t = new FakeTransport([])
    expect(await pollForCode(async () => t, config, 'Acme', since, 30, undefined, 5)).toBeNull()
    const abort = new AbortController()
    setTimeout(() => abort.abort(), 20)
    expect(await pollForCode(() => new Promise(() => {}), config, 'Acme', since, 60_000, abort.signal)).toBeNull()
  })

  it('reconnects after a dropped connection but reports a refused login', async () => {
    const t = new FakeTransport([at('10:01:00', '555555')])
    let tries = 0
    const flaky = async () => {
      if (++tries === 1) throw Object.assign(new Error('x'), { code: 'ECONNRESET' })
      return t
    }
    expect(await pollForCode(flaky, config, 'Acme', since, 5000, undefined, 5)).toBe('555555')
    const refused = async () => Promise.reject(Object.assign(new Error('x'), { authenticationFailed: true }))
    await expect(pollForCode(refused, config, 'Acme', since, 5000)).rejects.toThrow(/app password/)
  })
})

describe('verificationLink', () => {
  const links = [
    { url: 'https://td.wd3.myworkdayjobs.com/en-US/TD/activate/abc123', text: 'Verify Account' },
    { url: 'https://www.td.com/privacy', text: 'Privacy' },
    { url: 'https://td.wd3.myworkdayjobs.com/unsubscribe', text: 'Unsubscribe' }
  ]
  it('finds the verify link in a verification email', () => {
    expect(verificationLink('Verify your candidate account', 'Click below to verify your account.', links)).toBe(links[0]!.url)
  })
  it('ignores other emails and other links', () => {
    expect(verificationLink('Thanks for applying', 'We received your application.', links)).toBeNull()
    expect(verificationLink('Please confirm', 'Confirm your email.', links.slice(1))).toBeNull()
  })
})
