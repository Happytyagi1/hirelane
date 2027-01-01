import { safeStorage } from 'electron'
import type { Settings, SettingsPatch } from '@shared/types'
import type { Store } from './store'

type Stored = Omit<Settings, 'hasApiKey' | 'hasClaudeKey' | 'hasEmailPassword'>

const DEFAULTS: Stored = {
  model: 'claude-opus-5-5', reviewBeforeSubmit: false, noResponseDays: 14,
  emailAddress: '', imapHost: 'imap.gmail.com', imapPort: 993, emailSyncMinutes: 15, theme: 'system'
}

export const encrypt = (text: string): Buffer => {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows encryption is not available, so the secret was not saved.')
  return safeStorage.encryptString(text)
}
export const decrypt = (data: Uint8Array): string => safeStorage.decryptString(Buffer.from(data))

export class SettingsStore {
  private value: Stored

  constructor(private store: () => Store) { this.value = DEFAULTS }

  load(): void {
    const { extraKeys: _, ...saved } = JSON.parse(this.store().get('settings') ?? '{}')
    this.value = { ...DEFAULTS, ...saved }
    // Gemini is no longer offered.
    if (!this.value.model.startsWith('claude-')) this.value.model = 'claude-haiku-5-5'
  }

  get(): Settings {
    return {
      ...this.value, hasApiKey: !!this.aiKey(), hasClaudeKey: !!this.aiKey(),
      hasEmailPassword: !!this.secret('emailPassword')
    }
  }

  aiKey(): string | null {
    return this.secret('apiKey')
  }

  /** One lane: the Claude key. */
  lanes(): { id: string; model: string }[] {
    return [{ id: 'main', model: this.value.model }]
  }

  laneModel(_id: string): string {
    return this.value.model
  }

  laneKey(_id: string): string | null {
    return this.aiKey()
  }

  secret(name: 'apiKey' | 'emailPassword'): string | null {
    const saved = this.store().get(`secret:${name}`)
    if (saved) {
      try { return decrypt(Buffer.from(saved, 'base64')) } catch { return null }
    }
    return (name === 'apiKey' ? process.env['ANTHROPIC_API_KEY'] : null) ?? null
  }

  save({ apiKey, emailPassword, ...rest }: SettingsPatch): Settings {
    for (const [name, value] of Object.entries({ apiKey, emailPassword })) {
      if (value !== undefined) this.store().set(`secret:${name}`, value.trim() ? encrypt(value.trim()).toString('base64') : null)
    }
    this.value = { ...this.value, ...rest }
    this.value.noResponseDays = Math.max(1, Math.round(this.value.noResponseDays))
    this.value.emailSyncMinutes = Math.max(5, Math.round(this.value.emailSyncMinutes))
    this.store().set('settings', JSON.stringify(this.value))
    return this.get()
  }
}
