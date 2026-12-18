import { CircleAlert, CircleCheck, X } from 'lucide-react'
import { toast, useToasts } from '../lib/toast'

export function Toasts() {
  const toasts = useToasts()
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`}>
          {t.tone === 'ok' ? <CircleCheck size={16} aria-hidden /> : <CircleAlert size={16} aria-hidden />}
          <p>{t.text}</p>
          {t.action && (
            <button className="link-btn" onClick={() => { t.action?.run(); toast.dismiss(t.id) }}>{t.action.label}</button>
          )}
          <button className="icon-btn small" aria-label="Dismiss" onClick={() => toast.dismiss(t.id)}><X size={14} /></button>
        </div>
      ))}
    </div>
  )
}
