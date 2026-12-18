import { Bell, CircleCheck, Clock, Search, Send, Settings, UserRound, type LucideIcon } from 'lucide-react'
import { APPLIED_STATUSES, PENDING_STATUSES } from '@shared/types'
import { useNav, type Screen } from '../lib/nav'
import { useAppData } from '../lib/store'
import { Logo } from './Logo'

interface Item {
  screen: Screen
  label: string
  icon: LucideIcon
  count?: number
  countLabel?: string
  alert?: boolean
}

export function Sidebar() {
  const { applications, updates, run } = useAppData()
  const { screen, go } = useNav()
  const pending = applications.filter((a) => PENDING_STATUSES.includes(a.status))
  const applied = applications.filter((a) => APPLIED_STATUSES.includes(a.status))
  const unread = updates.filter((u) => !u.read)

  const main: Item[] = [
    { screen: 'apply', label: 'Apply', icon: Send },
    { screen: 'find', label: 'Find jobs', icon: Search },
    {
      screen: 'pending', label: 'Pending', icon: Clock, count: pending.length, countLabel: 'pending',
      alert: pending.some((a) => a.status === 'needs_input')
    },
    { screen: 'applied', label: 'Applied', icon: CircleCheck, count: applied.length, countLabel: 'applied' },
    { screen: 'updates', label: 'Updates', icon: Bell, count: unread.length, countLabel: 'unread', alert: unread.some((u) => u.important) }
  ]
  const foot: Item[] = [
    { screen: 'profile', label: 'Profile', icon: UserRound },
    { screen: 'settings', label: 'Settings', icon: Settings }
  ]

  const link = ({ screen: target, label, icon: Icon, count, countLabel, alert }: Item) => (
    <button key={target} className="nav-item" aria-current={screen === target ? 'page' : undefined} onClick={() => go(target)}>
      <Icon size={17} strokeWidth={1.75} aria-hidden />
      <span className="nav-label">{label}</span>
      {target === 'apply' && run.activeApplicationId && (
        <span className={run.paused ? 'live-dot still' : 'live-dot'} role="img" aria-label="An application is in progress" />
      )}
      {!!count && (
        <span className={alert ? 'nav-count alert' : 'nav-count'} aria-label={`${count} ${countLabel}`}>
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  )

  return (
    <nav className="sidebar" aria-label="Main">
      <div className="brand">
        <Logo />
        <span>Hirelane</span>
      </div>
      {main.map(link)}
      <div className="nav-gap" />
      {foot.map(link)}
    </nav>
  )
}
