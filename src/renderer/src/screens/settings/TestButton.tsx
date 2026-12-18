import { useState } from 'react'
import type { TestResult } from '@shared/types'
import { attempt } from '../../lib/toast'

interface Props {
  label: string
  disabled: boolean
  test: () => Promise<TestResult>
}

export function TestButton({ label, disabled, test }: Props) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<TestResult | null>(null)

  const run = async () => {
    setBusy(true)
    setResult(null)
    const outcome = await attempt(test)
    setBusy(false)
    if (outcome) setResult(outcome.value)
  }

  return (
    <div className="test-row">
      <button className="btn" disabled={disabled || busy} onClick={() => void run()}>{busy ? 'Testing' : label}</button>
      <p role="status" className={result ? (result.ok ? 'ok-text' : 'error-text') : undefined}>{result?.message}</p>
    </div>
  )
}
