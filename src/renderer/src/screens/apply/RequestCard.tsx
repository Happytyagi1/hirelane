import { Hand } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { InputRequest, InputResponse } from '@shared/types'
import { isTyping } from '../../lib/focus'
import { attempt } from '../../lib/toast'
import { QuestionsForm } from './QuestionsForm'

const EYEBROW: Record<InputRequest['kind'], string> = {
  questions: 'Your answer is needed',
  handoff: 'Your turn in the browser',
  review: 'Check before sending'
}

export function RequestCard({ request }: { request: InputRequest }) {
  const [sending, setSending] = useState(false)

  const respond = async (action: InputResponse['action'], answers?: InputResponse['answers']) => {
    if (sending) return
    setSending(true)
    const sent = await attempt(() => window.hirelane.respond({ requestId: request.id, action, answers }))
    if (!sent) setSending(false)
  }

  return (
    <section className="request" aria-labelledby="request-title">
      <p className="request-band"><Hand size={14} aria-hidden /> {EYEBROW[request.kind]}</p>
      {request.kind === 'questions' && (
        <QuestionsForm request={request} sending={sending} onSubmit={(answers) => void respond('continue', answers)} />
      )}
      {request.kind === 'handoff' && (
        <>
          <div className="request-body">
            <h2 id="request-title">{request.title}</h2>
            <p className="request-text">{request.instructions}</p>
          </div>
          <div className="request-actions">
            <MainButton label="Continue" sending={sending} onClick={() => void respond('continue')} />
          </div>
        </>
      )}
      {request.kind === 'review' && (
        <>
          <div className="request-body">
            <h2 id="request-title">{request.title}</h2>
            <dl className="review">
              {request.summary.map((row, index) => (
                <div key={index}>
                  <dt>{row.label}</dt>
                  <dd>{row.value || 'Left blank'}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="request-actions">
            <MainButton label="Submit application" sending={sending} onClick={() => void respond('continue')} />
            <button className="btn" disabled={sending} onClick={() => void respond('cancel')}>Stop</button>
          </div>
        </>
      )}
    </section>
  )
}

function MainButton({ label, sending, onClick }: { label: string; sending: boolean; onClick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!isTyping()) ref.current?.focus()
  }, [])
  return <button ref={ref} className="btn primary grow" disabled={sending} onClick={onClick}>{label}</button>
}
