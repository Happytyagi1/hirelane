import { ArrowRight, Check, CircleHelp, Info, MessageSquareReply, MousePointerClick, PencilLine, TriangleAlert, Upload, type LucideIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { ActivityEntry, ActivityKind } from '@shared/types'
import { formatTime } from '../lib/format'
import { attempt } from '../lib/toast'

const ICONS: Record<ActivityKind, LucideIcon> = {
  info: Info,
  navigate: ArrowRight,
  click: MousePointerClick,
  fill: PencilLine,
  upload: Upload,
  question: CircleHelp,
  answer: MessageSquareReply,
  success: Check,
  error: TriangleAlert
}

export function useActivity(applicationId: string): ActivityEntry[] {
  const [entries, setEntries] = useState<ActivityEntry[]>([])
  useEffect(() => {
    let active = true
    const merge = (incoming: ActivityEntry[]) => {
      if (!active) return
      setEntries((current) => {
        const byId = new Map(current.map((e) => [e.id, e]))
        incoming.forEach((e) => byId.set(e.id, e))
        return [...byId.values()].sort((a, b) => a.id - b.id)
      })
    }
    setEntries([])
    const off = window.hirelane.on('activity', (entry) => {
      if (entry.applicationId === applicationId) merge([entry])
    })
    void attempt(() => window.hirelane.listActivity(applicationId)).then((result) => result && merge(result.value))
    return () => {
      active = false
      off()
    }
  }, [applicationId])
  return entries
}

export function ActivityFeed({ entries, live }: { entries: ActivityEntry[]; live?: boolean }) {
  const box = useRef<HTMLOListElement>(null)
  const pinned = useRef(true)

  useEffect(() => {
    const el = box.current
    if (!live || !el) return
    const stick = () => { if (pinned.current) el.scrollTop = el.scrollHeight }
    stick()
    const observer = new ResizeObserver(stick)
    observer.observe(el)
    return () => observer.disconnect()
  }, [entries, live])

  return (
    <ol
      ref={box}
      className={live ? 'feed live' : 'feed'}
      role={live ? 'log' : undefined}
      tabIndex={live ? 0 : undefined}
      aria-label="Activity"
      onScroll={(event) => {
        const el = event.currentTarget
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
      }}
    >
      {entries.map((entry) => {
        const Icon = ICONS[entry.kind]
        return (
          <li key={entry.id} className={`feed-item ${entry.kind}`}>
            <span className="feed-icon"><Icon size={12} strokeWidth={2.25} aria-hidden /></span>
            <span className="feed-text">{entry.text}</span>
            <time dateTime={entry.at}>{formatTime(entry.at)}</time>
          </li>
        )
      })}
    </ol>
  )
}
