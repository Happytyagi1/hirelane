import type { EmailUpdate } from '@shared/types'
import { Badge } from '../../components/StatusBadge'
import { formatDateTime, formatRelative } from '../../lib/format'
import { useNav } from '../../lib/nav'
import { CATEGORY } from '../../lib/status'
import { useAppData } from '../../lib/store'
import { attempt } from '../../lib/toast'

export function UpdateItem({ update }: { update: EmailUpdate }) {
  const { applications } = useAppData()
  const { openApplication } = useNav()
  const app = applications.find((a) => a.id === update.applicationId)
  const category = CATEGORY[update.category]

  const markRead = () => {
    if (!update.read) void attempt(() => window.hirelane.markUpdateRead(update.id))
  }

  return (
    <li className={update.read ? 'update' : 'update unread'}>
      <div className="update-side">
        <Badge tone={category.tone}>{category.label}</Badge>
        <time dateTime={update.receivedAt} title={formatDateTime(update.receivedAt)}>{formatRelative(update.receivedAt)}</time>
      </div>
      <div className="update-main">
        <h3>
          {!update.read && <span className="unread-dot" role="img" aria-label="Unread" />}
          {update.company || update.from}
          {app?.title && <span> {app.title}</span>}
        </h3>
        <p className="update-subject">{update.subject}</p>
        <p>{update.summary}</p>
        {update.nextStep && <p className="next-step"><strong>Next:</strong> {update.nextStep}</p>}
      </div>
      <div className="update-actions">
        {app && <button className="btn" onClick={() => { markRead(); openApplication(app.id) }}>View application</button>}
        {!update.read && <button className="link-btn" onClick={markRead}>Mark as read</button>}
      </div>
    </li>
  )
}
