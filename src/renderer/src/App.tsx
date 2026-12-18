import { useEffect, useRef } from 'react'
import type { ApplicationStatus } from '@shared/types'
import { APPLIED_STATUSES } from '@shared/types'
import { RequestBanner } from './components/RequestBanner'
import { Sidebar } from './components/Sidebar'
import { Toasts } from './components/Toasts'
import { jobCompany } from './lib/format'
import { NavProvider, useNav, type Screen } from './lib/nav'
import { useAppData } from './lib/store'
import { useTheme } from './lib/theme'
import { toast } from './lib/toast'
import { AppliedScreen } from './screens/applied/AppliedScreen'
import { ApplyScreen } from './screens/apply/ApplyScreen'
import { FindScreen } from './screens/find/FindScreen'
import { PendingScreen } from './screens/pending/PendingScreen'
import { ProfileScreen } from './screens/profile/ProfileScreen'
import { SettingsScreen } from './screens/settings/SettingsScreen'
import { UpdatesScreen } from './screens/updates/UpdatesScreen'

const TITLES: Record<Screen, string> = {
  apply: 'Apply',
  find: 'Find jobs',
  pending: 'Pending',
  applied: 'Applied',
  updates: 'Updates',
  profile: 'Profile',
  settings: 'Settings'
}

export function App() {
  return (
    <NavProvider>
      <Shell />
    </NavProvider>
  )
}

function Shell() {
  const { ready, settings } = useAppData()
  const { screen } = useNav()
  useTheme(settings?.theme)
  useOutcomeToasts()

  return (
    <div className="shell">
      <Sidebar />
      <main className="main">
        <header className="titlebar">
          <h1>{TITLES[screen]}</h1>
        </header>
        {screen !== 'apply' && <RequestBanner />}
        {ready && (
          <div className="screen" key={screen}>
            {screen === 'apply' && <ApplyScreen />}
            {screen === 'find' && <FindScreen />}
            {screen === 'pending' && <PendingScreen />}
            {screen === 'applied' && <AppliedScreen />}
            {screen === 'updates' && <UpdatesScreen />}
            {screen === 'profile' && <ProfileScreen />}
            {screen === 'settings' && <SettingsScreen />}
          </div>
        )}
      </main>
      <Toasts />
    </div>
  )
}

/** Says how an application ended, wherever the user is in the app. */
function useOutcomeToasts(): void {
  const { applications } = useAppData()
  const { openApplication } = useNav()
  const previous = useRef(new Map<string, ApplicationStatus>())

  useEffect(() => {
    for (const app of applications) {
      const before = previous.current.get(app.id)
      if (before !== 'running' && before !== 'needs_input') continue
      const action = { label: 'View', run: () => openApplication(app.id) }
      if (APPLIED_STATUSES.includes(app.status)) toast.ok(`Applied to ${jobCompany(app)}`, action)
      else if (app.status === 'failed') toast.error(`${jobCompany(app)}: ${app.statusNote || 'could not finish'}`, action)
    }
    previous.current = new Map(applications.map((app) => [app.id, app.status]))
  }, [applications, openApplication])
}
