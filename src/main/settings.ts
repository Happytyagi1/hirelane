import { randomUUID } from 'node:crypto'
import { safeStorage } from 'electron'
import type { Settings, SettingsPatch } from '@shared/types'
import type { Store } from './store'

import { keyName } from './ai'

type Stored = Omit<Settings, 'hasApiKey' | 'hasClaudeKey' | 'hasGeminiKey' | 'hasEmailPassword'>

const DEFAULTS: Stored = {
  model: 'claude-opus-5-5', extraKeys: [], reviewBeforeSubmit: false, noResponseDays: 14,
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

  load(): void { this.value = { ...DEFAULTS, ...JSON.parse(this.store().get('settings') ?? '{}') } }

  get(): Settings {
    return {
      ...this.value, hasApiKey: !!this.aiKey(), hasClaudeKey: !!this.secret('apiKey'), hasGeminiKey: !!this.secret('geminiKey'),
      hasEmailPassword: !!this.secret('emailPassword')
    }
  }

  /** The key for the selected model's provider. */
  aiKey(): string | null {
    return this.secret(keyName(this.value.model))
  }

  /** The main lane first, then one for each extra key that is still saved. */
  lanes(): { id: string; model: string }[] {
    return [{ id: 'main', model: this.value.model }, ...this.value.extraKeys.filter((k) => this.secret(`lane:${k.id}`))]
  }

  laneModel(id: string): string {
    return this.value.extraKeys.find((k) => k.id === id)?.model ?? this.value.model
  }

  laneKey(id: string): string | null {
    return id === 'main' ? this.aiKey() : this.secret(`lane:${id}`)
  }

  secret(name: 'apiKey' | 'geminiKey' | 'emailPassword' | `lane:${string}`): string | null {
    const saved = this.store().get(`secret:${name}`)
    if (saved) {
      try { return decrypt(Buffer.from(saved, 'base64')) } catch { return null }
    }
    return (name === 'apiKey' ? process.env['ANTHROPIC_API_KEY'] : name === 'geminiKey' ? process.env['GEMINI_API_KEY'] : null) ?? null
  }

  save({ apiKey, geminiKey, emailPassword, addKey, removeKey, ...rest }: SettingsPatch): Settings {
    for (const [name, value] of Object.entries({ apiKey, geminiKey, emailPassword })) {
      if (value !== undefined) this.store().set(`secret:${name}`, value.trim() ? encrypt(value.trim()).toString('base64') : null)
    }
    this.value = { ...this.value, ...rest }
    if (addKey) {
      const key = addKey.key.trim()
      if (!key) throw new Error('Paste the key first.')
      if (!/^(claude|gemini)-[\w.-]+$/.test(addKey.model)) throw new Error('Choose a model for this key.')
      const id = randomUUID().slice(0, 8)
      this.store().set(`secret:lane:${id}`, encrypt(key).toString('base64'))
      this.value.extraKeys = [...this.value.extraKeys, { id, model: addKey.model }]
    }
    if (removeKey) {
      this.store().set(`secret:lane:${removeKey}`, null)
      this.value.extraKeys = this.value.extraKeys.filter((k) => k.id !== removeKey)
    }
    this.value.noResponseDays = Math.max(1, Math.round(this.value.noResponseDays))
    this.value.emailSyncMinutes = Math.max(5, Math.round(this.value.emailSyncMinutes))
    this.store().set('settings', JSON.stringify(this.value))
    return this.get()
  }
}
