import { CirclePause, KeyRound } from 'lucide-react'
import { StatusBadge } from '../../components/StatusBadge'
import { formatRelative, jobCompany, jobTitle, plural } from '../../lib/format'
import { useNav } from '../../lib/nav'
import { useAppData } from '../../lib/store'
import { attempt } from '../../lib/toast'

const STEPS = [
  ['Paste a link', 'Any job posting or application page works.'],
  ['Answer if asked', 'Most forms need one or two quick answers.'],
  ['Track replies', 'Interviews and rejections show up in Updates.']
]

export function SetupKeyCard() {
  const { go } = useNav()
  return (
    <div className="setup">
      <KeyRound size={18} aria-hidden />
      <div>
        <h3>Add your API key</h3>
        <p>Claude needs it to read postings and fill in forms. Claude Haiku costs about 1 to 4 cents a job.</p>
      </div>
      <button className="btn primary" onClick={() => go('settings')}>Open settings</button>
    </div>
  )
}

/** Queued jobs that will not start by themselves, why, and the way to start them. */
export function QueueHold() {
  const { run, applications } = useAppData()
  const queued = applications.filter((a) => a.status === 'queued').length
  if (!run.paused || !queued) return null
  return (
    <div className="setup" role="status">
      <CirclePause size={18} aria-hidden />
      <div>
        <h3>{plural(queued, 'job')} waiting</h3>
        <p>{run.holdReason ?? 'The queue is paused.'}</p>
      </div>
      <button className="btn primary" onClick={() => void attempt(() => window.hirelane.resumeRun())}>Start the queue</button>
    </div>
  )
}

export function StartHelp() {
  const { applications } = useAppData()
  const { openApplication } = useNav()

  if (applications.length === 0) {
    return (
      <ol className="steps">
        {STEPS.map(([title, text]) => (
          <li key={title}>
            <h3>{title}</h3>
            <p>{text}</p>
          </li>
        ))}
      </ol>
    )
  }

  const recent = [...applications].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5)
  return (
    <section className="recent">
      <h3>Recent</h3>
      <ul>
        {recent.map((app) => (
          <li key={app.id}>
            <button onClick={() => openApplication(app.id)}>
              <span className="recent-job"><strong>{jobTitle(app)}</strong> {jobCompany(app)}</span>
              <StatusBadge status={app.status} />
              <time dateTime={app.updatedAt}>{formatRelative(app.updatedAt)}</time>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
