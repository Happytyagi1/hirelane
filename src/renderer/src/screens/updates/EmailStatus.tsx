import { RefreshCw } from 'lucide-react'
import { useState } from 'react'
import type { EmailSyncState } from '@shared/types'
import { formatRelative } from '../../lib/format'
import { attempt, toast } from '../../lib/toast'

export function EmailStatus({ email }: { email: EmailSyncState }) {
  const [asking, setAsking] = useState(false)
  const syncing = email.syncing || asking

  const sync = async () => {
    setAsking(true)
    const result = await attempt(() => window.hirelane.syncEmail())
    setAsking(false)
    if (!result) return
    if (result.value.ok) toast.ok(result.value.message)
    else toast.error(result.value.message)
  }

  return (
    <div className="email-status">
      {email.error ? (
        <p className="error-text" role="alert">Last sync failed: {email.error}</p>
      ) : (
        <p>{syncing ? 'Checking your inbox' : email.lastSyncAt ? `Email checked ${formatRelative(email.lastSyncAt).toLowerCase()}` : 'Email connected, not checked yet'}</p>
      )}
      <button className="btn" disabled={syncing} onClick={() => void sync()}>
        <RefreshCw size={14} className={syncing ? 'spin' : undefined} aria-hidden /> Sync now
      </button>
    </div>
  )
}
