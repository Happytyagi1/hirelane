import { Hand } from 'lucide-react'
import type { InputRequest } from '@shared/types'
import { jobCompany } from '../lib/format'
import { useNav } from '../lib/nav'
import { useAppData } from '../lib/store'

const ACTION: Record<InputRequest['kind'], string> = {
  questions: 'Answer now',
  handoff: 'Open the browser',
  review: 'Review'
}

export function RequestBanner() {
  const { run, applications } = useAppData()
  const { go } = useNav()
  if (!run.request) return null
  const app = applications.find((a) => a.id === run.request?.applicationId)

  return (
    <div className="request-banner" role="alert">
      <Hand size={16} aria-hidden />
      <p>
        <strong>{app ? `${jobCompany(app)} is waiting for you.` : 'An application is waiting for you.'}</strong> {run.request.title}
      </p>
      <button className="btn on-amber" onClick={() => go('apply')}>{ACTION[run.request.kind]}</button>
    </div>
  )
}
