import { RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { FoundJob, JobSearch } from '@shared/types'
import { Empty } from '../../components/Empty'
import { FilterTabs, SearchBox } from '../../components/Filters'
import { formatRelative, matches } from '../../lib/format'
import { useNav } from '../../lib/nav'
import { useAppData } from '../../lib/store'
import { attempt, toast } from '../../lib/toast'
import { CompanyPageForm } from './CompanyPageForm'
import { JobRow } from './JobRow'
import { siteSearches, type Age, type Field } from './links'

const AGES: { value: string; label: string; hours: Age }[] = [
  { value: '3', label: '3 hours', hours: 3 },
  { value: '24', label: '24 hours', hours: 24 },
  { value: '72', label: '3 days', hours: 72 },
  { value: '168', label: 'Week', hours: 168 },
  { value: 'any', label: 'Any time', hours: null }
]
const SOURCES = [
  ['U of T Startup job board', 'https://jobs.entrepreneurs.utoronto.ca/jobs'],
  ['Simplify', 'https://github.com/SimplifyJobs/New-Grad-Positions'],
  ['Zapply', 'https://github.com/zapplyjobs/Canada-Jobs-2027'],
  ['Job Bank', 'https://www.jobbank.gc.ca']
] as const
const PAGE = 100

const within = (job: FoundJob, hours: Age) =>
  hours === null || (!!job.postedAt && Date.now() - Date.parse(job.postedAt) <= hours * 3_600_000)
const openSite = (url: string) => void attempt(() => window.hirelane.openExternal(url))

const DEFAULTS = { field: 'all' as Field, age: '72', place: 'canada', level: 'entry', sort: 'match', query: '' }
const STORED = 'find-filters'
const unique = (names: string[]) => [...new Set(names)].sort()

/** The choices stay for next time. The search words do not. */
function storedFilters(): typeof DEFAULTS {
  try {
    const stored = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORED) ?? '{}'), query: '' }
    return AGES.some((a) => a.value === stored.age) ? stored : DEFAULTS
  } catch {
    return DEFAULTS
  }
}

/** `place` is canada, remote, any, "province:Ontario" or "city:Toronto". */
function isIn(job: FoundJob, place: string): boolean {
  const [kind, name = ''] = place.split(':')
  if (kind === 'city') return job.cities.includes(name)
  if (kind === 'province') return job.province === name
  return place === 'any' || (job.canada && (place !== 'remote' || job.remote))
}

export function FindScreen() {
  const { settings } = useAppData()
  const { go, openApplication } = useNav()
  const [search, setSearch] = useState<JobSearch | null>(null)
  const [loading, setLoading] = useState(true)
  const [filters, setFilters] = useState(storedFilters)
  const [limit, setLimit] = useState(PAGE)
  const [applying, setApplying] = useState('')

  const set = (patch: Partial<typeof filters>) => {
    const next = { ...filters, ...patch }
    setFilters(next)
    localStorage.setItem(STORED, JSON.stringify(next))
    setLimit(PAGE)
  }

  const load = async (refresh: boolean) => {
    setLoading(true)
    const result = await attempt(() => window.hirelane.findJobs(refresh))
    if (result) setSearch(result.value)
    setLoading(false)
  }
  useEffect(() => { void load(false) }, [])

  const jobs = search?.jobs ?? []
  const [placeKind, region] = filters.place.split(':')
  // The chosen place stays in the list even when nothing is there today.
  const provinces = unique([...jobs.flatMap((j) => j.province ?? []), ...(placeKind === 'province' && region ? [region] : [])])
  const cities = unique([...jobs.flatMap((j) => j.cities), ...(placeKind === 'city' && region ? [region] : [])])
  const suitable = jobs.filter((j) =>
    (filters.field === 'all' || j.field === filters.field) &&
    isIn(j, filters.place) &&
    (filters.level === 'all' || (filters.level === 'intern') === (j.level === 'intern')) &&
    matches(filters.query, j.title, j.company, j.location, j.skills.join(' ')))
  const age = AGES.find((a) => a.value === filters.age)!.hours
  const rows = suitable.filter((j) => within(j, age))
  if (filters.sort === 'new') rows.sort((a, b) => (b.postedAt ?? '').localeCompare(a.postedAt ?? ''))

  const change = (url: string, patch: Partial<FoundJob> | null) =>
    setSearch((now) => now && { ...now, jobs: now.jobs.flatMap((j) => (j.url !== url ? [j] : patch ? [{ ...j, ...patch }] : [])) })

  const hide = (url: string) => {
    change(url, null)
    void attempt(() => window.hirelane.hideJob(url))
  }

  const apply = async (url: string) => {
    if (!settings?.hasApiKey) {
      toast.error('Add your Claude API key first.', { label: 'Open settings', run: () => go('settings') })
      return
    }
    setApplying(url)
    const result = await attempt(() => window.hirelane.addLinks(url))
    setApplying('')
    if (!result) return
    const { added, skipped } = result.value
    const id = added[0]?.id ?? skipped[0]?.existingId
    if (id) change(url, { applicationId: id })
    if (added[0]) toast.ok('Added to the queue', { label: 'Watch', run: () => go('apply') })
    else toast.error(skipped[0]?.reason ?? 'This link could not be added.')
  }

  const status = () => {
    if (loading) return 'Searching job sites. This can take up to a minute.'
    if (!search) return 'The search did not finish.'
    const missing = search.failed.length ? `Could not reach: ${search.failed.join(', ')}.` : 'Searching is free. Claude is only used when you apply.'
    return `Checked ${formatRelative(search.at).toLowerCase()}. ${missing}`
  }

  return (
    <>
      <div className="toolbar">
        <FilterTabs
          label="Posted within"
          value={filters.age}
          onChange={(value) => set({ age: value })}
          options={AGES.map(({ value, label, hours }) => ({ value, label, count: suitable.filter((j) => within(j, hours)).length }))}
        />
        <div className="tools">
          <SearchBox value={filters.query} onChange={(query) => set({ query })} label="Search jobs" />
          <select className="select" aria-label="Kind of job" value={filters.field} onChange={(e) => set({ field: e.target.value as Field })}>
            <option value="all">All roles</option>
            <option value="software">Software developer</option>
            <option value="data">Data and AI</option>
            <option value="tech">IT and other tech</option>
          </select>
          <select className="select" aria-label="Location" value={filters.place} onChange={(e) => set({ place: e.target.value })}>
            <option value="canada">All of Canada</option>
            <option value="remote">Remote in Canada</option>
            <option value="any">Any country</option>
            {cities.length > 0 && <optgroup label="City">{cities.map((c) => <option key={c} value={`city:${c}`}>{c}</option>)}</optgroup>}
            {provinces.length > 0 && <optgroup label="Province">{provinces.map((p) => <option key={p} value={`province:${p}`}>{p}</option>)}</optgroup>}
          </select>
          <select className="select" aria-label="Level" value={filters.level} onChange={(e) => set({ level: e.target.value })}>
            <option value="entry">Entry level</option>
            <option value="intern">Internships</option>
            <option value="all">Both</option>
          </select>
          <select className="select" aria-label="Sort by" value={filters.sort} onChange={(e) => set({ sort: e.target.value })}>
            <option value="match">Best match</option>
            <option value="new">Newest</option>
          </select>
        </div>
      </div>
      <div className="find-status">
        <p role="status">{status()}</p>
        <button className="btn" disabled={loading} onClick={() => void load(true)}><RefreshCw size={14} aria-hidden /> Search again</button>
      </div>
      <div className="scroll">
        {rows.length > 0 && (
          <table className="table find-table">
            <thead>
              <tr>
                <th scope="col">Job</th>
                <th scope="col">Match</th>
                <th scope="col">Posted</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, limit).map((job) => (
                <JobRow key={job.url} job={job} busy={applying === job.url} onApply={() => void apply(job.url)} onView={openApplication} onHide={() => hide(job.url)} />
              ))}
            </tbody>
          </table>
        )}
        {rows.length === 0 && search && !loading && (
          <Empty title="No jobs match">
            <p>Try a longer time or a wider location.</p>
            <button className="btn" onClick={() => set({ age: 'any', query: '', place: 'canada', field: 'all' })}>Show any time in Canada</button>
          </Empty>
        )}
        {rows.length > limit && <button className="btn find-more" onClick={() => setLimit(limit + PAGE)}>Show more ({rows.length - limit})</button>}
        <section className="find-elsewhere" aria-label="More places to search">
          <div>
            <h3>Search other sites</h3>
            <p className="hint">These don’t allow apps to search them, so they open in your browser.</p>
            <div className="site-links">
              {siteSearches(age, region ? `${region}, Canada` : 'Canada', filters.field, filters.place === 'remote').map((site) => (
                <button key={site.name} className="btn" onClick={() => openSite(site.url)}>{site.name}</button>
              ))}
            </div>
          </div>
          <div>
            <h3>Found a job there?</h3>
            <p className="hint">Enter it here and Hirelane looks for it on the company’s own site.</p>
            <CompanyPageForm onApply={(url) => void apply(url)} />
          </div>
          <p className="hint find-credits">
            Jobs come from company careers pages and:
            {SOURCES.map(([name, url]) => <button key={name} className="link-btn" onClick={() => openSite(url)}>{name}</button>)}
          </p>
        </section>
      </div>
    </>
  )
}
