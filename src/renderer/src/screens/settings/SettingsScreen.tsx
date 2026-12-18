import type { SettingsPatch } from '@shared/types'
import { useAppData } from '../../lib/store'
import { attempt } from '../../lib/toast'
import { AppearanceSettings, ApplyingSettings } from './GeneralSettings'
import { ClaudeSettings } from './ClaudeSettings'
import { EmailSettings } from './EmailSettings'
import { LogSettings } from './LogSettings'
import { SiteAccounts } from './SiteAccounts'

export type SaveSettings = (patch: SettingsPatch) => Promise<boolean>

export function SettingsScreen() {
  const { settings, setSettings } = useAppData()
  if (!settings) return null

  const save: SaveSettings = async (patch) => {
    const result = await attempt(() => window.hirelane.saveSettings(patch))
    if (result) setSettings(result.value)
    return !!result
  }

  return (
    <div className="scroll">
      <div className="form-page">
        <ClaudeSettings settings={settings} save={save} />
        <ApplyingSettings settings={settings} save={save} />
        <EmailSettings settings={settings} save={save} />
        <SiteAccounts />
        <AppearanceSettings settings={settings} save={save} />
        <LogSettings />
      </div>
    </div>
  )
}
