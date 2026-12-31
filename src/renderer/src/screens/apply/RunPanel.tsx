import { Pause, Play, Square } from 'lucide-react'
import { useState } from 'react'
import type { Application, LaneState } from '@shared/types'
import { ActivityFeed, useActivity } from '../../components/ActivityFeed'
import { Badge, StatusBadge } from '../../components/StatusBadge'
import { jobCompany, jobTitle } from '../../lib/format'
import { useAppData } from '../../lib/store'
import { attempt } from '../../lib/toast'
import { RequestCard } from './RequestCard'

export function RunPanel({ app, run }: { app: Application; run: LaneState }) {
  const { applications } = useAppData()
  const entries = useActivity(app.id)
  const [busy, setBusy] = useState(false)
  const queued = applications.filter((a) => a.status === 'queued' && a.id !== app.id).length

  const control = (call: () => Promise<void>) => () => {
    setBusy(true)
    void attempt(call).then(() => setBusy(false))
  }

  return (
    <aside className="run-panel" aria-label="Current application">
      {run.request && <RequestCard key={run.request.id} request={run.request} />}
      <div className="run-job">
        <div className="run-title">
          <h2>{jobTitle(app)}</h2>
          {run.paused ? <Badge tone="neutral">Paused</Badge> : <StatusBadge status={app.status} />}
        </div>
        <p>{[jobCompany(app), app.location].filter(Boolean).join(', ')}</p>
        {!run.request && app.statusNote && <p className="run-note">{app.statusNote}</p>}
        <div className="run-controls">
          {run.paused ? (
            <button className="btn primary" disabled={busy} onClick={control(() => window.hirelane.resumeRun(run.id))}><Play size={14} aria-hidden /> Resume</button>
          ) : (
            <button className="btn" disabled={busy} onClick={control(() => window.hirelane.pauseRun(run.id))}><Pause size={14} aria-hidden /> Pause</button>
          )}
          {run.request?.kind !== 'review' && <button className="btn" disabled={busy} title="Stop and keep it in Pending" onClick={control(() => window.hirelane.stopRun(run.id))}><Square size={13} aria-hidden /> Stop</button>}
          <span className="run-cost" title="Estimated AI cost for this application. Gemini is shown as free.">${run.costUsd.toFixed(2)} so far</span>
        </div>
      </div>
      <ActivityFeed entries={entries} live />
      {queued > 0 && <p className="run-queue">{queued} more in the queue</p>}
    </aside>
  )
}
