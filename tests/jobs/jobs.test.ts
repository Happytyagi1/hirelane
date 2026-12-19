import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { onCompanySite } from '../../src/main/jobs/boards'
import { Fetcher } from '../../src/main/jobs/fetcher'
import { JobFinder, mergeJobs } from '../../src/main/jobs/finder'
import { boardNames, citiesOf, inCanada, judge, fieldOf, levelOf, provinceOf, titleLikeness, yearsAsked, type RawJob } from '../../src/main/jobs/match'
import { isRepost, parseJobBank, parseJobBankPosting, parseUoft, parseZapply } from '../../src/main/jobs/sources'
import { Logs } from '../../src/main/logs'
import { Store } from '../../src/main/store'
import { profile } from '../documents/fixture'

const NOW = Date.parse('2026-12-18T18:00:00Z')
const raw = (extra: Partial<RawJob> = {}): RawJob => ({
  url: 'https://jobs.test/1', title: 'Junior Software Developer', company: 'Northgate', location: 'Toronto, ON',
  postedAt: '2026-12-18T15:00:00Z', source: 'Test', direct: true, text: 'Python, React, SQL and Docker', ...extra
})

/** Answers from a table instead of the internet. */
class FakeFetcher extends Fetcher {
  asked: string[] = []
  constructor(private pages: Record<string, unknown>) { super() }
  override async text(url: string): Promise<string> {
    this.asked.push(url)
    const key = Object.keys(this.pages).find((k) => url.startsWith(k))
    if (!key) throw new Error(`404 ${url}`)
    const page = this.pages[key]
    return typeof page === 'string' ? page : JSON.stringify(page)
  }
}

describe('which jobs count', () => {
  it.each(['Junior Software Developer', 'Full-Stack Engineer', 'Développeur web', 'SWE, New Grad'])('%s is software', (t) => expect(fieldOf(t)).toBe('software'))
  it.each(['Data Analyst', 'Junior Data Engineer', 'BI Developer', 'ETL Developer', 'Associate Marketing Data Analyst', 'Data & Analytics Graduate', 'Data Science Associate', 'Analytics Engineer', 'Reporting Analyst', 'Machine Learning Engineer', 'Junior AI Engineer', 'Database Analyst'])('%s is data', (t) => expect(fieldOf(t)).toBe('data'))
  it.each(['QA Analyst', 'DevOps Engineer', 'IT Support Specialist'])('%s is other tech', (t) => expect(fieldOf(t)).toBe('tech'))
  it.each(['Business Developer', 'Account Executive, Software', 'Registered Nurse', 'Mechanical Engineer', 'Data Entry Clerk', 'Data Center Technician', 'Data Annotation Analyst'])('%s is not', (t) => expect(fieldOf(t)).toBeNull())

  it.each([
    ['Junior Developer', '', 'entry'], ['Software Engineer I', '', 'entry'], ['Software Engineer, New Grad 2027', '', 'entry'],
    ['Associate Software Engineer', '5+ years of experience', 'entry'], ['Software Developer Co-op, Summer 2027', '', 'intern'],
    ['Software Engineer, Entry-Level (Graduating Summer 2027)', '', 'entry'], ['Junior Developer Co-op', '', 'intern'], ['Software Developer', '', 'unstated'], ['Software Developer', '1-2 years of experience', 'entry'],
    ['Software Developer', 'You have 5+ years of professional experience', null], ['Senior Developer', '', null], ['Software Engineer II', '', null],
    ['Software Engineering Manager', '', null], ['Associate Director, Software', '', null], ['PhD Software Intern', '', null]
  ] as const)('%s (%s) is %s', (title, text, level) => expect(levelOf(title, text)).toBe(level))

  it('reads the years of experience, not the age of the company', () => {
    expect(yearsAsked('We have been in business for 25 years. You bring 3 to 5 years of relevant experience.')).toBe(3)
    expect(yearsAsked('Founded 10 years ago.')).toBeNull()
  })

  it('knows Canadian places from similar ones', () => {
    for (const place of ['Toronto, ON', 'Remote (Canada)', 'Montréal', 'Austin, TX; Waterloo, ON', 'Vancouver, BC, Canada']) expect(inCanada(place)).toBe(true)
    for (const place of ['Vancouver, WA', 'London, UK', 'Remote in USA', 'Waterloo, IA', 'San Francisco, CA']) expect(inCanada(place)).toBe(false)
    expect(provinceOf('Guelph, ON')).toBe('Ontario')
    expect(citiesOf('Toronto, ON; London, UK; Montréal, QC')).toEqual(['Toronto', 'Montreal'])
    expect(citiesOf('Richmond Hill, ON')).toEqual(['Richmond Hill'])
    expect(citiesOf('North York, ON')).toEqual(['Toronto'])
    expect(judge(raw({ location: 'Remote in Canada' }), profile, NOW)).toMatchObject({ remote: true, cities: [] })
  })
})

it('ranks a closer match higher', () => {
  const score = (extra: Partial<RawJob>) => judge(raw(extra), profile, NOW)!.score
  const best = score({})
  expect(best).toBeGreaterThanOrEqual(75)
  for (const worse of [{ title: 'Software Developer' }, { title: 'Junior QA Analyst' }, { text: 'You know COBOL and Fortran on mainframe systems.' }, { location: 'Austin, TX' }, { postedAt: '2026-11-01T00:00:00Z' }]) {
    expect(score(worse)).toBeLessThan(best)
  }
  expect(judge(raw(), profile, NOW)!.skills).toEqual(expect.arrayContaining(['Python', 'React', 'SQL', 'Docker']))
})

describe('reading the sources', () => {
  it('U of T', () => {
    const state = { props: { pageProps: { initialState: { jobs: { found: [{
      title: 'Junior Software Developer', url: 'https://startup.test/jobs/1', organization: { name: 'Startup' }, locations: ['Toronto, ON, Canada'],
      createdAt: NOW / 1000, seniority: 'entry_level', skills: ['React']
    }, { title: 'Developer', url: 'https://startup.test/jobs/2', seniority: 'senior' }] } } } } }
    const jobs = parseUoft(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(state)}</script>`)
    expect(jobs).toEqual([expect.objectContaining({ company: 'Startup', postedAt: '2026-12-18T18:00:00.000Z', direct: true, text: 'React, Entry level' })])
    expect(() => parseUoft('<html></html>')).toThrow(/changed/)
  })

  it('Zapply', () => {
    const jobs = parseZapply(['| Company | Role | Location | Posted | Visa | Apply |', '|---|---|---|---|---|---|',
      '| **Bank &amp; Co** | Java Developer | Toronto, ON | 3h | ✅ Sponsor | [<img src="images/apply.png" width="100" alt="Apply">](https://bank.wd3.myworkdayjobs.com/x/job/1?utm_source=zapply) |'].join('\n'), NOW)
    expect(jobs).toEqual([expect.objectContaining({ company: 'Bank & Co', title: 'Java Developer', canada: true, direct: true, postedAt: '2026-12-18T15:00:00.000Z' })])
  })

  it('Job Bank, with the site a posting came from', () => {
    const [job] = parseJobBank(`<feed><title>x</title><entry><title type="html"><![CDATA[software developer]]></title>
      <link rel="alternate" href="https://www.jobbank.gc.ca/jobsearch/jobposting/5"/><updated>2026-12-18T08:00:00Z</updated>
      <summary><![CDATA[<strong>Location:</strong> Oakville (ON)  <br /><strong>Employer:</strong> Maple Inc.<br />]]></summary></entry></feed>`)
    expect(job).toMatchObject({ title: 'Software developer', company: 'Maple Inc.', location: 'Oakville, ON', direct: false })
    expect(parseJobBankPosting(job!, '<main>Uses <b>SQL</b></main><a href="https://ca.indeed.com/viewjob?jk=1&amp;sid=2" id="externalJobLink">x</a>'))
      .toMatchObject({ url: 'https://ca.indeed.com/viewjob?jk=1&sid=2', source: 'Indeed, through Job Bank', direct: false, text: 'Uses SQL' })
    expect(parseJobBankPosting(job!, '<a id="externalJobLink" href="https://maple.test/jobs/1">x</a>').direct).toBe(true)
  })

  it('tells reposts from company pages', () => {
    for (const u of ['https://ca.indeed.com/viewjob?jk=1', 'https://www.linkedin.com/jobs/view/1', 'https://www.talent.com/view?id=1']) expect(isRepost(u)).toBe(true)
    for (const u of ['https://jobs.lever.co/waabi/1', 'https://talentcorp.wd1.myworkdayjobs.com/1']) expect(isRepost(u)).toBe(false)
  })
})

it('lists a job once and keeps the company link', () => {
  const merged = mergeJobs([
    raw({ url: 'https://ca.indeed.com/viewjob?jk=1', direct: false, company: 'Northgate Inc.', text: '' }),
    raw({ url: 'https://northgate.test/jobs/1?utm_source=x' }), raw({ url: 'https://northgate.test/jobs/1', title: 'Other title' }), raw({ location: 'Calgary, AB', url: 'https://northgate.test/jobs/2' })
  ])
  expect(merged.map((j) => j.url)).toEqual(['https://northgate.test/jobs/1?utm_source=x', 'https://northgate.test/jobs/2'])
  expect(merged[0]).toMatchObject({ direct: true, text: 'Python, React, SQL and Docker' })
})

it('treats "Engineer 1" and "Engineer I" as one job and keeps the fuller description', () => {
  const merged = mergeJobs([raw({ title: 'Software Engineer 1', text: 'New grad' }), raw({ title: 'Software Engineer I', url: 'https://jobs.test/2' })])
  expect(merged).toEqual([expect.objectContaining({ text: 'Python, React, SQL and Docker' })])
})

describe('finding the job on the company site', () => {
  it('matches names and titles carefully', () => {
    expect(boardNames('Maple Leaf Technologies Inc.')).toEqual(['mapleleaf', 'maple-leaf', 'mapleleaftechnologiesinc'])
    expect(titleLikeness('Jr. Fullstack Developer (Remote)', 'Junior Full-Stack Developer')).toBe(1)
    expect(titleLikeness('Software Developer', 'Senior Product Designer')).toBe(0)
  })

  it('takes only a clearly matching job', async () => {
    const fetcher = new FakeFetcher({ 'https://api.lever.co/v0/postings/maple?': [
      { hostedUrl: 'https://jobs.lever.co/maple/1', text: 'Sales Manager', categories: {}, createdAt: NOW },
      { hostedUrl: 'https://jobs.lever.co/maple/2', text: 'Software Developer, Web', categories: { location: 'Toronto' }, createdAt: NOW }
    ] })
    expect((await onCompanySite(fetcher, 'Maple Inc.', 'Web Software Developer'))?.url).toBe('https://jobs.lever.co/maple/2')
    expect(await onCompanySite(fetcher, 'Maple Inc.', 'Data Scientist')).toBeNull()
  })
})

describe('the search', () => {
  const dir = mkdtempSync(join(tmpdir(), 'hirelane-jobs-'))
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('goes on when a source is down, marks applied jobs and forgets hidden ones', async () => {
    const simplify = ['One', 'Two', 'Three'].map((name, i) => ({
      active: true, title: 'Software Engineer, New Grad', company_name: name, url: `https://${name}.test/jobs/${i}`, locations: ['Toronto, ON, Canada'], date_posted: Date.now() / 1000 - 3600
    }))
    const broken = [{ ...simplify[0], company_name: 'Broken', url: 'https://' }, { ...simplify[0], company_name: 'Script', url: 'javascript:alert(1)' }]
    const fetcher = new FakeFetcher({ 'https://raw.githubusercontent.com/SimplifyJobs': [...broken, ...simplify] })
    const store = new Store(':memory:', () => 14)
    const applied = store.addApplication('https://one.test/jobs/0')
    const finder = new JobFinder(store, () => profile, fetcher, new Logs(dir), 0)
    finder.hide('https://two.test/jobs/1')

    const { jobs, failed } = await finder.search(false)
    expect(jobs.map((j) => [j.company, j.applicationId])).toEqual([['One', applied.id], ['Three', null]])
    expect(failed).toEqual(['Company careers pages', 'U of T Startups', 'Zapply', 'Job Bank'])

    const asked = fetcher.asked.length
    await finder.search(false)
    expect(fetcher.asked.length).toBe(asked)
  })
})

// Reads the real sites and writes what it found: LIVE=jobs.txt npx vitest run tests/jobs
it.runIf(process.env['LIVE'])('finds jobs on the real sites', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hirelane-live-'))
  const startedAt = Date.now()
  const finder = new JobFinder(new Store(':memory:', () => 14), () => profile, new Fetcher(), new Logs(dir))
  const { jobs, failed } = await finder.search(true)
  const count = (pick: (j: (typeof jobs)[number]) => unknown) => {
    const totals: Record<string, number> = {}
    for (const j of jobs) totals[String(pick(j))] = (totals[String(pick(j))] ?? 0) + 1
    return totals
  }
  const canada = jobs.filter((j) => j.canada && j.level !== 'intern')
  const recent = [3, 24, 72, 168].map((h) => canada.filter((j) => j.postedAt && Date.now() - Date.parse(j.postedAt) <= h * 3_600_000).length)
  writeFileSync(process.env['LIVE']!, [
    `${((Date.now() - startedAt) / 1000).toFixed(1)}s, ${jobs.length} jobs, ${canada.length} entry level in Canada, within 3 h, 24 h, 3 days, week: ${recent}, failed: ${failed}`,
    ...[count((j) => j.source), count((j) => j.field), count((j) => j.level), count((j) => j.direct)].map((c) => JSON.stringify(c)),
    ...jobs.map((j) => [j.score, j.field, j.level, j.title, j.company, j.location, j.postedAt?.slice(0, 16), j.source, j.skills.join(','), j.url].join(' | '))
  ].join('\n'))
  rmSync(dir, { recursive: true, force: true })
  expect(failed).toEqual([])
}, 180_000)
