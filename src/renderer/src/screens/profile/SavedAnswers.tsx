import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { SavedAnswer } from '@shared/types'
import { TextArea, TextField } from '../../components/Controls'
import { attempt } from '../../lib/toast'
import { FormSection } from './Editors'

type Editing = { id?: string; question: string; answer: string }

/** Saved one at a time, apart from the profile's own Save button. */
export function SavedAnswers() {
  const [answers, setAnswers] = useState<SavedAnswer[]>([])
  const [editing, setEditing] = useState<Editing | null>(null)

  const load = async () => {
    const result = await attempt(() => window.hirelane.listAnswers())
    if (result) setAnswers(result.value)
  }
  useEffect(() => { void load() }, [])

  const save = async (entry: Editing) => {
    if (!(await attempt(() => window.hirelane.saveAnswer(entry)))) return
    setEditing(null)
    await load()
  }
  const remove = async (id: string) => {
    if (await attempt(() => window.hirelane.deleteAnswer(id))) await load()
  }

  const editor = editing && (
    <form className="answer-form" onSubmit={(event) => { event.preventDefault(); void save(editing) }}>
      <TextField label="Question" autoFocus={!editing.id} value={editing.question} onChange={(e) => setEditing({ ...editing, question: e.target.value })} />
      <TextArea label="Answer" rows={2} autoFocus={!!editing.id} value={editing.answer} onChange={(e) => setEditing({ ...editing, answer: e.target.value })} />
      <div className="button-row">
        <button className="btn primary" disabled={!editing.question.trim() || !editing.answer.trim()}>Save answer</button>
        <button type="button" className="btn" onClick={() => setEditing(null)}>Cancel</button>
      </div>
    </form>
  )

  return (
    <FormSection id="answers" title="Saved answers" hint="Reused when a form asks the same thing. Each one saves on its own.">
      {answers.length === 0 && !editing && <p className="muted">None yet. Tick “Remember for next time” when you answer a question.</p>}
      {answers.length > 0 && (
        <ul className="answers">
          {answers.map((item) => (
            <li key={item.id}>
              {editing?.id === item.id ? editor : (
                <>
                  <div>
                    <p className="answer-question">{item.question}</p>
                    <p className="answer-text">{item.answer}</p>
                  </div>
                  <button className="icon-btn" title="Edit" aria-label={`Edit answer: ${item.question}`} onClick={() => setEditing(item)}><Pencil size={15} /></button>
                  <button className="icon-btn" title="Delete" aria-label={`Delete answer: ${item.question}`} onClick={() => void remove(item.id)}><Trash2 size={15} /></button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && !editing.id ? editor : (
        <button className="btn add" onClick={() => setEditing({ question: '', answer: '' })}><Plus size={14} aria-hidden /> Add answer</button>
      )}
    </FormSection>
  )
}
