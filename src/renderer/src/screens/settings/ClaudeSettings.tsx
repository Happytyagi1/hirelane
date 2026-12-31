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
  { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', note: 'Free with daily limits' },
  { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash-Lite', note: 'Free with daily limits, lighter' }
]

export function ClaudeSettings({ settings, save }: { settings: Settings; save: SaveSettings }) {
  const gemini = settings.model.startsWith('gemini-')
  return (
    <FormSection id="claude" title="AI" hint="Writes your resume and fills in forms. Choose Claude or Gemini.">
      <SecretField
        label="Claude API key"
        saved={settings.hasClaudeKey}
        savedText="Key saved"
        placeholder="sk-ant-"
        hint={<>Stored encrypted on this computer. <ExternalLink href="https://platform.claude.com/settings/keys">Get a key</ExternalLink></>}
        onSave={(apiKey) => save({ apiKey })}
      />
      <SecretField
        label="Gemini API key"
        saved={settings.hasGeminiKey}
        savedText="Key saved"
        placeholder="AIza"
        hint={<>Stored encrypted on this computer. <ExternalLink href="https://aistudio.google.com/apikey">Get a free key</ExternalLink></>}
        onSave={(geminiKey) => save({ geminiKey })}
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
      {gemini && (
        <p className="muted">
          On Gemini's free tier, Google may use what you send, such as your resume and answers, to improve its products.
          When the daily limit is used up, the queue waits until it resets. Claude fills in forms more reliably.
        </p>
      )}
      <TestButton label={gemini ? 'Test Gemini' : 'Test Claude'} disabled={!settings.hasApiKey} test={() => window.hirelane.testClaude()} />
    </FormSection>
  )
}
