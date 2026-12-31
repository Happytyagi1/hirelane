import { ChevronRight } from 'lucide-react'
import type { MouseEvent } from 'react'
import type { Application } from '@shared/types'
import { DocumentActions } from '../../components/DocumentActions'
import { JobCell, useFlashRow } from '../../components/JobCell'
import { formatDate, jobCompany } from '../../lib/format'
import { ApplicationDetail } from './ApplicationDetail'

interface Props {
  app: Application
  open: boolean
  flash: boolean
  onToggle: () => void
}

export function ApplicationRow({ app, open, flash, onToggle }: Props) {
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
        <td className="nowrap">{formatDate(app.appliedAt)}</td>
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
          <td colSpan={4}><ApplicationDetail app={app} /></td>
        </tr>
      )}
    </>
  )
}
