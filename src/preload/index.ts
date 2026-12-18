import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { API_METHODS, type ApiEvents } from '@shared/api'

const bridge: Record<string, unknown> = Object.fromEntries(
  API_METHODS.map((name) => [name, async (...args: unknown[]) => {
    const reply = await ipcRenderer.invoke(`api:${name}`, ...args) as { ok: unknown } | { error: string }
    if ('error' in reply) throw new Error(reply.error)
    return reply.ok
  }])
)

const EVENTS: (keyof ApiEvents)[] = ['applications', 'activity', 'run', 'updates', 'email']

bridge['on'] = (event: keyof ApiEvents, handler: (payload: unknown) => void) => {
  if (!EVENTS.includes(event)) throw new Error(`Unknown event ${event}`)
  const listener = (_: IpcRendererEvent, payload: unknown) => handler(payload)
  ipcRenderer.on(`event:${event}`, listener)
  return () => { ipcRenderer.removeListener(`event:${event}`, listener) }
}

contextBridge.exposeInMainWorld('hirelane', bridge)
