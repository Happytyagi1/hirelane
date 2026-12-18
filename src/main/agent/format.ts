import type { Profile } from '@shared/types'
import type { PageItem } from '../browser/controller'

const MAX_SNAPSHOT = 26_000

/** The page as short text lines Claude can read and point at. */
export function formatSnapshot(items: PageItem[], url: string): string {
  const lines: string[] = []
  let lastGroup = ''
  for (const item of items) {
    if (!item.ref) {
      lines.push(item.kind === 'heading' ? `# ${item.label}` : `! ${item.label}`)
      continue
    }
    if (item.group && item.group !== lastGroup && item.group !== item.label) lines.push(`? ${item.group}`)
    lastGroup = item.group || lastGroup
    const flags = [
      item.required && 'required', item.disabled && 'disabled', item.checked && 'checked',
      item.error && `error: ${item.error}`
    ].filter(Boolean)
    let line = `[${item.ref}] ${item.kind} "${item.label}"`
    if (item.value && item.value !== item.label) line += ` = "${item.value}"`
    if (flags.length) line += ` (${flags.join(', ')})`
    if (item.options) {
      line += ` options: ${item.options.slice(0, 40).join(' | ')}`
      if (item.options.length > 40) line += ` … ${item.options.length} in total; fill with the exact name`
    }
    lines.push(line)
  }
  let body = lines.join('\n')
  if (body.length > MAX_SNAPSHOT) body = `${body.slice(0, MAX_SNAPSHOT)}\n… cut. Act on what is shown, then snapshot again.`
  return `URL: ${url}\n<page>\n${body || '(nothing to interact with yet)'}\n</page>`
}

/**
 * Facts only the candidate can state. Filling one of these needs the id of an
 * answer they gave, so a guess can never reach an employer.
 */
const PERSONAL = new RegExp([
  'authori[sz]ed? to work', 'work authori[sz]ation', 'legally', 'eligib', 'entitled to work', 'right to work', 'sponsor',
  '\\bvisa\\b', 'immigration', 'work permit', 'citizen', 'permanent resident', 'nationality',
  'salary', 'compensation', 'pay (rate|expect)', 'hourly rate', '\\bwage',
  'gender', 'pronoun', '\\bsex\\b', 'sexual', '\\brace\\b', 'racial', 'ethnic', 'hispanic', 'latin[oax]',
  'indigenous', 'aboriginal', 'visible minority', 'veteran', 'military', 'disabilit', 'accommodation',
  'criminal', 'convict', 'felony', 'background check', 'drug (test|screen)', 'security clearance',
  'relocat', 'willing to', 'able to commute', 'notice period', 'start date', 'available to start', 'availability', 'earliest',
  'years of', 'how many years', 'how long have you', '\\bgpa\\b', 'grade point',
  'date of birth', '\\bage\\b', '18 years', 'over 18', 'street address', 'address line', 'postal', 'zip code',
  'previously (worked|employed|applied)', 'worked (for|at) ', 'related to', 'relative', 'non-?compete', 'how did you hear', 'referred'
].join('|'), 'i')

export const needsCandidateAnswer = (question: string): boolean => PERSONAL.test(question)

/** Never typed by the app, whatever a page says. */
const FORBIDDEN =
  /social (security|insurance)|\bssn\b|\bsin\b|passport (no|num)|driver'?s? licen[cs]e (no|num)|credit card|card number|\bcvv\b|bank account|routing number|\biban\b/i

export const isForbiddenField = (question: string): boolean => FORBIDDEN.test(question)

export const looksLikeFinalSubmit = (label: string): boolean =>
  /^(submit|send|finish|complete)( my| your| the)?( job)?( application| form)?( now)?$/i.test(label.trim()) ||
  /submit (my |your )?application/i.test(label)

/** Sections a review page shows as blank although the profile has something for them. */
export function emptySections(page: string, profile: Profile): string[] {
  const sections: [string, unknown[]][] = [
    ['Work Experience', profile.experience], ['Education', profile.education], ['Languages', profile.languages],
    ['Skills', profile.skills], ['Certifications', profile.certifications]
  ]
  return sections
    .filter(([name, entries]) => entries.length && new RegExp(`(^|\\n)\\s*${name}\\s*\\n\\s*No Response`, 'i').test(page))
    .map(([name]) => name)
}

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

export const pageContains = (page: string, quote: string): boolean =>
  squash(quote).length >= 12 && squash(page).includes(squash(quote))
