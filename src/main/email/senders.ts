import type { Envelope } from './types'

/** Applicant tracking, assessment and scheduling services that write on an employer's behalf. */
const ATS_DOMAINS = [
  'greenhouse.io', 'greenhouse-mail.io', 'lever.co', 'ashbyhq.com', 'myworkday.com', 'myworkdayjobs.com',
  'workday.com', 'icims.com', 'smartrecruiters.com', 'jobvite.com', 'taleo.net', 'bamboohr.com',
  'workable.com', 'workablemail.com', 'successfactors.com', 'successfactors.eu', 'sapsf.com', 'sapsf.eu',
  'recruitee.com', 'breezy.hr', 'breezy-mail.com', 'teamtailor.com', 'teamtailor-mail.com', 'applytojob.com',
  'jazz.co', 'jazzhr.com', 'ats.rippling.com', 'avature.net', 'eightfold.ai', 'brassring.com',
  'pinpointhq.com', 'comeet.co', 'comeet-notifications.com', 'phenompeople.com', 'oraclecloud.com',
  'ultipro.com', 'dayforce.com', 'njoyn.com', 'paylocity.com', 'fountain.com', 'gem.com',
  'hackerrank.com', 'hackerrankforwork.com', 'codesignal.com', 'codility.com', 'hirevue.com',
  'karat.com', 'goodtime.io', 'modernloop.io'
]

const FAMILIES = [
  'greenhouse', 'lever', 'ashby', 'workday', 'icims', 'smartrecruiters', 'jobvite', 'taleo', 'bamboohr',
  'workable', 'successfactors', 'recruitee', 'breezy', 'teamtailor', 'jazzhr', 'rippling', 'avature', 'eightfold'
]

export function domainOf(address: string): string {
  return address.slice(address.lastIndexOf('@') + 1).toLowerCase()
}

export function isAts(address: string): boolean {
  const domain = domainOf(address)
  return ATS_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`))
}

/** "acme.myworkdayjobs.com" and "acme@myworkday.com" are both "workday". */
export function atsFamily(hostOrAddress: string): string | null {
  const host = domainOf(hostOrAddress)
  if (!isAts(host)) return null
  if (/sapsf\.(com|eu)$/.test(host)) return 'successfactors'
  return FAMILIES.find((f) => host.includes(f)) ?? null
}

export function formatFrom(mail: Envelope): string {
  return mail.fromName ? `${mail.fromName} <${mail.fromAddress}>` : mail.fromAddress
}
