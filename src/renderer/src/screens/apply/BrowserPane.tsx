import { ArrowLeft, ArrowRight, ExternalLink, RotateCw } from 'lucide-react'
import { useRef } from 'react'
import type { BrowserState } from '@shared/types'
import { attempt } from '../../lib/toast'
import { useBrowserBounds } from './useBrowserBounds'

export function BrowserPane({ browser, lane }: { browser: BrowserState; lane: string }) {
  const view = useRef<HTMLDivElement>(null)
  useBrowserBounds(view, lane)

  const navigate = (action: 'back' | 'forward' | 'reload' | 'external') => () =>
    void attempt(() => window.hirelane.browserNavigate(action, lane))

  return (
    <section className="browser" aria-label="Live browser">
      <div className="browser-bar">
        <button className="icon-btn" title="Back" aria-label="Back" disabled={!browser.canGoBack} onClick={navigate('back')}><ArrowLeft size={16} /></button>
        <button className="icon-btn" title="Forward" aria-label="Forward" disabled={!browser.canGoForward} onClick={navigate('forward')}><ArrowRight size={16} /></button>
        <button className="icon-btn" title="Reload" aria-label="Reload" disabled={!browser.url} onClick={navigate('reload')}><RotateCw size={15} /></button>
        <span className="browser-url" title={browser.url}>{browser.url.replace(/^https?:\/\//, '') || 'No page open yet'}</span>
        <button className="icon-btn" title="Open in your browser" aria-label="Open in your browser" disabled={!browser.url} onClick={navigate('external')}><ExternalLink size={15} /></button>
        {browser.loading && <span className="browser-progress" role="progressbar" aria-label="Loading page" />}
      </div>
      <div className="browser-view" ref={view}>
        <p>{browser.url ? 'Loading the page' : 'The job page will open here'}</p>
      </div>
    </section>
  )
}
