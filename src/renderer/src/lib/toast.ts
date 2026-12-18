import { useSyncExternalStore } from 'react'

export interface Toast {
  id: number
  tone: 'ok' | 'error'
  text: string
  action?: { label: string; run: () => void }
}

let toasts: Toast[] = []
let nextId = 1
const listeners = new Set<() => void>()

function update(next: Toast[]): void {
  toasts = next
  listeners.forEach((listener) => listener())
}

function push(tone: Toast['tone'], text: string, action?: Toast['action']): void {
  const id = nextId++
  const others = toasts.filter((t) => t.text !== text)
  update([...others.slice(-2), { id, tone, text, action }])
  setTimeout(() => toast.dismiss(id), tone === 'error' ? 9000 : 5000)
}

export const toast = {
  ok: (text: string, action?: Toast['action']) => push('ok', text, action),
  error: (text: string, action?: Toast['action']) => push('error', text, action),
  dismiss: (id: number) => update(toasts.filter((t) => t.id !== id))
}

export function useToasts(): Toast[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => toasts
  )
}

/** Electron wraps errors from the main process in a technical prefix. */
export function errorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '')
  return raw.replace(/^Error invoking remote method '[^']*':\s*/, '').replace(/^\w*Error:\s*/, '') || 'Something went wrong. Try again.'
}

/** Runs an API call. A failure becomes a toast, and `undefined` comes back. */
export async function attempt<T>(call: () => Promise<T>): Promise<{ value: T } | undefined> {
  try {
    return { value: await call() }
  } catch (error) {
    toast.error(errorText(error))
    return undefined
  }
}
