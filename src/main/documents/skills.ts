import type { Profile, ResumeContent } from '@shared/types'

export type SkillGroup = ResumeContent['skills'][number]

const ALIASES: Record<string, string> = {
  js: 'javascript', ts: 'typescript', postgres: 'postgresql', golang: 'go', k8s: 'kubernetes',
  amazonwebservices: 'aws', googlecloudplatform: 'gcp', googlecloud: 'gcp', restapis: 'restapi',
  html5: 'html', css3: 'css'
}

/** One key per technology, so "React.js", "React 19" and "react" compare equal. */
export function skillKey(skill: string): string {
  const key = skill.toLowerCase().replace(/\s+v?\d+(\.\d+)*$/, '').replace(/[^\p{L}\p{N}+#]/gu, '')
  const base = key.length > 3 && key.endsWith('js') ? key.slice(0, -2) : key
  return ALIASES[base] ?? base
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const patterns = new Map<string, RegExp[]>()

/** Every common spelling of a technology. */
function patternsOf(skill: string): RegExp[] {
  const key = skillKey(skill)
  const aliases = Object.keys(ALIASES).filter((a) => ALIASES[a] === key)
  // "Go", "C" and "R" are also ordinary words or letters, so their case matters.
  const short = skill.trim().length <= 2
  const spellings = short
    ? [skill, ...(ALIASES[skill.toLowerCase()] ? [key] : []), ...aliases.filter((a) => a.length > 2)]
    : [skill, skill.replace(/[\s.]?js$/i, ''), key, ...aliases]
  return spellings.flatMap((spelling) => {
    const parts = spelling.split(/[\s.\-/]+/).filter(Boolean).map(escapeRegExp)
    if (!parts.length) return []
    const flags = spelling.length <= 2 && short ? 'u' : 'iu'
    return [new RegExp(`(?<![\\p{L}\\p{N}+#])${parts.join('[\\s.\\-/]*')}(?:s|\\.?js)?(?![\\p{L}\\p{N}+#])`, flags)]
  })
}

/** Does the text name this technology, in any common spelling? */
export function mentionsSkill(text: string, skill: string): boolean {
  let known = patterns.get(skill)
  if (!known) {
    // Postings bring new names all the time, so the memory is limited.
    if (patterns.size > 2000) patterns.clear()
    patterns.set(skill, known = patternsOf(skill))
  }
  return known.some((pattern) => pattern.test(text))
}

const NOT_TECHNICAL = [
  // soft skills
  /communicat|interpersonal|team\s?work|team[- ]player|collaborat|leadership|problem[- ]solv|critical thinking|time management/i,
  /attention to detail|detail[- ]oriented|self[- ](starter|motivated|directed)|motivat|passion|adaptab|flexib|creativ|curios|initiative/i,
  /organi[sz]ation(al)? skills|analytical|work ethic|ownership|stakeholder|customer service|mentor|presentation skills|multi-?task|fast[- ]paced/i,
  /\b(written|verbal|soft skills?|reliable|punctual\w*|independen\w+|fast learner|quick learner)\b/i,
  // degrees
  /bachelor|master['’]?s\b|\bdegree|diploma|\b(ph\.?d|mba|bsc|msc|basc|b\.s|m\.s|b\.a|gpa)\b|\bgraduat/i,
  // experience
  /\byears?\b|\byrs?\b|experience (with|in|of)|(work|professional|prior|proven|industry) experience|^experience/i,
  // licences, certificates, clearances, right to work
  /licen[cs]e|certifi|clearance|\bsecret\b|citizen|work (permit|authori)|\bvisa\b|eligib|background check|security check/i,
  // spoken languages
  /\b(english|french|spanish|german|mandarin|cantonese|chinese|hindi|punjabi|arabic|portuguese|italian|japanese|korean|russian|dutch|urdu|tamil|bengali|tagalog|vietnamese|polish|turkish|ukrainian)\b/i,
  /bilingual|multilingual|fluen(t|cy)|spoken/i,
  // not a skill name at all
  /https?:|www\.|@|[<>{}]/i
]

export function isTechnicalSkill(skill: string): boolean {
  const s = skill.trim()
  return s.length > 0 && s.length <= 40 && s.split(/\s+/).length <= 4 && !NOT_TECHNICAL.some((r) => r.test(s))
}

/** Every technology the profile itself lists, one entry each, in the profile's spelling. */
export function profileSkills(profile: Profile): string[] {
  const all = [...profile.skills.flatMap((g) => g.items), ...profile.projects.flatMap((p) => p.tech)]
  return [...new Map(all.toReversed().map((s) => [skillKey(s), s])).values()].toReversed()
}

/** Finds the profile's own entry for a skill: "SQL" is covered by "SQL (T-SQL, MySQL)". */
export function skillFinder(profile: Profile): (skill: string) => string | undefined {
  const own = profileSkills(profile)
  return (skill) => own.find((s) => skillKey(s) === skillKey(skill)) ?? own.find((s) => mentionsSkill(s, skill))
}

const MAX_GROUPS = 8
/** About one printed line of the skills section. */
export const LINE_CHARS = 92
const LINES_PER_GROUP = 2

/**
 * Shows as many of the candidate's skills as fit: up to 8 groups in their given order,
 * two lines each. `isKey` items come first and are never cut for length.
 */
export function compactSkills(groups: SkillGroup[], isKey: (skill: string) => boolean): SkillGroup[] {
  const kept = groups.filter((g) => g.items.length)
  const score = (g: SkillGroup): number => g.items.filter(isKey).length
  while (kept.length > MAX_GROUPS) {
    const lowest = Math.min(...kept.map(score))
    kept.splice(kept.findLastIndex((g) => score(g) === lowest), 1)
  }
  return kept.map(({ group, items }) => {
    const sorted = [...items].sort((a, b) => Number(isKey(b)) - Number(isKey(a)))
    let length = group.length
    return { group, items: sorted.filter((s) => (length += s.length + 2) <= LINE_CHARS * LINES_PER_GROUP || isKey(s)) }
  })
}
