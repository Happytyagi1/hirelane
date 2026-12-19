import { isWebLink } from '../net'
import { EMPLOYERS, readBoard } from './boards'
import { decodeHtml, plainText, type Fetcher } from './fetcher'
import { fieldOf, inCanada, type RawJob } from './match'

type Json = Record<string, any>
const HOUR = 3_600_000

/** Sites that repost jobs. A link there is not the employer's own page. */
const REPOSTS = /(^|\.)(indeed|linkedin|simplyhired|ziprecruiter|glassdoor|talent|monster|jooble|jobillico|careerbeacon|workopolis|neuvoo|adzuna|agcareers|jobbank\.gc|careerjet|eluta|jobboom|jobs\.ca)\b/i
export const isRepost = (url: string): boolean => !isWebLink(url) || REPOSTS.test(new URL(url).hostname)

export interface Source {
  name: string
  read(fetcher: Fetcher): Promise<RawJob[]>
}

// ---------- Company career pages ----------

const companies: Source = {
  name: 'Company careers pages',
  async read(fetcher) {
    const boards = await Promise.allSettled(EMPLOYERS.map(([ats, slug, name]) => readBoard(fetcher, ats, slug, name)))
    const read = boards.filter((b) => b.status === 'fulfilled')
    if (!read.length) throw new Error('No careers page could be read')
    return read.flatMap((b) => b.value).filter((j) => inCanada(j.location))
  }
}

// ---------- U of T Startup job board ----------

/** The board's robots.txt allows its pages at one request a second. Its separate API is off limits, so it is not used. */
const UOFT = 'https://jobs.entrepreneurs.utoronto.ca/jobs'
const UOFT_SEARCHES: [query: string, entryLevel: boolean][] = [['software', true], ['developer', true], ['engineer', true], ['data', true], ['software developer', false], ['data analyst', false]]

export function parseUoft(html: string): RawJob[] {
  const data = /id="__NEXT_DATA__"[^>]*>([^]*?)<\/script>/.exec(html)?.[1]
  const found = data && ((JSON.parse(data) as Json)['props']?.pageProps?.initialState?.jobs?.found as Json[] | undefined)
  if (!found) throw new Error('The U of T page has changed')
  return found.filter((j) => j['url'] && j['seniority'] !== 'senior').map((j) => ({
    url: j['url'], title: j['title'], company: j['organization']?.name ?? '', location: (j['locations'] ?? []).join('; '),
    postedAt: j['createdAt'] ? new Date(j['createdAt'] * 1000).toISOString() : null,
    source: 'U of T Startups', direct: !isRepost(j['url']),
    text: [...(j['skills'] ?? []), j['seniority'] === 'entry_level' ? 'Entry level' : ''].filter(Boolean).join(', ')
  }))
}

const uoft = (pauseMs: number): Source => ({
  name: 'U of T Startups',
  async read(fetcher) {
    const jobs: RawJob[] = []
    for (const [index, [query, entryLevel]] of UOFT_SEARCHES.entries()) {
      if (index) await new Promise((r) => setTimeout(r, pauseMs))
      const url = new URL(UOFT)
      url.searchParams.set('q', query)
      if (entryLevel) url.searchParams.set('filter', Buffer.from(JSON.stringify({ seniority: ['entry_level'] })).toString('base64'))
      jobs.push(...parseUoft(await fetcher.text(url.href)))
    }
    return jobs
  }
})

// ---------- Simplify ----------

const simplify: Source = {
  name: 'Simplify',
  async read(fetcher) {
    const list = await fetcher.json<Json[]>('https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/.github/scripts/listings.json')
    return list.filter((j) => j['active'] && j['is_visible'] !== false && j['url']).map((j) => ({
      url: j['url'], title: j['title'], company: j['company_name'], location: (j['locations'] ?? []).join('; '),
      postedAt: new Date(j['date_posted'] * 1000).toISOString(), source: 'Simplify', direct: !isRepost(j['url']),
      // The whole list is for new graduates.
      text: 'New grad'
    }))
  }
}

// ---------- Zapply ----------

const AGE: Record<string, number> = { m: HOUR / 60, h: HOUR, d: 24 * HOUR, w: 168 * HOUR, mo: 720 * HOUR }

export function parseZapply(markdown: string, now: number): RawJob[] {
  const jobs: RawJob[] = []
  for (const [, company, title, location, age, url] of markdown.matchAll(/^\| \*\*(.+?)\*\* \| (.+?) \| (.+?) \| (\S+) \|.*\]\((https?:\/\/[^)\s]+)\) \|/gm)) {
    const ago = /^(\d+)(mo|m|h|d|w)$/.exec(age!)
    const time = ago ? now - Number(ago[1]) * AGE[ago[2]!]! : Date.parse(age!)
    jobs.push({
      url: url!, title: decodeHtml(title!), company: decodeHtml(company!), location: location!, canada: true,
      postedAt: Number.isFinite(time) ? new Date(time).toISOString() : null, source: 'Zapply', direct: !isRepost(url!), text: ''
    })
  }
  return jobs
}

const zapply: Source = {
  name: 'Zapply',
  async read(fetcher) {
    const jobs = parseZapply(await fetcher.text('https://raw.githubusercontent.com/zapplyjobs/Canada-Jobs-2027/HEAD/README.md'), Date.now())
    if (!jobs.length) throw new Error('The Zapply list has changed')
    return jobs
  }
}

// ---------- Job Bank (Government of Canada), which also carries postings from Indeed and others ----------

const JOB_BANK_SEARCHES = ['software developer', 'software engineer', 'web developer', 'computer programmer', 'junior developer', 'data analyst', 'data engineer', 'data scientist', 'business intelligence', 'IT support']
const jobBankFeed = (query: string) =>
  `https://www.jobbank.gc.ca/jobsearch/feed/jobSearchRSSfeed?${new URLSearchParams({ searchstring: query, locationstring: '', fage: '30', sort: 'D', rows: '100' })}`

export function parseJobBank(feed: string): RawJob[] {
  return [...feed.matchAll(/<entry>([^]*?)<\/entry>/g)].flatMap(([, entry]) => {
    const pick = (pattern: RegExp) => decodeHtml(pattern.exec(entry!)?.[1] ?? '').trim()
    const url = pick(/<link[^>]*href="([^"]+)"/)
    const title = pick(/<title[^>]*>(?:<!\[CDATA\[)?([^]*?)(?:\]\]>)?<\/title>/)
    const posted = Date.parse(pick(/<updated>([^<]+)</))
    // The posting is fetched later, so only Job Bank's own links count.
    if (!title || !isWebLink(url) || !/(^|\.)jobbank\.gc\.ca$/.test(new URL(url).hostname)) return []
    return [{
      url, title: title[0]!.toUpperCase() + title.slice(1), company: pick(/Employer:<\/strong>\s*([^<\]]+)/),
      location: pick(/Location:<\/strong>\s*([^<\]]+)/).replace(/\s*\((\w\w)\)/, ', $1'), canada: true,
      postedAt: Number.isFinite(posted) ? new Date(posted).toISOString() : null, source: 'Job Bank', direct: false, text: ''
    }]
  })
}

/** Reads the posting itself: the requirements, and the site it came from. */
export function parseJobBankPosting(job: RawJob, html: string): RawJob {
  const link = /<a\b(?=[^>]*id="externalJobLink")[^>]*href="([^"]+)"/.exec(html)?.[1]
  const found = decodeHtml(link ?? '')
  const url = isWebLink(found) ? found : job.url
  return {
    ...job, url, direct: url === found && !isRepost(url), text: plainText(/<main\b[^]*?<\/main>/.exec(html)?.[0] ?? '').slice(0, 8000),
    source: /(^|\.)indeed\./.test(new URL(url).hostname) ? 'Indeed, through Job Bank' : job.source
  }
}

const jobBank: Source = {
  name: 'Job Bank',
  async read(fetcher) {
    const feeds = await Promise.all(JOB_BANK_SEARCHES.map((query) => fetcher.text(jobBankFeed(query))))
    const unique = [...new Map(feeds.flatMap(parseJobBank).map((j) => [j.url, j])).values()].filter((j) => fieldOf(j.title))
    return Promise.all(unique.slice(0, 60).map(async (job) => {
      try { return parseJobBankPosting(job, await fetcher.text(job.url)) } catch { return job }
    }))
  }
}

/** Best sources first: when two list the same job, the earlier one wins. */
export const sources = (uoftPauseMs = 1100): Source[] => [companies, uoft(uoftPauseMs), simplify, zapply, jobBank]
