import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({}))

import { emptySections, formatSnapshot, isForbiddenField, looksLikeFinalSubmit, needsCandidateAnswer, pageContains } from '../src/main/agent/format'
import { Store, urlKey } from '../src/main/store'
import { profile } from './documents/fixture'

describe('questions only the candidate can answer', () => {
  it.each([
    'Are you legally authorized to work in Canada?', 'Will you now or in the future require sponsorship?', 'Desired salary',
    'Gender', 'Race / Ethnicity', 'Are you a protected veteran?', 'Earliest start date', 'Are you willing to relocate?',
    'How many years of Python experience do you have?', 'Postal code', 'How did you hear about us?'
  ])('%s', (q) => expect(needsCandidateAnswer(q)).toBe(true))

  it.each(['First name', 'Email', 'Phone', 'LinkedIn profile', 'Why do you want to work here?', 'School', 'Language', 'Project manager name', 'City'])(
    'can be filled from the profile: %s', (q) => expect(needsCandidateAnswer(q)).toBe(false))

  it('never types government or bank numbers', () => {
    for (const q of ['Social Insurance Number', 'SSN (last 4)', 'SIN', 'Credit card number']) expect(isForbiddenField(q)).toBe(true)
    for (const q of ['Business name', 'Since when', 'Single choice']) expect(isForbiddenField(q)).toBe(false)
  })
})

it('recognizes the button that sends the application', () => {
  for (const l of ['Submit', 'Submit application', 'Submit your application', 'Send application', ' Submit ']) expect(looksLikeFinalSubmit(l)).toBe(true)
  for (const l of ['Apply', 'Next', 'Save and continue', 'Submit resume later', 'Sign in']) expect(looksLikeFinalSubmit(l)).toBe(false)
})

it('finds sections a review page shows blank although the profile has entries', () => {
  const page = 'Review\nWork Experience\nNo Response\nEducation\n No Response\nLanguages\nEnglish\nSkills\nPython\nWebsites\nNo Response'
  expect(emptySections(page, { ...profile, experience: [] })).toEqual(['Education'])
  expect(emptySections(page, { ...profile, experience: [], education: [] })).toEqual([])
})

it('accepts a confirmation only when the page shows it', () => {
  const page = 'Thank you for\n  applying!\nWe will be in touch.'
  expect(pageContains(page, 'thank you for applying!')).toBe(true)
  expect(pageContains(page, 'Application received')).toBe(false)
  expect(pageContains(page, 'Thank')).toBe(false)
})

it('formats the page for Claude', () => {
  const text = formatSnapshot([
    { kind: 'heading', label: 'Apply' },
    { ref: 'f0e1', kind: 'text', label: 'Name', required: true, value: 'Alex' },
    { ref: 'f0e2', kind: 'radio', label: 'Yes', group: 'Authorized?' },
    { ref: 'f0e3', kind: 'radio', label: 'No', group: 'Authorized?', checked: true }
  ], 'https://x.test/')
  expect(text).toContain('# Apply\n[f0e1] text "Name" = "Alex" (required)\n? Authorized?\n[f0e2] radio "Yes"\n[f0e3] radio "No" (checked)')
})

describe('store', () => {
  const create = () => new Store(':memory:', () => 14)

  it('treats the same job with tracking parameters as one', () => {
    expect(urlKey('https://www.jobs.test/a/1/?utm_source=x&gh_src=y')).toBe(urlKey('https://jobs.test/a/1'))
    expect(urlKey('https://jobs.test/a?gh_jid=1')).not.toBe(urlKey('https://jobs.test/a?gh_jid=2'))
  })

  it('stamps the applied date once and flags silence', () => {
    const store = create()
    const { id } = store.addApplication('https://jobs.test/1')
    store.updateApplication(id, { status: 'applied', appliedAt: new Date(Date.now() - 15 * 86_400_000).toISOString() })
    const before = store.application(id)!
    expect(before.noResponse).toBe(true)
    store.updateApplication(id, { status: 'interview' })
    expect(store.application(id)).toMatchObject({ appliedAt: before.appliedAt, noResponse: false })
  })

  it('pauses interrupted runs and warns when they may have been sent', () => {
    const store = create()
    const a = store.addApplication('https://jobs.test/1')
    const b = store.addApplication('https://jobs.test/2')
    for (const x of [a, b]) store.updateApplication(x.id, { status: 'running' })
    store.markSubmitClicked(b.id)
    store.recoverInterrupted()
    expect(store.application(a.id)).toMatchObject({ status: 'paused', statusNote: 'Stopped when Hirelane closed' })
    expect(store.application(b.id)!.statusNote).toMatch(/May already be sent/)
  })

  it('updates a saved answer instead of duplicating it', () => {
    const store = create()
    store.saveAnswer('Need sponsorship?', 'No')
    store.saveAnswer('Need sponsorship?', 'Yes')
    expect(store.answers().map((a) => a.answer)).toEqual(['Yes'])
  })
})
