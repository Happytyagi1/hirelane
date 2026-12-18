import { useEffect, useState, type ReactNode } from 'react'
import { TextField } from '../../components/Controls'

interface Props {
  label: string
  value: string
  hint?: ReactNode
  type?: 'text' | 'email' | 'number'
  min?: number
  max?: number
  placeholder?: string
  className?: string
  onCommit: (value: string) => Promise<boolean>
}

/** A field that saves when you leave it or press Enter. Invalid numbers go back to the saved value. */
export function CommitField({ value, onCommit, type = 'text', min, max, ...rest }: Props) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])

  const commit = async () => {
    let next = text.trim()
    if (type === 'number') {
      const number = Math.round(Number(next))
      if (!next || Number.isNaN(number)) return setText(value)
      next = String(Math.min(Math.max(number, min ?? number), max ?? number))
    }
    setText(next)
    if (next !== value && !(await onCommit(next))) setText(value)
  }

  return (
    <TextField
      {...rest}
      type={type}
      min={min}
      max={max}
      spellCheck={false}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => void commit()}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
    />
  )
}
