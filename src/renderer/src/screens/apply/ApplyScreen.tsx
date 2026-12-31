import { useEffect, useState } from 'react'
import type { Application, LaneState } from '@shared/types'
import { jobCompany } from '../../lib/format'
import { useNav } from '../../lib/nav'
import { useAppData } from '../../lib/store'
import { BrowserPane } from './BrowserPane'
import { LinkBox } from './LinkBox'
import { RunPanel } from './RunPanel'
import { QueueHold, SetupKeyCard, StartHelp } from './StartHelp'

const appOf = (lane: LaneState, applications: Application[]) =>
  applications.find((a) => a.id === (lane.activeApplicationId ?? lane.request?.applicationId))

export function ApplyScreen() {
  const { run, applications, settings } = useAppData()
  const { focusId } = useNav()
  const lanes = run.lanes
  const [chosen, setChosen] = useState<string | null>(null)

  // Opening a running application from another screen shows its lane.
  useEffect(() => {
    const lane = lanes.find((l) => l.activeApplicationId === focusId)
    if (focusId && lane) setChosen(lane.id)
  }, [focusId]) // eslint-disable-line react-hooks/exhaustive-deps

  const busy = lanes.filter((l) => appOf(l, applications))
  const lane = lanes.find((l) => l.id === chosen) ?? lanes.find((l) => l.request) ?? busy[0] ?? lanes[0]
  const app = lane && appOf(lane, applications)
  const live = busy.length > 0

  return (
    <div className={live ? 'apply live' : 'apply home'}>
      {!live && (
        <div className="apply-intro">
          <h2>Paste a job link</h2>
          <p>Hirelane tailors your resume, fills in the form and asks you only what it can’t answer.</p>
        </div>
      )}
      {!live && settings && !settings.hasApiKey && <SetupKeyCard />}
      {!live && settings?.hasApiKey && <QueueHold />}
      <LinkBox compact={live} />
      {live && lane && lanes.length > 1 && (
        <div className="lane-tabs" role="tablist" aria-label="Applications running at once">
          {lanes.map((l) => {
            const job = appOf(l, applications)
            return (
              <button
                key={l.id} role="tab" aria-selected={l.id === lane.id} className={l.id === lane.id ? 'lane-tab on' : 'lane-tab'}
                onClick={() => setChosen(l.id)}
              >
                <span className="lane-name">{l.name}</span>
                <span className="lane-job">{job ? jobCompany(job) : 'Free'}</span>
                {l.request && <span className="lane-needs" role="img" aria-label="Needs you" />}
              </button>
            )
          })}
        </div>
      )}
      {live && lane ? (
        <div className="run">
          <BrowserPane browser={lane.browser} lane={lane.id} />
          {app ? (
            <RunPanel app={app} run={lane} />
          ) : (
            <aside className="run-panel lane-free" aria-label={lane.name}>
              <h2>{lane.name} is free</h2>
              <p className="muted">It takes the next link in the queue. Paste more links to apply to more jobs at once.</p>
            </aside>
          )}
        </div>
      ) : (
        <StartHelp />
      )}
    </div>
  )
}
