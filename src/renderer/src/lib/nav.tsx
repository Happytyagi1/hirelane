import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { PENDING_STATUSES } from '@shared/types'
import { useAppData } from './store'

export type Screen = 'apply' | 'find' | 'pending' | 'applied' | 'updates' | 'profile' | 'settings'

/** Called before leaving a screen. Returning false holds the move; call `proceed` later. */
type Guard = (proceed: () => void) => boolean

interface Nav {
  screen: Screen
  go: (screen: Screen) => void
  openApplication: (id: string) => void
  focusId: string | null
  clearFocus: () => void
  setGuard: (guard: Guard | null) => void
}

const Context = createContext<Nav | null>(null)

export function NavProvider({ children }: { children: ReactNode }) {
  const { applications, run } = useAppData()
  const [screen, setScreen] = useState<Screen>('apply')
  const [focusId, setFocusId] = useState<string | null>(null)
  const guard = useRef<Guard | null>(null)

  const move = useCallback((next: Screen, focus: string | null) => {
    const proceed = () => {
      setScreen(next)
      setFocusId(focus)
    }
    if (!guard.current || guard.current(proceed)) proceed()
  }, [])

  const value = useMemo<Nav>(
    () => ({
      screen,
      focusId,
      go: (next) => {
        if (next !== screen) move(next, null)
      },
      openApplication: (id) => {
        const app = applications.find((a) => a.id === id)
        if (!app) return
        if (run.lanes.some((l) => l.activeApplicationId === id)) move('apply', id)
        else move(PENDING_STATUSES.includes(app.status) ? 'pending' : 'applied', id)
      },
      clearFocus: () => setFocusId(null),
      setGuard: (next) => {
        guard.current = next
      }
    }),
    [screen, focusId, applications, run.lanes, move]
  )
  return <Context value={value}>{children}</Context>
}

export function useNav(): Nav {
  const value = useContext(Context)
  if (!value) throw new Error('NavProvider is missing')
  return value
}

/**
 * When a screen is opened for one application: clears its filters, then
 * returns that id for a moment so the row can scroll into view and flash.
 */
export function useFocusTarget(onFocus: (id: string) => void): string | null {
  const { focusId, clearFocus } = useNav()
  const [flashId, setFlashId] = useState<string | null>(null)

  useEffect(() => {
    if (!focusId) return
    onFocus(focusId)
    setFlashId(focusId)
    clearFocus()
  }, [focusId])

  useEffect(() => {
    if (!flashId) return
    const timer = setTimeout(() => setFlashId(null), 2600)
    return () => clearTimeout(timer)
  }, [flashId])

  return flashId
}
