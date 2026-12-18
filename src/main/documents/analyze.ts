import { z } from 'zod'
import type { JobPosting } from '@shared/types'
import type { Claude } from '../claude'
import { postingBlock, UNTRUSTED_RULE } from './prompt'
import { skillKey } from './skills'

const MAX_PAGE_CHARS = 60_000
const COVER_LETTER =
  /cover(ing)?[\s-]?letter|letter of (interest|motivation|intent)|motivation(al)? letter|lettre de (motivation|pr[ée]sentation)/i

const Posting = z.object({
  title: z.string(),
  company: z.string(),
  location: z.string(),
  description: z.string(),
  requiredSkills: z.array(z.string()),
  coverLetterRequired: z.boolean()
})

const SYSTEM = `You read job postings and return the facts as structured data.
${UNTRUSTED_RULE}
- title, company, location: as the posting states them; an empty string when absent. Never guess.
- description: the responsibilities and requirements in plain text, close to the posting's own wording, under 400 words. Leave out benefits, legal text and page navigation.
- requiredSkills: the concrete skills, tools and technologies the role asks for, required ones first, then preferred. One per entry, spelled exactly as in the posting ("HTML/CSS" becomes "HTML" and "CSS"). No sentences, no degrees, no years.
- coverLetterRequired: true only when the posting clearly says a cover letter must be submitted. "Optional", "welcome" or no mention means false.`

const flat = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}+#]/gu, '')

export async function analyzePosting(claude: Claude, pageText: string, url: string): Promise<JobPosting> {
  const text = pageText.slice(0, MAX_PAGE_CHARS)
  const found = await claude.json({
    system: SYSTEM,
    prompt: `Extract this job posting.\n\n${postingBlock(`Page address: ${url}\n\n${text}`)}`,
    schema: Posting,
    effort: 'low'
  })
  const page = flat(text)
  const skills = new Map<string, string>()
  for (const raw of found.requiredSkills) {
    const skill = raw.trim()
    // A skill the page never names must not reach the resume.
    if (flat(skill) && page.includes(flat(skill)) && !skills.has(skillKey(skill))) skills.set(skillKey(skill), skill)
  }
  return {
    title: found.title.trim(),
    company: found.company.trim(),
    location: found.location.trim(),
    description: found.description.trim(),
    requiredSkills: [...skills.values()],
    coverLetterRequired: found.coverLetterRequired && COVER_LETTER.test(text)
  }
}
