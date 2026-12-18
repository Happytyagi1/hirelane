import { ExternalLink, EyeOff } from 'lucide-react'
import type { FoundJob } from '@shared/types'
import { Badge } from '../../components/StatusBadge'
import { formatRelative } from '../../lib/format'
import { attempt } from '../../lib/toast'
import { webSearch } from './links'

const LEVEL = { entry: 'Entry level', intern: 'Internship or co-op', unstated: 'Level not stated' }

function MatchBadge({ score }: { score: number }) {
  if (score >= 75) return <Badge tone="green">Strong match</Badge>
  return score >= 58 ? <Badge tone="accent">Good match</Badge> : <Badge tone="neutral">Fair match</Badge>
}

interface Props {
  job: FoundJob
  busy: boolean
  onApply: () => void
  onView: (applicationId: string) => void
  onHide: () => void
}

export function JobRow({ job, busy, onApply, onView, onHide }: Props) {
  const open = (url: string) => void attempt(() => window.hirelane.openExternal(url))
  const more = job.skills.length - 6
  const skills = job.skills.slice(0, 6).join(', ') + (more > 0 ? ` and ${more} more` : '')
  return (
    <tr>
      <td>
        <span className="job-title">{job.title}</span>
        <span className="job-company">{[job.company, job.location].filter(Boolean).join(', ')}</span>
      </td>
      <td>
        <MatchBadge score={job.score} />
        <p className="cell-note">{LEVEL[job.level]}{skills && `. You know ${skills}`}</p>
      </td>
      <td className="nowrap muted">
        {job.postedAt ? formatRelative(job.postedAt) : 'Not stated'}
        <p className="cell-note">{job.source}</p>
      </td>
      <td>
        <div className="row-actions">
          {job.applicationId ? <button className="btn" onClick={() => onView(job.applicationId!)}>View application</button>
            : job.direct ? <button className="btn primary" disabled={busy} onClick={onApply}>Apply</button>
              : <button className="btn" title="Search the web for this job on the company’s own site" onClick={() => open(webSearch(job.company, job.title))}>Find company page</button>}
          <button className="icon-btn" title="Open posting" aria-label={`Open posting: ${job.title}, ${job.company}`} onClick={() => open(job.url)}><ExternalLink size={16} /></button>
          <button className="icon-btn" title="Not interested" aria-label={`Not interested: ${job.title}, ${job.company}`} onClick={onHide}><EyeOff size={16} /></button>
        </div>
      </td>
    </tr>
  )
}
