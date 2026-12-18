import { useEffect, useSyncExternalStore } from 'react'

/** Counts open dialogs, so the native browser view can hide while one shows. */
let open = 0
const listeners = new Set<() => void>()

function change(by: number): void {
  open += by
  listeners.forEach((listener) => listener())
}

export function useRegisterOverlay(): void {
  useEffect(() => {
    change(1)
    return () => change(-1)
  }, [])
}

export function useOverlayOpen(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => open > 0
  )
}
