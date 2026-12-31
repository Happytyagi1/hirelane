import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { ApiEvents } from '@shared/api'
import type { Application, EmailSyncState, EmailUpdate, RunState, Settings } from '@shared/types'
import { attempt } from './toast'

interface AppData {
  ready: boolean
  applications: Application[]
  run: RunState
  updates: EmailUpdate[]
  email: EmailSyncState
  settings: Settings | null
  setSettings: (settings: Settings) => void
}

const IDLE_RUN: RunState = {
  activeApplicationId: null,
  paused: false,
  holdReason: null,
  request: null,
  browser: { url: '', title: '', loading: false, canGoBack: false, canGoForward: false },
  costUsd: 0,
  lanes: []
}

const NO_EMAIL: EmailSyncState = { connected: false, syncing: false, lastSyncAt: null, error: null }

const Context = createContext<AppData | null>(null)

/** Loads a value once, then follows the pushes for it. A push always beats the first load. */
function useLive<K extends keyof ApiEvents, T extends ApiEvents[K]>(event: K, load: () => Promise<T>, initial: T): [T, boolean] {
  const [value, setValue] = useState(initial)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    let pushed = false
    let active = true
    const off = window.hirelane.on(event, (payload) => {
      pushed = true
      setValue(payload as T)
    })
    void attempt(load).then((result) => {
      if (!active) return
      if (result && !pushed) setValue(result.value)
      setLoaded(true)
    })
    return () => {
      active = false
      off()
    }
    // The event name never changes for a given call.
  }, [event])
  return [value, loaded]
}

export function AppDataProvider({ children }: { children: ReactNode }) {
  const [applications, appsLoaded] = useLive('applications', () => window.hirelane.listApplications(), [] as Application[])
  const [run, runLoaded] = useLive('run', () => window.hirelane.getRunState(), IDLE_RUN)
  const [updates, updatesLoaded] = useLive('updates', () => window.hirelane.listUpdates(), [] as EmailUpdate[])
  const [email, emailLoaded] = useLive('email', () => window.hirelane.getEmailState(), NO_EMAIL)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [settingsLoaded, setSettingsLoaded] = useState(false)

  useEffect(() => {
    void attempt(() => window.hirelane.getSettings()).then((result) => {
      if (result) setSettings(result.value)
      setSettingsLoaded(true)
    })
  }, [])

  const ready = appsLoaded && runLoaded && updatesLoaded && emailLoaded && settingsLoaded
  const value = useMemo(
    () => ({ ready, applications, run, updates, email, settings, setSettings }),
    [ready, applications, run, updates, email, settings]
  )
  return <Context value={value}>{children}</Context>
}

export function useAppData(): AppData {
  const value = useContext(Context)
  if (!value) throw new Error('AppDataProvider is missing')
  return value
}
