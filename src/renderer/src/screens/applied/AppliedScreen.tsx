import { useState } from 'react'
import { APPLIED_STATUSES, type Application, type ApplicationStatus } from '@shared/types'
import { Empty } from '../../components/Empty'
import { ANY_DATE, DateFilter, FilterTabs, inRange, SearchBox } from '../../components/Filters'
import { jobCompany, matches } from '../../lib/format'
import { useFocusTarget, useNav } from '../../lib/nav'
import { STATUS } from '../../lib/status'
import { useAppData } from '../../lib/store'
import { ApplicationRow } from './ApplicationRow'

type Filter = 'all' | 'no_response' | ApplicationStatus
type Sort = 'newest' | 'oldest' | 'reply' | 'company'

const sentAt = (app: Application) => app.appliedAt ?? app.updatedAt

const SORTS: Record<Sort, (a: Application, b: Application) => number> = {
  newest: (a, b) => sentAt(b).localeCompare(sentAt(a)),
  oldest: (a, b) => sentAt(a).localeCompare(sentAt(b)),
  reply: (a, b) => (b.lastReplyAt ?? '').localeCompare(a.lastReplyAt ?? ''),
  company: (a, b) => jobCompany(a).localeCompare(jobCompany(b))
}

export function AppliedScreen() {
  const { applications, updates } = useAppData()
  const { go } = useNav()
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [range, setRange] = useState(ANY_DATE)
  const [sort, setSort] = useState<Sort>('newest')
  const [openId, setOpenId] = useState<string | null>(null)

  const clear = () => {
    setFilter('all')
    setQuery('')
    setRange(ANY_DATE)
  }
  const flashId = useFocusTarget((id) => {
    clear()
    setOpenId(id)
  })

  const applied = applications.filter((a) => APPLIED_STATUSES.includes(a.status))
  const inFilter = (app: Application, value: Filter) =>
    value === 'all' || (value === 'no_response' ? app.noResponse : app.status === value)
  const rows = applied
    .filter((a) => inFilter(a, filter) && inRange(sentAt(a), range) && matches(query, a.title, a.company, a.location))
    .sort(SORTS[sort])

  if (applied.length === 0) {
    return (
      <Empty title="No applications sent yet">
        <p>Each one lands here with the resume that was used.</p>
        <button className="btn" onClick={() => go('apply')}>Paste a job link</button>
      </Empty>
    )
  }

  const options = (['all', ...APPLIED_STATUSES, 'no_response'] as Filter[]).map((value) => ({
    value,
    label: value === 'all' ? 'All' : value === 'no_response' ? 'No response' : STATUS[value].label,
    count: applied.filter((a) => inFilter(a, value)).length
  }))

  return (
    <>
      <div className="toolbar">
        <FilterTabs label="Status" value={filter} onChange={setFilter} options={options} />
        <div className="tools">
          <SearchBox value={query} onChange={setQuery} label="Search applied" />
          <DateFilter value={range} onChange={setRange} label="Applied date" />
          <select className="select" aria-label="Sort by" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="reply">Latest reply</option>
            <option value="company">Company A to Z</option>
          </select>
        </div>
      </div>
      <div className="scroll">
        {rows.length === 0 ? (
          <Empty title="No matches"><button className="btn" onClick={clear}>Clear filters</button></Empty>
        ) : (
          <table className="table applied-table">
            <thead>
              <tr>
                <th scope="col"><span className="sr-only">Details</span></th>
                <th scope="col">Job</th>
                <th scope="col">Location</th>
                <th scope="col">Applied</th>
                <th scope="col">Status</th>
                <th scope="col">Documents</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((app) => (
                <ApplicationRow
                  key={app.id}
                  app={app}
                  updates={updates}
                  open={app.id === openId}
                  flash={app.id === flashId}
                  onToggle={() => setOpenId(app.id === openId ? null : app.id)}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  )
}
