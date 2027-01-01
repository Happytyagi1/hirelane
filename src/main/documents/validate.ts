import type { JobPosting, Profile, ProfileBullet, ResumeContent } from '@shared/types'
import { MAX_BULLETS } from './base'
import { compactSkills, isTechnicalSkill, mentionsSkill, skillFinder, skillKey } from './skills'

const NUMBER_WORDS = new RegExp(
  '\\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|' +
  'eighty|ninety|hundreds?|thousands?|millions?|billions?|dozens?|half|halved|halving|doubl(?:e|ed|ing)|' +
  'tripl(?:e|ed|ing)|twice)\\b', 'g')

/** Numbers with their unit, so "40" does not justify "40%". Spelled-out numbers count too. */
export function numbersIn(text: string): Set<string> {
  const digits = [...text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s?(%|\+|(?:x|k|m|b|ms|s|gb|mb|tb)\b)?/gi)]
    .map((m) => m[1]!.replace(/,/g, '') + (m[2] ?? '').toLowerCase())
  return new Set([...digits, ...(text.toLowerCase().match(NUMBER_WORDS) ?? [])])
}

/** Capitalised names after the first word of a sentence: products, companies, acronyms. */
function properNames(text: string): string[] {
  return [...text.matchAll(/(?<!^|[.!?]\s|[\p{L}\p{N}])[\p{L}\p{N}.+#]*\p{Lu}[\p{L}\p{N}.+#]*/gu)]
    .map((m) => m[0].replace(/\.+$/, ''))
}

/**
 * A reworded bullet is accepted only when it claims nothing its source does not.
 * `vocabulary` is every technology name that could be smuggled in.
 */
const IRREGULAR_PAST = new Set([
  'built', 'taught', 'led', 'wrote', 'set', 'held', 'made', 'ran', 'won', 'drove', 'grew', 'took', 'began', 'brought',
  'kept', 'found', 'gave', 'cut', 'put', 'sent', 'spent', 'met', 'read', 'rebuilt', 'rewrote', 'overcame', 'understood',
  'undertook', 'oversaw', 'sold', 'told', 'thought', 'caught', 'fought', 'chose', 'did', 'got', 'saw', 'became', 'shut',
  'split', 'spun', 'struck', 'won', 'hit', 'let', 'laid', 'paid', 'dealt'
])

/** "Built", "Shipped" and "Taught" are past; "Build", "Ship" and "Teach" are not. */
export const startsInPast = (text: string): boolean => {
  const first = (/^[\s•*-]*([a-z]+)/i.exec(text)?.[1] ?? '').toLowerCase()
  return /ed$/.test(first) || IRREGULAR_PAST.has(first)
}

export function acceptReword(source: string, reworded: string, tech: string[], vocabulary: string[]): boolean {
  const text = reworded.trim()
  if (!text || text.length > source.length * 1.4 + 20) return false
  // The tense is the candidate's: finished work stays in the past tense.
  if (startsInPast(source) !== startsInPast(text)) return false
  if (/—|[\r\n]|\b(we|our|ours)\b/i.test(text)) return false

  const before = numbersIn(source)
  const after = numbersIn(text)
  if ([...after].some((n) => !before.has(n)) || (before.size > 0 && after.size === 0)) return false

  const evidence = `${source}\n${tech.join('\n')}`
  if (vocabulary.some((skill) => mentionsSkill(text, skill) && !mentionsSkill(evidence, skill))) return false
  return properNames(text).every((n) => mentionsSkill(evidence, n) || mentionsSkill(evidence, n.replace(/s$/, '')))
}

/** Bullets in the model's order: ids must exist, and text falls back to the original when not provable. */
export function chooseBullets(
  source: ProfileBullet[], choices: ProfileBullet[], tech: string[], vocabulary: string[]
): ProfileBullet[] {
  const byId = new Map(source.map((b) => [b.id, b]))
  const chosen: ProfileBullet[] = []
  for (const choice of choices) {
    const original = byId.get(choice.id)
    if (!original || chosen.length >= MAX_BULLETS) continue
    byId.delete(choice.id)
    const ok = acceptReword(original.text, choice.text, tech, vocabulary)
    chosen.push({ id: original.id, text: ok ? choice.text.trim() : original.text })
  }
  return chosen
}

const COMMON_GROUPS = [
  'Languages', 'Frontend', 'Backend', 'Frameworks & Libraries', 'Databases', 'Cloud & DevOps',
  'AI & Machine Learning', 'Data & Analytics', 'Testing', 'Tools', 'Concepts'
]

export const groupNames = (profile: Profile): string[] =>
  [...new Set([...profile.skills.map((g) => g.group), ...COMMON_GROUPS])]

/** Keeps skills the profile has, plus the posting's technical ones when the candidate allows it. */
export function chooseSkills(
  profile: Profile, posting: JobPosting, proposed: ResumeContent['skills']
): { skills: ResumeContent['skills']; addedSkills: string[] } {
  const find = skillFinder(profile)
  const claimable = new Map(
    profile.claimPostingSkills ? posting.requiredSkills.filter(isTechnicalSkill).map((s) => [skillKey(s), s.trim()]) : []
  )
  const wanted = new Set(posting.requiredSkills.map((s) => skillKey(find(s) ?? s)))
  const names = groupNames(profile)
  const groups = new Map<string, string[]>()
  const used = new Set<string>()

  const add = (group: string, skill: string): void => {
    const spelling = find(skill) ?? claimable.get(skillKey(skill))
    if (!spelling || used.has(skillKey(spelling))) return
    used.add(skillKey(spelling))
    const name = names.find((n) => n.toLowerCase() === group.trim().toLowerCase()) ?? 'Tools'
    groups.set(name, [...(groups.get(name) ?? []), spelling])
  }

  for (const g of proposed) for (const item of g.items) add(g.group, item)
  // Skills the candidate has and the posting asks for are shown even if the model forgot them.
  for (const g of profile.skills) for (const item of g.items) if (wanted.has(skillKey(item))) add(g.group, item)
  // Then every other skill in the profile, so none is left out when there is room.
  for (const g of profile.skills) for (const item of g.items) add(g.group, item)

  const skills = compactSkills([...groups].map(([group, items]) => ({ group, items })), (s) => wanted.has(skillKey(s)))
  return { skills, addedSkills: skills.flatMap((g) => g.items).filter((s) => !find(s)) }
}
