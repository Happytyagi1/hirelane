import { CircleCheck, ExternalLink, Trash2 } from 'lucide-react'
import type { Application } from '@shared/types'
import { JobCell, useFlashRow } from '../../components/JobCell'
import { StatusBadge } from '../../components/StatusBadge'
import { formatRelative, jobCompany } from '../../lib/format'
import { useNav } from '../../lib/nav'
import { attempt, toast } from '../../lib/toast'

interface Props {
  app: Application
  flash: boolean
  onDelete: () => void
}

export function PendingRow({ app, flash, onDelete }: Props) {
  const { go } = useNav()
  const ref = useFlashRow(flash)
  const active = app.status === 'running' || app.status === 'needs_input'

  const markApplied = async () => {
    const done = await attempt(() => window.hirelane.setApplicationStatus(app.id, 'applied'))
    if (done) toast.ok(`${jobCompany(app)} moved to Applied`)
  }
  const retry = () => void attempt(() => window.hirelane.retryApplication(app.id))

  return (
    <tr ref={ref} className={flash ? 'flash' : undefined}>
      <td><JobCell app={app} /></td>
      <td>
        <StatusBadge status={app.status} />
        {app.statusNote && <p className="cell-note">{app.statusNote}</p>}
      </td>
      <td className="nowrap muted">{formatRelative(app.updatedAt)}</td>
      <td>
        <div className="row-actions">
          {app.status === 'needs_input' && <button className="btn primary" onClick={() => go('apply')}>Answer</button>}
          {app.status === 'running' && <button className="btn" onClick={() => go('apply')}>Watch</button>}
          {app.status === 'failed' && <button className="btn" onClick={retry}>Try again</button>}
          {app.status === 'paused' && <button className="btn" onClick={retry}>Continue</button>}
          <button className="icon-btn" title="Open posting" aria-label="Open posting" onClick={() => void attempt(() => window.hirelane.openExternal(app.url))}><ExternalLink size={16} /></button>
          <button className="icon-btn" title={active ? 'Stop it before marking it as applied' : 'Mark as applied'} aria-label="Mark as applied" disabled={active} onClick={() => void markApplied()}><CircleCheck size={16} /></button>
          <button className="icon-btn" title={active ? 'Stop it before deleting it' : 'Delete'} aria-label="Delete" disabled={active} onClick={onDelete}><Trash2 size={16} /></button>
        </div>
      </td>
    </tr>
  )
}
