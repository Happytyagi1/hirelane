import type { CompanyPage, FoundJob, JobSearch, Profile } from '@shared/types'
import type { Logs } from '../logs'
import { urlKey, type Store } from '../store'
import { COMPANY_SOURCE, onCompanySite, readDescription } from './boards'
import type { Fetcher } from './fetcher'
import { companyKey, isDescribed, judge, sameJobKey, titleLikeness, type RawJob } from './match'
import { sources } from './sources'

const FRESH_MS = 15 * 60_000
const MAX_AGE_MS = 120 * 86_400_000
const MAX_LOOKUPS = 15
const MAX_DESCRIPTIONS = 60

/** One entry per job. Earlier ones win, and later ones fill in what they lack. */
export function mergeJobs(jobs: RawJob[]): RawJob[] {
  const byKey = new Map<string, RawJob>()
  for (const job of jobs) {
    const keys = [urlKey(job.url), sameJobKey(job)]
    const known = keys.map((k) => byKey.get(k)).find(Boolean)
    if (known) {
      if (job.direct && !known.direct) Object.assign(known, { url: job.url, direct: true })
      if (job.text.length > known.text.length) known.text = job.text
      known.postedAt ??= job.postedAt
    }
    for (const key of keys) byKey.set(key, known ?? { ...job })
    // Both keys must lead to the same object.
    if (!known) byKey.set(keys[1]!, byKey.get(keys[0]!)!)
  }
  return [...new Set(byKey.values())]
}

/** Searches the job sources. Nothing here uses Claude, so it costs nothing. */
export class JobFinder {
  private found: { jobs: RawJob[]; at: number; failed: string[] } | null = null
  private searching: Promise<void> | null = null
  private pages = new Map<string, Promise<RawJob | null>>()

  constructor(private store: Store, private profile: () => Profile, private fetcher: Fetcher, private logs: Logs, private uoftPauseMs?: number) {}

  async search(refresh: boolean): Promise<JobSearch> {
    if (refresh || !this.found || Date.now() - this.found.at > FRESH_MS) {
      this.searching ??= this.collect().finally(() => { this.searching = null })
      await this.searching
    }
    return this.results()
  }

  hide(url: string): void {
    const key = urlKey(url)
    this.store.set('hiddenJobs', JSON.stringify([...this.hidden().filter((k) => k !== key), key].slice(-3000)))
  }

  /** For a job seen on LinkedIn, Indeed or anywhere else. */
  async companyPage(company: string, title: string): Promise<CompanyPage | null> {
    const job = await this.lookUp(company, title)
    return job && { url: job.url, title: job.title, company: job.company, location: job.location }
  }

  private hidden(): string[] { return JSON.parse(this.store.get('hiddenJobs') ?? '[]') as string[] }

  private lookUp(company: string, title: string): Promise<RawJob | null> {
    const key = `${companyKey(company)}|${title.toLowerCase()}`
    let page = this.pages.get(key)
    if (!page) this.pages.set(key, page = onCompanySite(this.fetcher, company, title))
    return page
  }

  private async collect(): Promise<void> {
    const startedAt = Date.now()
    this.pages.clear()
    const all = sources(this.uoftPauseMs)
    const read = await Promise.allSettled(all.map((s) => s.read(this.fetcher)))
    const failed = all.filter((_, i) => read[i]!.status === 'rejected').map((s) => s.name)
    this.logs.app.write('Job search', read.map((r, i) =>
      `${all[i]!.name}: ${r.status === 'fulfilled' ? `${r.value.length} jobs` : `FAILED ${String(r.reason)}`}`).join('\n'))
    if (failed.length === all.length) throw new Error('No job site could be reached. Check your internet connection.')

    const profile = this.profile()
    const jobs = mergeJobs(read.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])))
      .filter((j) => (!j.postedAt || startedAt - Date.parse(j.postedAt) < MAX_AGE_MS) && judge(j, profile))

    const unread = jobs.filter((j) => !isDescribed(j) && j.source === COMPANY_SOURCE).slice(0, MAX_DESCRIPTIONS)
    await Promise.all(unread.map(async (job) => { job.text = (await readDescription(this.fetcher, job).catch(() => '')) || job.text }))

    const reposts = jobs.filter((j) => !j.direct && j.company).sort((a, b) => (b.postedAt ?? '').localeCompare(a.postedAt ?? '')).slice(0, MAX_LOOKUPS)
    await Promise.all(reposts.map(async (job) => {
      const page = await this.lookUp(job.company, job.title).catch(() => null)
      if (page) Object.assign(job, { url: page.url, direct: true, text: isDescribed(job) ? job.text : page.text || job.text })
    }))
    this.found = { jobs, at: Date.now(), failed }
    this.logs.app.write('Job search finished', `${jobs.length} jobs for the profile in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`)
  }

  private results(): JobSearch {
    const { jobs, at, failed } = this.found!
    const profile = this.profile()
    const hidden = new Set(this.hidden())
    const applications = this.store.applications()
    const list = jobs.flatMap((job): FoundJob[] => {
      const verdict = judge(job, profile)
      const key = urlKey(job.url)
      if (!verdict || hidden.has(key)) return []
      const { url, title, company, location, postedAt, source, direct } = job
      const application = applications.find((a) => urlKey(a.url) === key ||
        (!!a.company && companyKey(a.company) === companyKey(company) && titleLikeness(a.title, title) >= 0.9))
      return [{ url, title, company, location, postedAt, source, direct, ...verdict, applicationId: application?.id ?? null }]
    })
    return { jobs: list.sort((a, b) => b.score - a.score), at: new Date(at).toISOString(), failed }
  }
}
