import { useEffect, useRef } from 'react'
import type { Application } from '@shared/types'
import { jobCompany, jobTitle } from '../lib/format'

export function JobCell({ app }: { app: Application }) {
  return (
    <>
      <span className="job-title">{jobTitle(app)}</span>
      <span className="job-company">{jobCompany(app)}</span>
    </>
  )
}

/** Brings a row into view when it is the one the user asked to see. */
export function useFlashRow(flash: boolean) {
  const ref = useRef<HTMLTableRowElement>(null)
  useEffect(() => {
    if (!flash) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ref.current?.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' })
  }, [flash])
  return ref
}
