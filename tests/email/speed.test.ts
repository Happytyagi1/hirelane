import { expect, it } from 'vitest'
import { extractCode } from '../../src/main/email/code'
import { isLikelyJobMail, worthDownloading } from '../../src/main/email/prefilter'
import { classifyByRules } from '../../src/main/email/rules'
import { htmlToText, tidy, withoutQuotes } from '../../src/main/email/text'
import { mail } from './helpers'

const companies = Array.from({ length: 200 }, (_, i) => `Company ${i} Inc.`)
const ctx = { ownAddress: 'me@example.com', companies }

it.each(['<', '<br', '<style', 'a', '1', '1 ', 'code ', 'a ', '\n', 'On ', 'not ', 'your ', 'if ', 'thanks '])('hostile mail made of %j does not freeze the app', (piece) => {
  const start = performance.now()
  const html = piece.repeat(Math.ceil((256 * 1024) / piece.length))
  tidy(htmlToText(html))
  const text = html.slice(0, 20_000)
  withoutQuotes(text)
  classifyByRules({ subject: text.slice(0, 500), text })
  isLikelyJobMail(mail({ subject: `interview ${text.slice(0, 480)}`, text }), ctx)
  extractCode('code', text)
  expect(performance.now() - start).toBeLessThan(1500)
})

it('filters a large mailbox quickly', () => {
  const mails = Array.from({ length: 3000 }, (_, i) => mail({ fromName: 'Some Shop', fromAddress: 'a@shop.com', subject: `Order ${i} shipped today` }))
  const start = performance.now()
  for (const m of mails) worthDownloading(m, ctx)
  expect(performance.now() - start).toBeLessThan(3000)
})
