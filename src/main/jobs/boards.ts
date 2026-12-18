import { plainText, type Fetcher } from './fetcher'
import { boardNames, inCanada, titleLikeness, type RawJob } from './match'

export type Ats = 'greenhouse' | 'lever' | 'ashby' | 'smartrecruiters' | 'workable'

export const COMPANY_SOURCE = 'Company careers page'

const onAts = (ats: Ats, names: Record<string, string>) =>
  Object.entries(names).map(([slug, name]): [Ats, string, string] => [ats, slug, name])

/** Employers with software jobs in Canada that publish an official job feed. */
export const EMPLOYERS: [Ats, string, string][] = [
  ...onAts('greenhouse', {
    hootsuite: 'Hootsuite', faire: 'Faire', d2l: 'D2L', stripe: 'Stripe', databricks: 'Databricks', affirm: 'Affirm',
    instacart: 'Instacart', mongodb: 'MongoDB', okta: 'Okta', robinhood: 'Robinhood', samsara: 'Samsara', coinbase: 'Coinbase',
    gitlab: 'GitLab', asana: 'Asana', dropbox: 'Dropbox', lyft: 'Lyft', doordashcanada: 'DoorDash', block: 'Block',
    tenstorrent: 'Tenstorrent', geotab: 'Geotab', scaleai: 'Scale AI', reddit: 'Reddit', pinterest: 'Pinterest', twilio: 'Twilio'
  }),
  ...onAts('lever', { waabi: 'Waabi', achievers: 'Achievers', veeva: 'Veeva' }),
  ...onAts('ashby', {
    cohere: 'Cohere', wealthsimple: 'Wealthsimple', '1password': '1Password', float: 'Float', ramp: 'Ramp', vanta: 'Vanta',
    koho: 'KOHO', jobber: 'Jobber', ideogram: 'Ideogram', 'super.com': 'Super.com'
  })
]

type Json = Record<string, any>

const iso = (value: unknown): string | null => {
  const time = typeof value === 'number' ? value : Date.parse(String(value ?? ''))
  return Number.isFinite(time) && time > 0 ? new Date(time).toISOString() : null
}

/** All open jobs on one careers board. Throws when the board does not exist. */
export async function readBoard(fetcher: Fetcher, ats: Ats, slug: string, company: string): Promise<RawJob[]> {
  const job = (url: string, title: string, location: string, postedAt: unknown, text = '', name = company): RawJob =>
    ({ url, title: title.trim(), company: name, location, postedAt: iso(postedAt), source: COMPANY_SOURCE, direct: true, text })
  switch (ats) {
    case 'greenhouse': {
      const data = await fetcher.json<Json>(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`)
      return (data['jobs'] as Json[]).map((j) => job(j['absolute_url'], j['title'], j['location']?.name ?? '', j['first_published'] ?? j['updated_at']))
    }
    case 'lever': {
      const data = await fetcher.json<Json[]>(`https://api.lever.co/v0/postings/${slug}?mode=json`)
      return data.map((j) => {
        const places = [...(j['categories']?.allLocations ?? [j['categories']?.location]), j['country'] === 'CA' ? 'Canada' : '']
        const parts = [j['descriptionPlain'], ...(j['lists'] ?? []).map((l: Json) => plainText(`${l['text']} ${l['content']}`)), j['additionalPlain']]
        return job(j['hostedUrl'], j['text'], places.filter(Boolean).join('; '), Number(j['createdAt']), parts.filter(Boolean).join('\n'))
      })
    }
    case 'ashby': {
      const data = await fetcher.json<Json>(`https://api.ashbyhq.com/posting-api/job-board/${slug}`)
      return (data['jobs'] as Json[]).filter((j) => j['isListed'] !== false).map((j) => job(j['jobUrl'], j['title'],
        [j['location'], ...(j['secondaryLocations'] ?? []).map((l: Json) => l['location'])].filter(Boolean).join('; '), j['publishedAt'], j['descriptionPlain'] ?? ''))
    }
    case 'smartrecruiters': {
      const data = await fetcher.json<Json>(`https://api.smartrecruiters.com/v1/companies/${slug}/postings?limit=100`)
      // Unknown names get an empty list instead of an error.
      if (!data['totalFound']) throw new Error('No such board')
      return (data['content'] as Json[]).map((j) =>
        job(`https://jobs.smartrecruiters.com/${j['company'].identifier}/${j['id']}`, j['name'], j['location']?.fullLocation ?? '', j['releasedDate'], '', j['company'].name))
    }
    case 'workable': {
      const data = await fetcher.json<Json>(`https://apply.workable.com/api/v1/widget/accounts/${slug}`)
      return (data['jobs'] as Json[]).map((j) =>
        job(j['url'], j['title'], [j['city'], j['state'], j['country']].filter(Boolean).join(', '), j['published_on'] ?? j['created_at'], '', data['name']))
    }
  }
}

/** Greenhouse lists have no descriptions, so they are read one at a time for promising jobs. */
export async function readDescription(fetcher: Fetcher, job: RawJob): Promise<string> {
  const slug = EMPLOYERS.find(([ats, , name]) => ats === 'greenhouse' && name === job.company)?.[1]
  const id = /(?:jobs\/|gh_jid=)(\d{5,})/.exec(job.url)?.[1]
  if (!slug || !id) return ''
  const data = await fetcher.json<Json>(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs/${id}`)
  // The HTML is itself escaped, so it takes two passes.
  return plainText(plainText(String(data['content'] ?? '')))
}

const ALL: Ats[] = ['greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workable']

/** Looks for a job on the employer's own careers board. Only a clearly matching title counts. */
export async function onCompanySite(fetcher: Fetcher, company: string, title: string): Promise<RawJob | null> {
  const names = boardNames(company)
  const known = EMPLOYERS.filter(([, , name]) => boardNames(name)[0] === names[0])
  const tries: [Ats, string][] = known.length
    ? known.map(([ats, slug]) => [ats, slug])
    : names.flatMap((name) => ALL.map((ats): [Ats, string] => [ats, name]))
  const found = await Promise.all(tries.map(([ats, slug]) => readBoard(fetcher, ats, slug, company).catch(() => [])))
  return found.flat()
    .map((job) => ({ job, like: titleLikeness(job.title, title) }))
    .filter(({ like }) => like >= 0.75)
    .sort((a, b) => b.like - a.like || Number(inCanada(b.job.location)) - Number(inCanada(a.job.location)))[0]?.job ?? null
}
