import { ChevronRight } from 'lucide-react'
import type { MouseEvent } from 'react'
import type { Application, EmailUpdate } from '@shared/types'
import { DocumentActions } from '../../components/DocumentActions'
import { JobCell, useFlashRow } from '../../components/JobCell'
import { StatusSelect } from '../../components/StatusBadge'
import { daysSince, formatDate, jobCompany } from '../../lib/format'
import { attempt } from '../../lib/toast'
import { ApplicationDetail } from './ApplicationDetail'

interface Props {
  app: Application
  updates: EmailUpdate[]
  open: boolean
  flash: boolean
  onToggle: () => void
}

export function ApplicationRow({ app, updates, open, flash, onToggle }: Props) {
  const ref = useFlashRow(flash)

  const onRowClick = (event: MouseEvent) => {
    if (!(event.target as HTMLElement).closest('button, select, a')) onToggle()
  }

  return (
    <>
      <tr ref={ref} className={`clickable ${open ? 'open' : ''} ${flash ? 'flash' : ''}`} onClick={onRowClick}>
        <td className="expander">
          <button className="icon-btn small" aria-expanded={open} aria-label={`Details for ${jobCompany(app)}`} onClick={onToggle}>
            <ChevronRight size={16} />
          </button>
        </td>
        <td><JobCell app={app} /></td>
        <td className="muted">{app.location}</td>
        <td className="nowrap">
          {formatDate(app.appliedAt)}
          {app.noResponse && app.appliedAt && <p className="cell-note">No reply in {daysSince(app.appliedAt)} days</p>}
        </td>
        <td>
          <StatusSelect
            status={app.status}
            label={`Status for ${jobCompany(app)}`}
            onChange={(status) => void attempt(() => window.hirelane.setApplicationStatus(app.id, status))}
          />
        </td>
        <td>
          <div className="docs">
            <DocumentActions app={app} kind="resume" />
            <DocumentActions app={app} kind="cover" />
          </div>
        </td>
      </tr>
      {open && (
        <tr className="detail-row">
          <td />
          <td colSpan={5}><ApplicationDetail app={app} updates={updates.filter((u) => u.applicationId === app.id)} /></td>
        </tr>
      )}
    </>
  )
}
