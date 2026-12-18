import { Plus, Trash2, X } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import type { ProfileBullet } from '@shared/types'
import { TextField } from '../../components/Controls'
import { newId } from '../../lib/format'

export function FormSection({ id, title, hint, children }: { id: string; title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="form-section" id={id} aria-labelledby={`${id}-title`}>
      <header>
        <h2 id={`${id}-title`}>{title}</h2>
        {hint && <p className="hint">{hint}</p>}
      </header>
      <div className="form-fields">{children}</div>
    </section>
  )
}

interface ListProps<T> {
  items: T[]
  onChange: (items: T[]) => void
  create: () => T
  addLabel: string
  name: (item: T) => string
  children: (item: T, set: (patch: Partial<T>) => void) => ReactNode
}

export function ListEditor<T extends object>({ items, onChange, create, addLabel, name, children }: ListProps<T>) {
  return (
    <>
      {items.map((item, index) => (
        <div className="entry" key={index}>
          <div className="entry-fields">
            {children(item, (patch) => onChange(items.map((other, i) => (i === index ? { ...other, ...patch } : other))))}
          </div>
          <button className="icon-btn" title="Remove" aria-label={`Remove ${name(item) || 'this entry'}`} onClick={() => onChange(items.filter((_, i) => i !== index))}>
            <Trash2 size={15} />
          </button>
        </div>
      ))}
      <button className="btn add" onClick={() => onChange([...items, create()])}><Plus size={14} aria-hidden /> {addLabel}</button>
    </>
  )
}

/** Short values shown as removable tags. Enter or a comma adds one. */
export function TagInput({ label, values, onChange }: { label: string; values: string[]; onChange: (values: string[]) => void }) {
  const id = useId()
  const [text, setText] = useState('')

  const add = (raw: string) => {
    const fresh = raw.split(',').map((v) => v.trim()).filter((v) => v && !values.includes(v))
    if (fresh.length) onChange([...values, ...new Set(fresh)])
    setText('')
  }

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="tag-input">
        {values.map((value) => (
          <span className="tag" key={value}>
            {value}
            <button aria-label={`Remove ${value}`} onClick={() => onChange(values.filter((v) => v !== value))}><X size={12} /></button>
          </span>
        ))}
        <input
          id={id}
          value={text}
          placeholder={values.length ? '' : 'Type and press Enter'}
          onChange={(event) => (event.target.value.includes(',') ? add(event.target.value) : setText(event.target.value))}
          onBlur={() => add(text)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              add(text)
            } else if (event.key === 'Backspace' && !text && values.length) onChange(values.slice(0, -1))
          }}
        />
      </div>
    </div>
  )
}

export function BulletEditor({ bullets, onChange }: { bullets: ProfileBullet[]; onChange: (bullets: ProfileBullet[]) => void }) {
  return (
    <div className="field">
      <span className="label">Bullet points</span>
      {bullets.map((bullet, index) => (
        <div className="bullet" key={bullet.id}>
          <textarea
            className="input"
            rows={2}
            aria-label={`Bullet point ${index + 1}`}
            value={bullet.text}
            onChange={(event) => onChange(bullets.map((b) => (b.id === bullet.id ? { ...b, text: event.target.value } : b)))}
          />
          <button className="icon-btn" title="Remove" aria-label={`Remove bullet point ${index + 1}`} onClick={() => onChange(bullets.filter((b) => b.id !== bullet.id))}><X size={15} /></button>
        </div>
      ))}
      <button className="link-btn" onClick={() => onChange([...bullets, { id: newId(), text: '' }])}>Add bullet point</button>
    </div>
  )
}

type Link = { label: string; url: string }

export function LinksEditor({ links, onChange }: { links: Link[]; onChange: (links: Link[]) => void }) {
  const set = (index: number, patch: Partial<Link>) => onChange(links.map((l, i) => (i === index ? { ...l, ...patch } : l)))
  return (
    <div className="field">
      <span className="label">Links</span>
      {links.map((link, index) => (
        <div className="link-row" key={index}>
          <TextField className="bare" label={`Link ${index + 1} name`} placeholder="GitHub" value={link.label} onChange={(event) => set(index, { label: event.target.value })} />
          <TextField className="bare" label={`Link ${index + 1} address`} placeholder="https://" value={link.url} onChange={(event) => set(index, { url: event.target.value })} />
          <button className="icon-btn" title="Remove" aria-label={`Remove link ${index + 1}`} onClick={() => onChange(links.filter((_, i) => i !== index))}><X size={15} /></button>
        </div>
      ))}
      <button className="link-btn" onClick={() => onChange([...links, { label: '', url: '' }])}>Add link</button>
    </div>
  )
}
