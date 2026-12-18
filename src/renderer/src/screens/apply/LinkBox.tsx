import { CornerDownLeft, X } from 'lucide-react'
import { useState, type KeyboardEvent } from 'react'
import type { AddLinksResult } from '@shared/api'
import { plural } from '../../lib/format'
import { useNav } from '../../lib/nav'
import { useAppData } from '../../lib/store'
import { attempt } from '../../lib/toast'

export function LinkBox({ compact }: { compact: boolean }) {
  const { settings } = useAppData()
  const { openApplication, go } = useNav()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<AddLinksResult | null>(null)
  const [needsKey, setNeedsKey] = useState(false)

  const lines = text.split('\n').length
  const links = text.split(/\s+/).filter(Boolean).length
  const rows = compact ? Math.min(lines, 4) : Math.min(Math.max(lines, 3), 8)

  const start = async () => {
    if (!text.trim() || busy) return
    if (!settings?.hasApiKey) {
      setNeedsKey(true)
      return
    }
    setBusy(true)
    const added = await attempt(() => window.hirelane.addLinks(text))
    setBusy(false)
    if (!added) return
    setNeedsKey(false)
    setText('')
    setResult(added.value.skipped.length || compact ? added.value : null)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    void start()
  }

  return (
    <div className={compact ? 'link-box compact' : 'link-box'}>
      <div className="link-field">
        <textarea
          rows={rows}
          autoFocus={!compact}
          spellCheck={false}
          aria-label="Job links, one per line"
          placeholder={compact ? 'Paste another job link' : 'https://company.com/careers/job\nAdd more, one per line'}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
        />
        <button className="btn primary" disabled={!text.trim() || busy} onClick={() => void start()}>
          {compact ? 'Add' : links > 1 ? `Apply to ${links} jobs` : 'Start applying'}
          {!compact && <CornerDownLeft size={14} aria-hidden />}
        </button>
      </div>
      {needsKey && (
        <p className="link-note" role="alert">
          Add your Claude API key first. <button className="link-btn" onClick={() => go('settings')}>Open settings</button>
        </p>
      )}
      {result && (
        <div className="link-result" role="status">
          <ul>
            {result.skipped.some((skip) => skip.linkedIn) && (
              <li>Hirelane can’t apply on LinkedIn. Open the job, press Apply, then paste the link from the company’s own site here.</li>
            )}
            {result.added.length > 0 && <li>{plural(result.added.length, 'job')} added to the queue.</li>}
            {result.skipped.map((skip) => (
              <li key={skip.url}>
                <span className="skip-reason">{skip.reason}</span>
                <span className="skip-url" title={skip.url}>{skip.url}</span>
                {skip.linkedIn && (
                  <button className="link-btn" onClick={() => void attempt(() => window.hirelane.openExternal(skip.url))}>Open in my browser</button>
                )}
                {skip.existingId && (
                  <button className="link-btn" onClick={() => openApplication(skip.existingId!)}>View application</button>
                )}
              </li>
            ))}
          </ul>
          <button className="icon-btn small" aria-label="Dismiss" onClick={() => setResult(null)}><X size={14} /></button>
        </div>
      )}
    </div>
  )
}
