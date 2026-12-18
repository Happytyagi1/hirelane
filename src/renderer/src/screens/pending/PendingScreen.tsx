import { useState } from 'react'
import { PENDING_STATUSES, type Application, type ApplicationStatus } from '@shared/types'
import { Dialog } from '../../components/Dialog'
import { Empty } from '../../components/Empty'
import { FilterTabs, SearchBox } from '../../components/Filters'
import { jobCompany, matches } from '../../lib/format'
import { useFocusTarget, useNav } from '../../lib/nav'
import { STATUS } from '../../lib/status'
import { useAppData } from '../../lib/store'
import { attempt } from '../../lib/toast'
import { PendingRow } from './PendingRow'

type Filter = 'all' | ApplicationStatus

/** What needs the user comes first, then the running one, then the rest. */
const ORDER: ApplicationStatus[] = ['needs_input', 'running', 'failed', 'paused', 'queued']

export function PendingScreen() {
  const { applications } = useAppData()
  const { go } = useNav()
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState<Application | null>(null)
  const flashId = useFocusTarget(() => {
    setFilter('all')
    setQuery('')
  })

  const pending = applications.filter((a) => PENDING_STATUSES.includes(a.status))
  const rows = pending
    .filter((a) => (filter === 'all' || a.status === filter) && matches(query, a.title, a.company, a.location, a.url))
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || b.updatedAt.localeCompare(a.updatedAt))

  if (pending.length === 0) {
    return (
      <Empty title="Nothing pending">
        <p>Jobs you add wait here until they are sent.</p>
        <button className="btn" onClick={() => go('apply')}>Paste a job link</button>
      </Empty>
    )
  }

  const remove = async (app: Application) => {
    setDeleting(null)
    await attempt(() => window.hirelane.deleteApplication(app.id))
  }

  return (
    <>
      <div className="toolbar">
        <FilterTabs
          label="Status"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All', count: pending.length },
            ...ORDER.map((s) => ({ value: s, label: STATUS[s].label, count: pending.filter((a) => a.status === s).length }))
          ]}
        />
        <div className="tools">
          <SearchBox value={query} onChange={setQuery} label="Search pending" />
        </div>
      </div>
      <div className="scroll">
        {rows.length === 0 ? (
          <Empty title="No matches">
            <button className="btn" onClick={() => { setFilter('all'); setQuery('') }}>Clear filters</button>
          </Empty>
        ) : (
          <table className="table pending-table">
            <thead>
              <tr>
                <th scope="col">Job</th>
                <th scope="col">Status</th>
                <th scope="col">Updated</th>
                <th scope="col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((app) => <PendingRow key={app.id} app={app} flash={app.id === flashId} onDelete={() => setDeleting(app)} />)}
            </tbody>
          </table>
        )}
      </div>
      {deleting && (
        <Dialog
          title="Delete this application?"
          onClose={() => setDeleting(null)}
          actions={
            <>
              <button className="btn" onClick={() => setDeleting(null)}>Cancel</button>
              <button className="btn danger" onClick={() => void remove(deleting)}>Delete</button>
            </>
          }
        >
          <p>{jobCompany(deleting)} and its activity log will be removed. You can add the link again later.</p>
        </Dialog>
      )}
    </>
  )
}
