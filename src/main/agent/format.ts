import type { Profile } from '@shared/types'
import type { PageItem } from '../browser/controller'
import { endOf } from '../documents/base'

const MAX_SNAPSHOT = 26_000

/** Web text must not be able to close its tag and pose as the candidate or the app. */
export const asData = (text: string): string =>
  text.replace(/<(?=\s*\/?\s*(page|page_text|posting|profile|saved_answers|resume_for_this_job)\b)/gi, '(')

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
      item.required && 'required', item.disabled && 'disabled', item.checked && 'checked', item.mine && 'set by the candidate: keep',
      item.error && `error: ${item.error}`
    ].filter(Boolean)
    let line = `[${item.ref}] ${item.kind} "${item.label}"`
    // A private number the candidate typed is nobody else's business.
    const value = item.value && isForbiddenField(`${item.group ?? ''} ${item.label}`) ? '(private)' : item.value
    if (value && value !== item.label) line += ` = "${value}"`
    if (flags.length) line += ` (${flags.join(', ')})`
    if (item.options) {
      // A list of every country says little, and is paid for each time.
      const few = item.options.length > 100 ? 12 : 40
      line += ` options: ${item.options.slice(0, few).join(' | ')}`
      if (item.options.length > few) line += ` … ${item.options.length} in total; fill with the exact name`
    }
    lines.push(line)
  }
  let body = asData(lines.join('\n'))
  if (body.length > MAX_SNAPSHOT) body = `${body.slice(0, MAX_SNAPSHOT)}\n… cut. Act on what is shown, then snapshot again.`
  return `URL: ${url}\n<page>\n${body || '(nothing to interact with yet)'}\n</page>`
}

const refOf = (line: string) => /^\[(\w+)\]/.exec(line)?.[1]

/** The page Claude saw, brought up to date for fields it has since been told about. */
export function withReported(seen: string, page: string, refs: Set<string>): string {
  const told = page.split('\n').filter((l) => refs.has(refOf(l) ?? ''))
  const toldRefs = new Set(told.map(refOf))
  return [...seen.split('\n').filter((l) => !refOf(l) || !toldRefs.has(refOf(l))), ...told].join('\n')
}

/**
 * What to tell Claude about a page it has already seen: only the lines that differ.
 * The full page is sent when it is another page, was cut, or has changed a lot.
 */
export function pageUpdate(before: string, after: string): string {
  const [old, now] = [before.split('\n'), after.split('\n')]
  const cut = (lines: string[]) => lines.some((l) => l.startsWith('… cut.'))
  if (old[0] !== now[0] || cut(old) || cut(now)) return after
  const known = new Set(old)
  const changed: string[] = []
  let group = ''
  for (const line of now) {
    if (line.startsWith('? ')) group = line
    if (known.has(line)) continue
    // A field means little without the question above it.
    if (group && line !== group && line.startsWith('[') && !changed.includes(group)) changed.push(group)
    changed.push(line)
  }
  const refs = new Set(now.map(refOf))
  const left = new Set(now)
  const gone = old.filter((l) => !left.has(l) && !(refOf(l) && refs.has(refOf(l)))).map((l) => refOf(l) ?? l)
  const update = [
    now[0]!, 'Same page. Everything not mentioned here is as it was.',
    ...(gone.length ? [`Gone: ${gone.join(', ')}`] : []),
    ...(changed.length ? ['<page>', ...changed, '</page>'] : []),
    ...(gone.length || changed.length ? [] : ['Nothing has changed.'])
  ].join('\n')
  return update.length < after.length * 0.6 ? update : after
}

/** What a site did to an answer, when it did not keep it as written. Null when it kept it, or only put it in its own format. */
export function siteChange(wanted: string, kept: string): string | null {
  const [a, b] = [wanted, kept].map((s) => s.replace(/\s+/g, ' ').trim()) as [string, string]
  if (!b || a.toLowerCase() === b.toLowerCase()) return null
  const digits = (s: string) => [...s.replace(/\D/g, '')].sort().join('')
  // Phone numbers, amounts and dates are often rewritten: "2026-12-18" becomes "12/18/2026".
  if (!/\p{L}/u.test(a) && digits(a) === digits(b)) return null
  if (a.startsWith(b)) return `The site cut it to ${b.length} characters. Write a shorter answer.`
  const core = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  if (core(a) === core(b)) {
    const count = (s: string, c: string) => s.split(c).length - 1
    const lost = [...new Set(a.replace(/[\p{L}\p{N}]/gu, ''))].filter((c) => count(b, c) < count(a, c))
    return lost.length
      ? `The site removed ${lost.map((c) => (c === ' ' ? 'spaces' : c)).join(' ')} from it. If it now reads wrongly, write it again without them.`
      : null
  }
  // Such as "https://" or a country code put in front.
  return core(b).includes(core(a)) ? null : 'The site changed it. Check that it is still right.'
}

/**
 * Facts only the candidate can state. Filling one of these needs the id of an
 * answer they gave, so a guess can never reach an employer.
 */
const PERSONAL = new RegExp([
  'authori[sz]ed? to work', 'work authori[sz]ation', 'legally', 'eligib', 'entitled to work', 'right to work', 'sponsor',
  '\\bvisa\\b', 'immigration', 'work permit', 'citizen', 'permanent resident', 'nationality',
  'salary', 'salaire', 'compensation', 'remuneration', 'rémunération', 'pay (rate|range|expect)', '(desired|expected|target|minimum|preferred)( \\w+)? pay\\b', 'hourly rate', '\\bwage',
  'gender', 'pronoun', '\\bsex\\b', 'sexual', '\\brace\\b', 'racial', 'ethnic', 'hispanic', 'latin[oax]',
  'indigenous', 'aboriginal', 'visible minority', 'veteran', 'military', 'disabilit', 'accommodation',
  'criminal', 'convict', 'felony', 'background check', 'drug (test|screen)', 'security clearance',
  'relocat', 'willing to', 'able to commute', 'notice period', 'start date', 'available to start', 'availability', 'earliest',
  'disponible', 'dates? (are you )?available', 'available (date|from|on)\\b', 'when (can|could|would) you (be )?(start|available|able to start)', 'when are you available',
  'years of', 'how many years', 'how long have you', '\\bgpa\\b', 'grade point',
  'date of birth', '\\bage\\b', '18 years', 'over 18', 'street address', 'address line', 'postal', 'zip code',
  'previously (worked|employed|applied)', 'worked (for|at) ', 'related to', 'relative', 'non-?compete', 'referred by', 'employee referral'
].join('|'), 'i')

export const needsCandidateAnswer = (question: string): boolean => PERSONAL.test(question)

/** A certificate's issuer typed as a school: only the profile's own education goes in Education. */
export function certificateAsSchool(question: string, answer: string, profile: Profile): boolean {
  if (!/school|institution|university|college/i.test(question)) return false
  const key = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const value = key(answer)
  if (!value || profile.education.some((e) => key(e.school) === value || key(e.school).includes(value))) return false
  return profile.certifications.some((c) => [c.issuer, c.name].some((t) => key(t).split(/ and /).includes(value) || key(t) === value))
}

/** 14 characters fits most rules (often 8 to 18, or 12 and up), with upper, lower, digit and symbol. */
export function makePassword(maxLength = 14, random: (n: number) => Uint8Array): string {
  const length = Math.max(8, Math.min(14, maxLength))
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  const tail = [...random(length - 4)].map((b) => letters[b % letters.length]).join('')
  return `Hk7!${tail}`
}

/** Whether a page says it sent a code or a verification email, so waiting for one makes sense. */
export const pageExpectsEmail = (text: string): boolean =>
  /\b(code|passcode|otp|one[- ]time|verif\w*|activat\w*)\b|confirm (your )?e-?mail|check your (e-?mail|inbox)|(sent|emailed) (you )?(an? )?(e-?mail|link|message)/i.test(text)

/** "Did you graduate?" answered Yes while every program in the profile ends in the future. */
export function wrongGraduation(question: string, answer: string, profile: Profile, now = new Date()): boolean {
  if (!/did you graduate|have you graduated|\bgraduated\?/i.test(question) || !/^\s*(yes|true)\b/i.test(answer)) return false
  const month = now.getFullYear() * 12 + now.getMonth()
  const ends = profile.education.map((e) => (/expected/i.test(e.dates) ? Infinity : endOf(e.dates)))
  return ends.length > 0 && ends.every((end) => end > month)
}

/** "How did you hear about us?": the candidate chose to always answer with the first option. */
export const isSourceQuestion = (question: string): boolean =>
  /how did you (hear|learn|find out|find|come across)|where did you (hear|find|see|learn)|source of (this )?(application|applicant|referral)|(applicant|candidate|job|referral) source\b/i.test(question)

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

const SECTIONS: [RegExp, (p: Profile) => unknown[]][] = [
  [/work experience|employment|work history/i, (p) => p.experience], [/education/i, (p) => p.education],
  [/language/i, (p) => p.languages], [/certification|licen[cs]e/i, (p) => p.certifications]
]

/** Sections such as Languages that still show only their Add button although the profile has entries for them. */
export function unopenedSections(items: PageItem[], profile: Profile): string[] {
  const opened = new Set(items.filter((i) => i.group && FILLABLE.includes(i.kind)).map((i) => i.group))
  return [...new Set(items
    .filter((i) => i.kind === 'button' && i.group && !i.disabled && /^add\b/i.test(i.label.trim()) && !/another/i.test(i.label) && !opened.has(i.group))
    .filter((i) => SECTIONS.some(([name, entries]) => name.test(i.group!) && entries(profile).length))
    .map((i) => i.group!.trim()))]
}

const FILLABLE = ['text', 'email', 'tel', 'url', 'number', 'date', 'month', 'textarea', 'select', 'combobox', 'radio']
// Blank is normal for these.
const RARELY_NEEDED =
  /^search\b|middle (name|initial)|preferred (first |last )?name|nickname|maiden|former name|suffix|prefix|salutation|extension|\bfax\b|(address|street)( line)? ?[23]|apartment|\bunit\b|\bsuite\b|(secondary|alternate|other|home|work) (phone|email)|twitter|facebook|instagram|tiktok|referral code|promo|(certification|certificate|licen[cs]e|credential) (number|no\b|id)|expir(y|ation)/i
const PLACEHOLDER = /^\W*(please )?(select|choose|no selection|none selected)\b.{0,20}$/i

/** Fields to fill in that were not on the page before, such as follow-up questions. */
export const newFields = (before: PageItem[], after: PageItem[]): PageItem[] => {
  const known = new Set(before.map((i) => i.ref))
  return after.filter((i) => i.ref && !known.has(i.ref) && [...FILLABLE, 'checkbox', 'file'].includes(i.kind))
}

/** Questions still unanswered on the page that usually matter, required or not. */
export function blankFields(items: PageItem[]): string[] {
  const answered = new Set(items.filter((i) => i.kind === 'radio' && i.checked).map((i) => i.group))
  const blank = items.filter((i) => i.ref && !i.disabled && FILLABLE.includes(i.kind) &&
    (i.kind === 'radio' ? i.group && !answered.has(i.group) : !i.value || PLACEHOLDER.test(i.value) ||
      (/degree|major|discipline|field of study|program/i.test(`${i.group ?? ''} ${i.label}`) && /^(n\/?a|none|not applicable)$/i.test(i.value.trim()))))
  const names = blank.map((i) => (i.kind === 'radio' ? i.group! : i.label || i.group || '').trim() || (i.required ? `Field with no readable name [${i.ref}]` : ''))
  return [...new Set(names)].filter((n) => n && !RARELY_NEEDED.test(n) && !COVER_LETTER.test(n) && !isForbiddenField(n))
}

/** A resume section heading inside one answer: a site's "autofill from resume" copied too much. */
const RESUME_HEADING = /(^|\s)(PROJECTS|EDUCATION|CERTIFICATIONS|LANGUAGES & TECHNOLOGIES|WORK EXPERIENCE|EXPERIENCE|SKILLS)(\s|$)/

/** Text fields that hold pieces of the resume beyond their own entry. */
export const spilledFields = (items: PageItem[]): string[] => [...new Set(items
  .filter((i) => i.ref && !i.disabled && ['text', 'textarea'].includes(i.kind) && i.value && i.value.length > 80 && RESUME_HEADING.test(i.value))
  .map((i) => (i.label || i.group || `Field ${i.ref}`).trim()))]

const COVER_LETTER = /cover(ing)? ?letter|motivation(al)? letter|letter of (interest|motivation)/i

/** Whether the page has a place for a cover letter that is still empty. */
export function offersCoverLetter(items: PageItem[]): boolean {
  const places = items.filter((i) => i.ref && !i.disabled && COVER_LETTER.test(`${i.group ?? ''} ${i.label}`) &&
    (i.kind !== 'link' || /attach|upload|add/i.test(i.label)))
  return places.length > 0 && !places.some((i) => (i.kind !== 'button' && i.value) || /\.(pdf|docx?|txt|rtf)\b/i.test(i.label))
}

/** Whether the page has a file field for a resume that is still empty. */
export const offersResume = (items: PageItem[]): boolean => items.some((i) =>
  i.ref && i.kind === 'file' && !i.value && !i.disabled && /resume|résumé|\bcv\b/i.test(`${i.group ?? ''} ${i.label}`) && !/auto-?fill|parse/i.test(i.label))

/** Whether the page an element was on is no longer there, because it was loaded again or left. */
export const pageIsGone = (ref: string, items: PageItem[]): boolean => {
  const page = ref.split('e')[0]
  return !items.some((i) => i.ref?.split('e')[0] === page)
}

/** Buttons that start or continue an application with no resume. */
export const skipsResume = (label: string): boolean =>
  /\b(without|no|skip)( (a|my|the|your|adding|attaching|uploading))*( a| my| your)? (resume|résumé|cv)\b|(resume|résumé|cv) later\b/i.test(label)

/**
 * The option to choose instead, when a form has no college diploma and something
 * else was picked. An associate degree is its closest match.
 */
export function betterDegree(question: string, value: string, options: string[] | undefined, profile: Profile): string | null {
  const diplomaOnly = profile.education.length > 0 && profile.education.every((e) => /\bdiploma\b/i.test(e.credential) && !/high school|bachelor|master/i.test(e.credential))
  if (!diplomaOnly || !/degree|education|qualification|credential/i.test(question)) return null
  // Custom dropdowns do not list their options in advance.
  if (!options) return /^(other|bachelor|master|high school)/i.test(value.trim()) ? "Associate's Degree" : null
  const associate = options.find((o) => /\bassociate/i.test(o))
  const hasDiploma = options.some((o) => /diploma/i.test(o) && !/high school|secondary|\bged\b/i.test(o))
  return associate && !hasDiploma && !/\bassociate/i.test(value) ? associate : null
}

/** Buttons that leave the current page of the form. */
export const movesOn = (label: string): boolean =>
  /^(next|continue|proceed|review|save (and|&) (continue|next|proceed|review))\b/i.test(label.trim())

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

export const pageContains = (page: string, quote: string): boolean =>
  squash(quote).length >= 12 && squash(page).includes(squash(quote))
