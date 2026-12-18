import { describe, expect, it } from 'vitest'
import type { ApplicationStatus, UpdateCategory } from '@shared/types'
import { nextStatus } from '../../src/main/email'
import { matchApplication } from '../../src/main/email/match'
import { isLikelyJobMail, worthDownloading } from '../../src/main/email/prefilter'
import { classifyByRules, guessCompany } from '../../src/main/email/rules'
import { app, JUNK, mail } from './helpers'

const ctx = { ownAddress: 'me@example.com', companies: ['Acme', 'Ramp'] }

describe('prefilter', () => {
  it.each([
    ['ATS sender', { fromName: 'Globex', fromAddress: 'no-reply@us.greenhouse-mail.io', subject: 'Thank you for applying to Globex' }],
    ['Workday tenant', { fromName: 'Globex', fromAddress: 'globex@myworkday.com', subject: 'An update from Globex' }],
    ['ATS req number', { fromName: 'Globex', fromAddress: 'x@icims.com', subject: 'Req 1234 Software Engineer job application' }],
    ['ATS in spam', { folder: JUNK, fromAddress: 'x@hire.lever.co', subject: 'Interview' }],
    ['known company', { subject: 'Next steps', text: 'Can we schedule a call about the role?' }],
    ['unknown company', { fromName: 'Jo', fromAddress: 'jo@initech.com', subject: 'Interview for Data Analyst', text: 'Your interview with our hiring team for the role is on Monday.' }]
  ])('accepts %s', (_name, over) => {
    expect(isLikelyJobMail(mail(over), ctx)).toBe(true)
  })

  it.each([
    ['LinkedIn alert', { fromAddress: 'jobalerts-noreply@linkedin.com', subject: 'Acme is looking for a Software Engineer' }],
    ['Indeed digest', { fromAddress: 'alert@indeed.com', subject: 'Software Engineer at Acme + 12 new jobs in Toronto' }],
    ['ATS job alert', { fromAddress: 'no-reply@greenhouse.io', subject: 'New jobs at Acme' }],
    ['hiring promo', { fromName: 'LinkedIn', fromAddress: 'x@linkedin.com', subject: 'Acme is hiring' }],
    ['own sent mail', { fromAddress: 'Me@example.com', subject: 'Re: interview' }],
    ['login code', { fromAddress: 'no-reply@greenhouse.io', subject: 'Security code for your application to Acme' }],
    ['shop receipt from known company', { subject: 'Your Acme order has shipped', text: 'Track your parcel.' }],
    ['lowercase look-alike', { fromName: 'Gym', fromAddress: 'hi@gym.com', subject: 'Time to ramp up' }],
    ['stranger in spam', { folder: JUNK, fromName: 'HR', fromAddress: 'hr@quick-cash.biz', subject: 'Job offer', text: 'We are pleased to offer you a job position' }],
    ['credit card', { fromName: 'Bank', fromAddress: 'a@bank.com', subject: 'Your application', text: 'Thank you for applying for a credit card. Your application was received. Applicants...' }],
    ['friend', { fromName: 'Sam', fromAddress: 'sam@mail.com', subject: 'Dinner?', text: 'I got a job interview!' }]
  ])('rejects %s', (_name, over) => {
    expect(isLikelyJobMail(mail(over), ctx)).toBe(false)
  })

  it('does not download bodies of unrelated mail', () => {
    expect(worthDownloading(mail({ fromName: 'Shop', fromAddress: 'a@shop.com', subject: 'Big sale' }), ctx)).toBe(false)
  })
})

describe('classifyByRules', () => {
  const cases: [UpdateCategory, string][] = [
    ['rejection', 'Thank you for applying. After careful review, we will not be moving forward with your application.'],
    ['rejection', 'Thanks for your interest in Acme. We have decided to pursue other candidates at this time.'],
    ['rejection', 'Thank you for interviewing with us. Unfortunately, this is not the outcome we hoped for.'],
    ['rejection', "We won’t be moving forward at this time, but if you see another role that fits, please apply.".replace('’', "'")],
    ['rejection', 'We have decided to move forward with candidates whose experience more closely matches our needs.'],
    ['rejection', 'We received your application. The position has been filled.'],
    ['rejection', 'We regret to inform you that you were not selected for an interview.'],
    ['rejection', 'We are unable to extend an offer for this role.'],
    ['received', "Thank you for applying! We'll contact you for an interview if your experience is a match."],
    ['received', 'We received your application. If you are not selected for this position, keep an eye on our careers page.'],
    ['received', 'Thanks for applying. Due to volume, unfortunately we cannot respond to every applicant individually.'],
    ['received', 'Thank you for applying. Only candidates selected for an interview will be contacted.'],
    ['received', 'Your application has been received. A recruiter may contact you to schedule an interview.'],
    ['interview', "Hi! We'd like to invite you to a 30 minute interview with our team."],
    ['interview', 'Thank you for applying. Please let us know if you are free to schedule a call on Tuesday.'],
    ['interview', 'Unfortunately I have a conflict and need to reschedule our interview. Does Friday work?'],
    ['interview', 'Could you share your availability for next week?'],
    ['offer', 'We are thrilled to offer you the position of Software Engineer. Your offer letter is attached.'],
    ['action_needed', 'Thanks for applying. Please complete the online assessment within 5 days.'],
    ['action_needed', 'Please verify your email to finish.'],
    ['other', 'Hope you are well.']
  ]
  it.each(cases)('%s: %s', (category, text) => {
    expect(classifyByRules({ subject: 'Acme', text }).category).toBe(category)
  })

  it('reads wrapped lines as one sentence', () => {
    const text = "We'll contact you for an\ninterview if your skills\nare a match. Thank you for applying."
    expect(classifyByRules({ subject: 'Hello', text }).category).toBe('received')
  })

  it('ignores the quoted conversation', () => {
    const text = 'See you then.\n\nOn Mon, Dec 14, 2026 at 9:00 AM Jo <jo@acme.com> wrote:\n> we would like to invite you to an interview'
    expect(classifyByRules({ subject: 'Re: hi', text }).category).toBe('other')
  })

  it('is unsure when only "unfortunately" hints at a no', () => {
    expect(classifyByRules({ subject: '', text: 'Unfortunately this is the end of the road.' })).toEqual({ category: 'rejection', confident: false })
  })
})

describe('matchApplication', () => {
  const engineer = app()
  const senior = app({ id: 'a2', title: 'Senior Software Engineer' })
  const globex = app({ id: 'g', company: 'Globex, Inc.', title: 'Data Analyst' })

  it('matches by sender, ignoring the legal suffix', () => {
    expect(matchApplication(mail({ fromName: 'Jo', fromAddress: 'jo@globex.com' }), [engineer, globex])?.id).toBe('g')
  })
  it('uses the role title when a company has several applications', () => {
    expect(matchApplication(mail({ text: 'About the Senior Software Engineer role.' }), [engineer, senior])?.id).toBe('a2')
    expect(matchApplication(mail({ text: 'About the Software Engineer role.' }), [engineer, senior])?.id).toBe('a1')
  })
  it('returns null when ambiguous', () => {
    expect(matchApplication(mail({ text: 'An update.' }), [engineer, senior])).toBeNull()
    expect(matchApplication(mail({ subject: 'Acme and Globex' }), [engineer, globex])).toBeNull()
  })
  it('returns null when the mail names a different role', () => {
    expect(matchApplication(mail({ text: 'Thank you for applying for the Marketing Manager position.' }), [engineer])).toBeNull()
  })
  it('trusts company names in the body only from an ATS', () => {
    const text = 'Your background at Acme is impressive.'
    expect(matchApplication(mail({ fromName: 'Jo', fromAddress: 'jo@initech.com', subject: 'Hello', text }), [engineer])).toBeNull()
    expect(matchApplication(mail({ fromName: '', fromAddress: 'no-reply@ashbyhq.com', subject: 'Hello', text }), [engineer])?.id).toBe('a1')
  })
})

it('guesses the company when nothing matches', () => {
  expect(guessCompany(mail({ fromName: 'Initech Recruiting Team', fromAddress: 'a@b.com', subject: 'Hi' }))).toBe('Initech')
  expect(guessCompany(mail({ fromName: '', fromAddress: 'no-reply@lever.co', subject: 'Thank you for applying to Initech' }))).toBe('Initech')
})

describe('nextStatus', () => {
  const cases: [ApplicationStatus, UpdateCategory, ApplicationStatus | null][] = [
    ['applied', 'received', null],
    ['applied', 'action_needed', 'in_review'],
    ['applied', 'interview', 'interview'],
    ['in_review', 'rejection', 'rejected'],
    ['interview', 'received', null],
    ['interview', 'action_needed', null],
    ['interview', 'offer', 'offer'],
    ['offer', 'interview', null],
    ['rejected', 'received', null],
    ['rejected', 'interview', null],
    ['withdrawn', 'offer', null],
    ['running', 'received', null],
    ['failed', 'received', 'applied'],
    ['failed', 'action_needed', null],
    ['applied', 'other', null]
  ]
  it.each(cases)('%s + %s -> %s', (current, category, expected) => {
    expect(nextStatus(current, category)).toBe(expected)
  })
})
