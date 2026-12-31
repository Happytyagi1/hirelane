import { useId, useState } from 'react'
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
      <MoreKeys settings={settings} save={save} />
    </FormSection>
  )
}

const modelName = (id: string) => MODELS.find((m) => m.id === id)?.name ?? id

/** Each extra key is one more tab in Apply, working on one more job at the same time. */
function MoreKeys({ settings, save }: { settings: Settings; save: SaveSettings }) {
  const id = useId()
  const [model, setModel] = useState(settings.model)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)

  const add = async () => {
    setBusy(true)
    if (await save({ addKey: { model, key: key.trim() } })) setKey('')
    setBusy(false)
  }

  return (
    <div className="field">
      <span className="label">More keys</span>
      <p className="hint">
        Each key applies to one job at a time. Add more keys to apply to several jobs at once, one tab each in Apply.
        Key 1 is the key above with the model above.
      </p>
      {settings.extraKeys.map((k, i) => (
        <div className="secret-saved" key={k.id}>
          <span>Key {i + 2}</span>
          <span className="muted">{modelName(k.model)}</span>
          <button className="btn" disabled={busy} onClick={() => void save({ removeKey: k.id })}>Remove</button>
        </div>
      ))}
      <form className="input-row" onSubmit={(event) => { event.preventDefault(); if (key.trim()) void add() }}>
        <select className="input" aria-label="Model for the new key" value={model} onChange={(event) => setModel(event.target.value)}>
          {MODELS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <input
          id={id} type="password" className="input" autoComplete="off" spellCheck={false} aria-label="New API key"
          placeholder={model.startsWith('gemini-') ? 'AIza' : 'sk-ant-'} value={key} onChange={(event) => setKey(event.target.value)}
        />
        <button className="btn" disabled={!key.trim() || busy}>Add key</button>
      </form>
    </div>
  )
}
