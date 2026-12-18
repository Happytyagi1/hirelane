import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { InputRequest, InputResponse, Question } from '@shared/types'
import { isTyping } from '../../lib/focus'
import { MAX_BUTTONS, QuestionField } from './QuestionField'

type Draft = Record<string, { value: string; remember: boolean }>

/** Half-written answers survive a visit to another screen. */
const drafts = new Map<string, Draft>()

const isPick = (q: Question) => q.type === 'choice' || q.type === 'multi'

function startingValue(q: Question): string {
  const suggestion = q.suggestion ?? ''
  if (q.type === 'choice') return q.options?.includes(suggestion) ? suggestion : ''
  if (q.type === 'multi') {
    const wanted = suggestion.split(/[\n;,]/).map((part) => part.trim())
    return (q.options ?? []).filter((o) => wanted.includes(o) || o === suggestion).join('\n')
  }
  return suggestion
}

function startingDraft(questions: Question[]): Draft {
  return Object.fromEntries(questions.map((q) => [q.id, { value: startingValue(q), remember: q.rememberable }]))
}

interface Props {
  request: Extract<InputRequest, { kind: 'questions' }>
  sending: boolean
  onSubmit: (answers: NonNullable<InputResponse['answers']>) => void
}

/** Several picks in one answer are sent one per line. */
export function QuestionsForm({ request, sending, onSubmit }: Props) {
  const { questions } = request
  const [draft, setDraft] = useState<Draft>(() => drafts.get(request.id) ?? startingDraft(questions))
  const [missing, setMissing] = useState<string | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const oneTap = questions.length === 1 && questions[0]?.type === 'choice' && (questions[0].options?.length ?? 0) <= MAX_BUTTONS

  useEffect(() => {
    drafts.set(request.id, draft)
  }, [request.id, draft])

  const focusQuestion = (id: string | undefined) => {
    if (!id) return
    const group = form.current?.querySelector(`[data-question="${CSS.escape(id)}"]`)
    const target = group?.querySelector<HTMLElement>('[aria-checked=true]') ?? group?.querySelector<HTMLElement>('.option, .input')
    target?.focus()
  }

  // A pick with no suggestion is not focused: a stray Enter must never choose an answer.
  useEffect(() => {
    if (isTyping()) return
    const first = questions[0]
    if (first && isPick(first) && !draft[first.id]?.value) form.current?.focus()
    else focusQuestion(first?.id)
  }, [])

  const submit = (values: Draft) => {
    if (sending) return
    const gap = questions.find((q) => q.required && !values[q.id]?.value.trim())
    if (gap) {
      setMissing(gap.id)
      focusQuestion(gap.id)
      return
    }
    onSubmit(
      questions.map((q) => ({
        questionId: q.id,
        value: values[q.id]?.value.trim() ?? '',
        remember: q.rememberable && !!values[q.id]?.remember
      }))
    )
  }

  const change = (id: string, patch: Partial<Draft[string]>): Draft => {
    const next = { ...draft, [id]: { ...draft[id]!, ...patch } }
    setDraft(next)
    setMissing(null)
    return next
  }

  const pick = (question: Question, option: string) => {
    if (sending) return
    let value = option
    if (question.type === 'multi') {
      const chosen = new Set(draft[question.id]!.value.split('\n'))
      if (!chosen.delete(option)) chosen.add(option)
      value = (question.options ?? []).filter((o) => chosen.has(o)).join('\n')
    }
    const next = change(question.id, { value })
    if (oneTap) submit(next)
  }

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!/^[1-9]$/.test(event.key) || event.ctrlKey || event.altKey || event.metaKey || event.repeat) return
      const active = document.activeElement
      if (active?.matches('select, textarea, input:not([type=checkbox])')) return
      const focusedId = active?.closest<HTMLElement>('[data-question]')?.dataset.question
      const target =
        questions.find((q) => q.id === focusedId && isPick(q)) ??
        questions.find((q) => isPick(q) && !draft[q.id]?.value)
      const option = target?.options?.[Number(event.key) - 1]
      if (!target || !option) return
      event.preventDefault()
      pick(target, option)
      if (target.type === 'choice' && !oneTap) focusQuestion(questions[questions.indexOf(target) + 1]?.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  /** Enter sends the form, except on an option that is not chosen yet: there it chooses. */
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    if ((event.target as HTMLElement).matches('[aria-checked=false], button[type=submit]')) return
    event.preventDefault()
    submit(draft)
  }

  return (
    <form
      ref={form}
      className="request-form"
      tabIndex={-1}
      noValidate
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault()
        submit(draft)
      }}
    >
      <div className="request-body">
        <h2 id="request-title" className="sr-only">{request.title}</h2>
        {questions.map((q) => (
          <QuestionField
            key={q.id}
            question={q}
            value={draft[q.id]!.value}
            remember={draft[q.id]!.remember}
            missing={missing === q.id}
            disabled={sending}
            onPick={(option) => pick(q, option)}
            onText={(value) => change(q.id, { value })}
            onRemember={(remember) => change(q.id, { remember })}
          />
        ))}
      </div>
      <div className="request-actions">
        <button type="submit" className="btn primary grow" disabled={sending}>{sending ? 'Sending' : questions.length > 1 ? 'Send answers' : 'Send answer'} <kbd>Enter</kbd></button>
      </div>
    </form>
  )
}
