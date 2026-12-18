import { useState, type FormEvent } from 'react'
import type { CompanyPage } from '@shared/types'
import { TextField } from '../../components/Controls'
import { attempt } from '../../lib/toast'
import { webSearch } from './links'

/** For a job seen on LinkedIn or Indeed: finds it on the employer's own site. */
export function CompanyPageForm({ onApply }: { onApply: (url: string) => void }) {
  const [company, setCompany] = useState('')
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [page, setPage] = useState<CompanyPage | null | undefined>(undefined)

  const find = async (event: FormEvent) => {
    event.preventDefault()
    if (!company.trim() || !title.trim() || busy) return
    setBusy(true)
    const result = await attempt(() => window.hirelane.findCompanyPage(company.trim(), title.trim()))
    setBusy(false)
    setPage(result?.value)
  }

  return (
    <form className="company-page" onSubmit={(event) => void find(event)}>
      <TextField label="Company" value={company} onChange={(e) => { setCompany(e.target.value); setPage(undefined) }} />
      <TextField label="Job title" value={title} onChange={(e) => { setTitle(e.target.value); setPage(undefined) }} />
      <button className="btn" disabled={!company.trim() || !title.trim() || busy}>{busy ? 'Looking' : 'Find company page'}</button>
      <div className="company-page-result" role="status">
        {page && (
          <>
            <p><strong>{page.title}</strong> {page.location}</p>
            <button type="button" className="link-btn" onClick={() => void attempt(() => window.hirelane.openExternal(page.url))}>View</button>
            <button type="button" className="btn primary" onClick={() => onApply(page.url)}>Apply</button>
          </>
        )}
        {page === null && (
          <>
            <p>Not found on the careers sites Hirelane can search.</p>
            <button type="button" className="link-btn" onClick={() => void attempt(() => window.hirelane.openExternal(webSearch(company, title)))}>Search the web</button>
          </>
        )}
      </div>
    </form>
  )
}
