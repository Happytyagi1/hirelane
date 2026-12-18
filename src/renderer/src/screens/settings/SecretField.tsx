import { Check } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'

interface Props {
  label: string
  saved: boolean
  savedText: string
  placeholder: string
  hint: ReactNode
  onSave: (value: string) => Promise<boolean>
}

/** A write-only secret: once saved it can be replaced or removed, never read back. */
export function SecretField({ label, saved, savedText, placeholder, hint, onSave }: Props) {
  const id = useId()
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (next: string) => {
    setBusy(true)
    const ok = await onSave(next)
    setBusy(false)
    if (!ok) return
    setValue('')
    setEditing(false)
  }

  if (saved && !editing) {
    return (
      <div className="field">
        <span className="label">{label}</span>
        <div className="secret-saved">
          <span className="ok-text"><Check size={15} aria-hidden /> {savedText}</span>
          <button className="btn" onClick={() => setEditing(true)}>Replace</button>
          <button className="btn" disabled={busy} onClick={() => void submit('')}>Remove</button>
        </div>
      </div>
    )
  }

  return (
    <form className="field" onSubmit={(event) => { event.preventDefault(); if (value.trim()) void submit(value.trim()) }}>
      <label htmlFor={id}>{label}</label>
      <div className="input-row">
        <input
          id={id} type="password" className="input" autoComplete="off" spellCheck={false} autoFocus={editing}
          placeholder={placeholder} value={value} aria-describedby={`${id}-hint`}
          onChange={(event) => setValue(event.target.value)}
        />
        <button className="btn primary" disabled={!value.trim() || busy}>Save</button>
        {editing && <button type="button" className="btn" onClick={() => { setEditing(false); setValue('') }}>Cancel</button>}
      </div>
      <div className="hint" id={`${id}-hint`}>{hint}</div>
    </form>
  )
}
