import { Mail } from 'lucide-react'
import { useState } from 'react'
import type { EmailUpdate } from '@shared/types'
import { Empty } from '../../components/Empty'
import { ANY_DATE, DateFilter, FilterTabs, inRange, SearchBox } from '../../components/Filters'
import { matches } from '../../lib/format'
import { useNav } from '../../lib/nav'
import { useAppData } from '../../lib/store'
import { EmailStatus } from './EmailStatus'
import { NoResponseList } from './NoResponseList'
import { UpdateItem } from './UpdateItem'

type Tab = 'all' | 'important' | 'interview' | 'none' | 'rejected'

const IN_TAB: Record<Exclude<Tab, 'none'>, (update: EmailUpdate) => boolean> = {
  all: () => true,
  important: (u) => u.important,
  interview: (u) => u.category === 'interview',
  rejected: (u) => u.category === 'rejection'
}

export function UpdatesScreen() {
  const { updates, applications, email } = useAppData()
  const { go } = useNav()
  const [tab, setTab] = useState<Tab>('all')
  const [query, setQuery] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [range, setRange] = useState(ANY_DATE)

  const silent = applications.filter((a) => a.noResponse)
  const count = (value: Exclude<Tab, 'none'>) => updates.filter(IN_TAB[value]).length
  const shown = tab === 'none' ? [] : updates
    .filter((u) => IN_TAB[tab](u) && (!unreadOnly || !u.read) && inRange(u.receivedAt, range) && matches(query, u.company, u.subject, u.summary, u.from))
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
  const silentShown = silent.filter((a) => inRange(a.appliedAt, range) && matches(query, a.company, a.title, a.location))
  const filtered = !!query || unreadOnly || range.preset !== 'any'

  return (
    <>
      {email.connected ? <EmailStatus email={email} /> : (
        <div className="setup wide">
          <Mail size={18} aria-hidden />
          <div>
            <h3>Connect your email</h3>
            <p>Hirelane reads replies from employers and sorts them here.</p>
          </div>
          <button className="btn primary" onClick={() => go('settings')}>Open settings</button>
        </div>
      )}
      <div className="toolbar">
        <FilterTabs
          label="Category"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'all', label: 'All', count: count('all') },
            { value: 'important', label: 'Important', count: count('important') },
            { value: 'interview', label: 'Interviews', count: count('interview') },
            { value: 'none', label: 'No response', count: silent.length },
            { value: 'rejected', label: 'Rejected', count: count('rejected') }
          ]}
        />
        <div className="tools">
          <SearchBox value={query} onChange={setQuery} label="Search updates" />
          <DateFilter value={range} onChange={setRange} label={tab === 'none' ? 'Applied date' : 'Received date'} />
          {tab !== 'none' && (
            <label className="check">
              <input type="checkbox" checked={unreadOnly} onChange={(event) => setUnreadOnly(event.target.checked)} /> Unread only
            </label>
          )}
        </div>
      </div>
      <div className="scroll">
        {tab === 'none' && silentShown.length > 0 && <NoResponseList applications={silentShown} />}
        {shown.length > 0 && <ul className="updates">{shown.map((u) => <UpdateItem key={u.id} update={u} />)}</ul>}
        {(tab === 'none' ? silentShown : shown).length === 0 && (
          filtered ? (
            <Empty title="No matches">
              <button className="btn" onClick={() => { setQuery(''); setUnreadOnly(false); setRange(ANY_DATE) }}>Clear filters</button>
            </Empty>
          ) : (
            <Empty title={tab === 'none' ? 'Nobody is overdue' : 'No updates here'}>
              <p>{tab === 'none' ? 'Applications without a reply show up here after a while.' : 'Replies from employers will show up here.'}</p>
            </Empty>
          )
        )}
      </div>
    </>
  )
}
