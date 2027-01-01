import type { Settings } from '@shared/types'
import { ExternalLink } from '../../components/Controls'
import { FormSection } from '../profile/Editors'
import { SecretField } from './SecretField'
import type { SaveSettings } from './SettingsScreen'
import { TestButton } from './TestButton'

const MODELS = [
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', note: 'Best quality' },
  { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', note: 'Faster, about half the price' },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', note: 'Cheapest Claude, about 1 to 4 cents a job' },
]

export function ClaudeSettings({ settings, save }: { settings: Settings; save: SaveSettings }) {
  return (
    <FormSection id="claude" title="AI" hint="Writes your resume and fills in forms.">
      <SecretField
        label="Claude API key"
        saved={settings.hasClaudeKey}
        savedText="Key saved"
        placeholder="sk-ant-"
        hint={<>Stored encrypted on this computer. <ExternalLink href="https://platform.claude.com/settings/keys">Get a key</ExternalLink></>}
        onSave={(apiKey) => save({ apiKey })}
      />
      <fieldset className="field">
        <legend className="label">Model</legend>
        <div className="radio-list">
          {MODELS.map((model) => (
            <label key={model.id}>
              <input type="radio" name="model" checked={settings.model === model.id} onChange={() => void save({ model: model.id })} />
              <span>{model.name}</span>
              <span className="muted">{model.note}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <TestButton label="Test Claude" disabled={!settings.hasApiKey} test={() => window.hirelane.testClaude()} />
    </FormSection>
  )
}

