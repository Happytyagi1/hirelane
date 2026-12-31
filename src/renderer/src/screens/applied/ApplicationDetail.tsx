import type { Application } from '@shared/types'
import { ActivityFeed, useActivity } from '../../components/ActivityFeed'
import { ExternalLink } from '../../components/Controls'
import { hostOf } from '../../lib/format'

export function ApplicationDetail({ app }: { app: Application }) {
  const entries = useActivity(app.id)

  return (
    <div className="detail">
      <div className="detail-main">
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
