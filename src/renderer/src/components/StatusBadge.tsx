import type { ApplicationStatus } from '@shared/types'
import { APPLIED_STATUSES } from '@shared/types'
import { STATUS, type Tone } from '../lib/status'

export function Badge({ tone, children }: { tone: Tone; children: string }) {
  return <span className={`badge tone-${tone}`}>{children}</span>
}

export function StatusBadge({ status }: { status: ApplicationStatus }) {
  return <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>
}

interface SelectProps {
  status: ApplicationStatus
  label: string
  onChange: (status: ApplicationStatus) => void
}

export function StatusSelect({ status, label, onChange }: SelectProps) {
  return (
    <select
      className={`status-select tone-${STATUS[status].tone}`}
      aria-label={label}
      value={status}
      onChange={(event) => onChange(event.target.value as ApplicationStatus)}
    >
      {APPLIED_STATUSES.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
    </select>
  )
}
