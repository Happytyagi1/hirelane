import { useAppData } from '../../lib/store'
import { BrowserPane } from './BrowserPane'
import { LinkBox } from './LinkBox'
import { RunPanel } from './RunPanel'
import { QueueHold, SetupKeyCard, StartHelp } from './StartHelp'

export function ApplyScreen() {
  const { run, applications, settings } = useAppData()
  const activeId = run.activeApplicationId ?? run.request?.applicationId
  const app = applications.find((a) => a.id === activeId)
  const live = !!app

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
      {app ? (
        <div className="run">
          <BrowserPane browser={run.browser} />
          <RunPanel app={app} run={run} />
        </div>
      ) : (
        <StartHelp />
      )}
    </div>
  )
}
