import { Check } from 'lucide-react'
import { useId, type KeyboardEvent } from 'react'
import type { Question } from '@shared/types'

interface Props {
  question: Question
  value: string
  remember: boolean
  missing: boolean
  disabled: boolean
  onPick: (option: string) => void
  onText: (value: string) => void
  onRemember: (remember: boolean) => void
}

/** Past this many options a list is quicker than buttons. */
export const MAX_BUTTONS = 9

export function QuestionField({ question: q, value, remember, missing, disabled, onPick, onText, onRemember }: Props) {
  const id = useId()
  const options = q.options ?? []
  const asList = q.type === 'choice' && options.length > MAX_BUTTONS
  const described = [q.hint && `${id}-hint`, missing && `${id}-error`].filter(Boolean).join(' ') || undefined
  const shared = {
    'aria-labelledby': `${id}-label`,
    'aria-describedby': described,
    'aria-invalid': missing || undefined,
    className: 'input',
    disabled,
    value
  }

  return (
    <div className="question" data-question={q.id}>
      <p className="question-text" id={`${id}-label`}>
        {q.text}{!q.required && <span className="optional"> Optional</span>}
      </p>
      {q.hint && <p className="hint" id={`${id}-hint`}>{q.hint}</p>}

      {asList && (
        <select {...shared} onChange={(event) => onPick(event.target.value)}>
          <option value="" disabled>Choose one</option>
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      )}
      {!asList && (q.type === 'choice' || q.type === 'multi') && (
        <Options question={q} options={options} value={value} disabled={disabled} labelledBy={`${id}-label`} describedBy={described} onPick={onPick} />
      )}
      {q.type === 'text' && <input type="text" {...shared} onChange={(event) => onText(event.target.value)} />}
      {q.type === 'longtext' && (
        <>
          <textarea {...shared} rows={4} onChange={(event) => onText(event.target.value)} />
          <p className="hint">Shift + Enter for a new line</p>
        </>
      )}

      {missing && <p className="field-error" id={`${id}-error`} role="alert">This one needs an answer.</p>}
      {q.rememberable && (
        <label className="check">
          <input type="checkbox" checked={remember} disabled={disabled} onChange={(event) => onRemember(event.target.checked)} />
          Remember for next time
        </label>
      )}
    </div>
  )
}

interface OptionsProps {
  question: Question
  options: string[]
  value: string
  disabled: boolean
  labelledBy: string
  describedBy?: string
  onPick: (option: string) => void
}

function Options({ question, options, value, disabled, labelledBy, describedBy, onPick }: OptionsProps) {
  const multi = question.type === 'multi'
  const chosen = multi ? value.split('\n') : [value]

  const onArrow = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    buttons[(at + step + buttons.length) % buttons.length]?.focus()
  }

  return (
    <div className={options.length > 3 && options.every((o) => o.length <= 12) ? 'options short' : 'options'} role={multi ? 'group' : 'radiogroup'} aria-labelledby={labelledBy} aria-describedby={describedBy} onKeyDown={onArrow}>
      {options.map((option, index) => {
        const on = chosen.includes(option)
        return (
          <button key={option} type="button" className="option" role={multi ? 'checkbox' : 'radio'} aria-checked={on} disabled={disabled} onClick={() => onPick(option)}>
            {index < MAX_BUTTONS && <kbd aria-hidden>{index + 1}</kbd>}
            <span>{option}</span>
            {on && <Check size={15} aria-hidden />}
          </button>
        )
      })}
    </div>
  )
}
