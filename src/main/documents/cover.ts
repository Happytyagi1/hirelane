import { z } from 'zod'
import type { CoverLetterContent, JobPosting, Profile } from '@shared/types'
import type { Claude } from '../claude'
import { contactRow } from './base'
import { postingBlock, UNTRUSTED_RULE } from './prompt'
import { isTechnicalSkill, mentionsSkill, skillFinder } from './skills'
import { numbersIn } from './validate'

const MAX_WORDS = 249
const PARAGRAPHS = 3

const Letter = z.object({ paragraphs: z.array(z.string()) })

const CLICHES = new RegExp([
  'i am writing to', 'excited to apply', 'thrilled', 'passionate', 'perfect fit', 'great fit', 'ideal candidate',
  'dream (?:job|company)', 'hit the ground running', 'team player', 'fast[- ]paced', 'proven track record',
  'esteemed', 'cutting[- ]edge', 'leverage', 'to whom it may concern', 'valuable asset', 'look no further'
].join('|'), 'i')

const YEARS_CLAIM = /\byears?\b[^.!?]*\bexperience\b|\bexperience\b[^.!?]*\byears?\b/i

const SYSTEM = `You write the body of a short cover letter for a new graduate.
${UNTRUSTED_RULE}
- Exactly 3 short paragraphs, under 220 words in total. No greeting, date or sign-off; those are added later.
- Paragraph 1: the role, and the one thing in the candidate's work that fits it best. Paragraph 2: one or two projects with concrete results, tied to what the role needs. Paragraph 3: why this company's work in particular, based only on the posting, and that they would like to talk.
- Use only facts from the profile. Copy numbers exactly. Do not claim years of experience, jobs, results or skills that are not there.
- Plain, specific, first person singular. No cliches such as "I am excited to apply", "passionate" or "perfect fit". No em dashes.`

type Problem = (sentence: string) => string | null

const words = (text: string): number => text.split(/\s+/).filter(Boolean).length
const total = (paragraphs: string[]): number => paragraphs.reduce((n, p) => n + words(p), 0)
const sentences = (p: string): string[] => p.split(/(?<=[.!?])\s+(?=[\p{Lu}"“])/u)

const clean = (paragraphs: string[]): string[] =>
  paragraphs.map((p) => p.replace(/\s*—\s*/g, ', ').replace(/\s+/g, ' ').trim()).filter(Boolean)

/** Everything the candidate can back up, as plain text without ids, links or the phone number. */
function factsOf({ education, experience, projects, certifications, skills }: Profile): string {
  return [
    ...education.flatMap((e) => [e.school, e.credential, e.dates, ...e.coursework]),
    ...experience.flatMap((e) => [e.title, e.company, e.dates, ...e.bullets.map((b) => b.text)]),
    ...projects.flatMap((p) => [p.name, p.date, ...p.tech, ...p.bullets.map((b) => b.text)]),
    ...certifications.flatMap((c) => [c.name, c.issuer, c.date]),
    ...skills.flatMap((g) => g.items)
  ].join('\n')
}

/** Says what is wrong with a sentence, or null when it can be sent. */
function sentenceProblem(profile: Profile, posting: JobPosting): Problem {
  const facts = factsOf(profile)
  const numbers = numbersIn(facts)
  const find = skillFinder(profile)
  const unknown = profile.claimPostingSkills ? [] : posting.requiredSkills.filter(
    (s) => isTechnicalSkill(s) && !find(s) && !mentionsSkill(facts, s))
  const names = [posting.company, posting.title].filter(Boolean)

  return (sentence) => {
    const own = names.reduce((text, name) => text.replaceAll(name, ''), sentence)
    if (YEARS_CLAIM.test(own)) return 'claims years of experience'
    const number = [...numbersIn(own)].find((n) => !numbers.has(n))
    if (number) return `uses the number "${number}", which is not in the profile`
    const skill = unknown.find((s) => mentionsSkill(own, s))
    if (skill) return `mentions ${skill}, which is not in the profile`
    const cliche = CLICHES.exec(own)
    return cliche && `uses the cliche "${cliche[0]}"`
  }
}

/** Last resort: remove what cannot stand, then shorten the longest paragraph to the limit. */
function repair(paragraphs: string[], problem: Problem): string[] {
  const kept = paragraphs.slice(0, PARAGRAPHS).map((p) => sentences(p).filter((s) => !problem(s))).filter((p) => p.length)
  const size = (p: string[]): number => words(p.join(' '))
  while (kept.reduce((n, p) => n + size(p), 0) > MAX_WORDS) {
    const longest = kept.filter((p) => p.length > 1).sort((a, b) => size(b) - size(a))[0]
    if (!longest) break
    longest.pop()
  }
  return kept.map((p) => p.join(' '))
}

export async function writeCoverLetter(claude: Claude, profile: Profile, posting: JobPosting): Promise<CoverLetterContent> {
  const { name, location, education, experience, projects, certifications, skills } = profile
  const prompt = [
    `<profile>\n${JSON.stringify({ name, location, education, experience, projects, certifications, skills }, null, 1)}\n</profile>`,
    postingBlock(JSON.stringify(posting, null, 1)),
    'Write the three paragraphs.'
  ].join('\n\n')
  const draft = async (text: string): Promise<string[]> =>
    clean((await claude.json({ system: SYSTEM, prompt: text, schema: Letter })).paragraphs)

  const problem = sentenceProblem(profile, posting)
  const review = (paragraphs: string[]): string[] => [
    ...(paragraphs.length === PARAGRAPHS ? [] : [`It has ${paragraphs.length} paragraphs instead of 3.`]),
    ...(total(paragraphs) <= MAX_WORDS ? [] : [`It has ${total(paragraphs)} words; stay under 220.`]),
    ...paragraphs.flatMap(sentences).flatMap((s) => (problem(s) ? [`This sentence ${problem(s)}: ${s}`] : []))
  ]

  let paragraphs = await draft(prompt)
  const issues = review(paragraphs)
  if (issues.length) {
    paragraphs = await draft(
      `${prompt}\n\nYour previous draft had these problems:\n- ${issues.join('\n- ')}\n\n` +
      `Previous draft:\n${paragraphs.join('\n\n')}\n\nWrite it again without them.`)
    if (review(paragraphs).length) paragraphs = repair(paragraphs, problem)
  }
  if (!paragraphs.length) throw new Error('Could not write a cover letter using only facts from your profile.')

  return {
    name,
    contact: contactRow(profile),
    date: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
    company: posting.company,
    role: posting.title,
    paragraphs
  }
}
