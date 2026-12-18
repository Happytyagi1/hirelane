import type { Settings } from '@shared/types'
import { SwitchRow } from '../../components/Controls'
import { FormSection } from '../profile/Editors'
import { CommitField } from './CommitField'
import type { SaveSettings } from './SettingsScreen'

interface Props {
  settings: Settings
  save: SaveSettings
}

export function ApplyingSettings({ settings, save }: Props) {
  return (
    <FormSection id="applying" title="Applying">
      <SwitchRow
        label="Review before submitting"
        hint={settings.reviewBeforeSubmit
          ? 'Hirelane shows you the answers and waits for your go-ahead.'
          : 'Off: applications are sent as soon as the form is complete.'}
        checked={settings.reviewBeforeSubmit}
        onChange={(reviewBeforeSubmit) => void save({ reviewBeforeSubmit })}
      />
      <CommitField
        className="short"
        type="number" min={1} max={180}
        label="Days before “No response”"
        hint="Counted from the day you applied."
        value={String(settings.noResponseDays)}
        onCommit={(value) => save({ noResponseDays: Number(value) })}
      />
    </FormSection>
  )
}

const THEMES = [
  { id: 'system', name: 'Same as Windows' },
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' }
] as const

export function AppearanceSettings({ settings, save }: Props) {
  return (
    <FormSection id="appearance" title="Appearance">
      <fieldset className="field">
        <legend className="label">Theme</legend>
        <div className="radio-list">
          {THEMES.map((theme) => (
            <label key={theme.id}>
              <input type="radio" name="theme" checked={settings.theme === theme.id} onChange={() => void save({ theme: theme.id })} />
              <span>{theme.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </FormSection>
  )
}
