import type { Application, EmailUpdate } from '@shared/types'
import { ActivityFeed, useActivity } from '../../components/ActivityFeed'
import { ExternalLink } from '../../components/Controls'
import { Badge } from '../../components/StatusBadge'
import { formatDate, hostOf } from '../../lib/format'
import { CATEGORY } from '../../lib/status'

export function ApplicationDetail({ app, updates }: { app: Application; updates: EmailUpdate[] }) {
  const entries = useActivity(app.id)
  const emails = [...updates].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))

  return (
    <div className="detail">
      <div className="detail-main">
        <section>
          <h3>Emails</h3>
          {emails.length === 0 && <p className="muted">None yet.</p>}
          {emails.map((email) => (
            <article key={email.id} className="detail-email">
              <header>
                <Badge tone={CATEGORY[email.category].tone}>{CATEGORY[email.category].label}</Badge>
                <strong>{email.subject}</strong>
                <time dateTime={email.receivedAt}>{formatDate(email.receivedAt)}</time>
              </header>
              <p>{email.summary}</p>
              {email.nextStep && <p><strong>Next:</strong> {email.nextStep}</p>}
            </article>
          ))}
        </section>
        {app.changes.length > 0 && (
          <section>
            <h3>What changed in your resume</h3>
            <ul className="changes">{app.changes.map((change, index) => <li key={index}>{change}</li>)}</ul>
          </section>
        )}
        {app.addedSkills.length > 0 && (
          <section>
            <h3>Skills added from the posting</h3>
            <ul className="tags">{app.addedSkills.map((skill) => <li key={skill}>{skill}</li>)}</ul>
            <p className="hint">Be ready to talk about these in an interview.</p>
          </section>
        )}
        <p><ExternalLink href={app.url}>Open posting on {hostOf(app.url)}</ExternalLink></p>
      </div>
      <section>
        <h3>Activity</h3>
        {entries.length ? <ActivityFeed entries={entries} /> : <p className="muted">No activity recorded.</p>}
      </section>
    </div>
  )
}
