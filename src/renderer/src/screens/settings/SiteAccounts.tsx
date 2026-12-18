import { Copy, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { SiteLogin } from '@shared/types'
import { Dialog } from '../../components/Dialog'
import { formatDate } from '../../lib/format'
import { attempt, toast } from '../../lib/toast'
import { FormSection } from '../profile/Editors'

export function SiteAccounts() {
  const [logins, setLogins] = useState<SiteLogin[]>([])
  const [deleting, setDeleting] = useState<SiteLogin | null>(null)

  const load = async () => {
    const result = await attempt(() => window.hirelane.listLogins())
    if (result) setLogins(result.value)
  }
  useEffect(() => { void load() }, [])

  const copy = async (host: string) => {
    if (await attempt(() => window.hirelane.copyLoginPassword(host))) toast.ok(`Password for ${host} copied`)
  }
  const remove = async (host: string) => {
    setDeleting(null)
    if (await attempt(() => window.hirelane.deleteLogin(host))) await load()
  }

  return (
    <FormSection id="accounts" title="Site accounts" hint="Created when a job site needs one. Passwords are stored encrypted.">
      {logins.length === 0 ? <p className="muted">No accounts created yet.</p> : (
        <ul className="answers">
          {logins.map((login) => (
            <li key={login.host}>
              <div>
                <p className="answer-question">{login.host}</p>
                <p className="answer-text">{login.username}, created {formatDate(login.createdAt)}</p>
              </div>
              <button className="btn" aria-label={`Copy password for ${login.host}`} onClick={() => void copy(login.host)}><Copy size={14} aria-hidden /> Copy password</button>
              <button className="icon-btn" title="Delete" aria-label={`Delete ${login.host}`} onClick={() => setDeleting(login)}><Trash2 size={15} /></button>
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <Dialog
          title="Delete the saved password?"
          onClose={() => setDeleting(null)}
          actions={
            <>
              <button className="btn" onClick={() => setDeleting(null)}>Cancel</button>
              <button className="btn danger" onClick={() => void remove(deleting.host)}>Delete</button>
            </>
          }
        >
          <p>Hirelane won’t be able to sign in to {deleting.host}. The account itself stays open.</p>
        </Dialog>
      )}
    </FormSection>
  )
}
