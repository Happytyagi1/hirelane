import { z } from 'zod'
import type { JobPosting, Profile, ProfileProject, ResumeContent, TailorResult } from '@shared/types'
import type { Claude } from '../claude'
import { bestBullets, fixedParts, MAX_PROJECTS, projectFacts, sortedExperience, strongestProjects } from './base'
import { postingBlock, UNTRUSTED_RULE } from './prompt'
import { isTechnicalSkill, mentionsSkill, profileSkills, skillFinder } from './skills'
import { chooseBullets, chooseSkills, groupNames } from './validate'

const MIN_PROJECTS = 3

const Item = z.object({
  id: z.string(),
  bullets: z.array(z.object({ id: z.string(), text: z.string() }))
})
const Plan = z.object({
  projects: z.array(Item),
  experience: z.array(Item),
  skills: z.array(z.object({ group: z.string(), items: z.array(z.string()) }))
})
type Choice = z.infer<typeof Item>

const SYSTEM = `You tailor a new graduate's one-page resume to one job by selecting from their real profile.
${UNTRUSTED_RULE}
Projects and experience:
- Refer to everything by its id. Pick the 4 or 5 projects most relevant to the role, most relevant first, with 2 or 3 bullets each, strongest first. Include every experience entry.
- For each bullet, text is your rewording: lightly change it so it uses the posting's own terms where they are true. To keep a bullet as it is, return an empty text and do not copy it.
- A reworded bullet states only what the original states: same facts, same numbers with their units, no new technology, tool, scale or result. If in doubt, keep the original.
- Start each bullet with an active verb in the same tense as the original: "Built" stays "Built", never "Build". Keep its number. Never write "we" or "our". No em dashes. No longer than the original.
- Prefer bullets that contain a number.
Skills:
- 4 to 6 groups, most relevant to the role first, at most 10 items each, most relevant first.
- Use only names from the profile and from the "may add" list, spelled as given there, and only group names from the list given.
- Never state years of experience or a skill level.`

function buildPrompt(profile: Profile, posting: JobPosting): string {
  const find = skillFinder(profile)
  const mayAdd = profile.claimPostingSkills
    ? posting.requiredSkills.filter((s) => isTechnicalSkill(s) && !find(s))
    : []
  const { projects, experience, skills } = profile
  return [
    `<profile>\n${JSON.stringify({ projects, experience, skills })}\n</profile>`,
    `Group names: ${groupNames(profile).join('; ')}`,
    'May add (the candidate confirms they also know these; add the technical ones to the skills section and nowhere else): ' +
      JSON.stringify(mayAdd),
    postingBlock(JSON.stringify(posting))
  ].join('\n\n')
}

function pickProjects(profile: Profile, posting: JobPosting, choices: Choice[], vocabulary: string[]): ProfileProject[] {
  const left = new Map(profile.projects.map((p) => [p.id, p]))
  const picked: ProfileProject[] = []
  for (const choice of choices) {
    const project = left.get(choice.id)
    if (!project?.bullets.length || picked.length >= MAX_PROJECTS) continue
    left.delete(choice.id)
    const bullets = chooseBullets(project.bullets, choice.bullets, project.tech, vocabulary)
    picked.push({ ...projectFacts(project), bullets: bullets.length ? bullets : bestBullets(project.bullets) })
  }
  for (const project of strongestProjects(profile)) {
    if (picked.length >= MIN_PROJECTS) break
    if (left.has(project.id)) picked.push({ ...project, bullets: bestBullets(project.bullets) })
  }
  const asked = (tech: string): number => Number(posting.requiredSkills.some((s) => mentionsSkill(tech, s)))
  return picked.map((p) => ({ ...p, tech: p.tech.sort((a, b) => asked(b) - asked(a)) }))
}

const list = (items: string[]): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`

/** Written from what was actually done, after validation, so the notes cannot overstate it. */
function describeChanges(profile: Profile, posting: JobPosting, resume: ResumeContent, addedSkills: string[]): string[] {
  const find = skillFinder(profile)
  const originals = new Map(
    [...profile.projects, ...profile.experience].flatMap((x) => x.bullets.map((b) => [`${x.id}/${b.id}`, b.text])))
  const reworded = [...resume.projects, ...resume.experience]
    .flatMap((x) => x.bullets.filter((b) => originals.get(`${x.id}/${b.id}`) !== b.text)).length
  const unclaimed = posting.requiredSkills
    .filter((s) => isTechnicalSkill(s) && !find(s) && !addedSkills.includes(s.trim()))
  const matched = posting.requiredSkills.filter((s) => find(s))

  return [
    resume.projects.length && `Put ${list(resume.projects.slice(0, 2).map((p) => p.name))} first among your projects for this role.`,
    reworded
      ? `Reworded ${reworded} ${reworded === 1 ? 'bullet' : 'bullets'} to use the posting's terms. The facts and numbers are unchanged.`
      : 'Kept your bullets word for word.',
    addedSkills.length && `Added ${list(addedSkills)} from the posting to your skills. Be ready to talk about them.`,
    unclaimed.length && `The posting also asks for ${list(unclaimed.slice(0, 5))}, which is not on your resume.`,
    matched.length && `Moved skills you already have and the posting asks for to the front: ${list(matched.slice(0, 5))}.`,
    resume.skills.length && `Ordered your skills to start with ${resume.skills[0]!.group}.`
  ].filter((note): note is string => Boolean(note))
}

export async function tailorResume(claude: Claude, profile: Profile, posting: JobPosting): Promise<TailorResult> {
  const plan = await claude.json({ system: SYSTEM, prompt: buildPrompt(profile, posting), schema: Plan })
  const vocabulary = [...posting.requiredSkills, ...profileSkills(profile)]
  const { skills, addedSkills } = chooseSkills(profile, posting, plan.skills)

  const resume: ResumeContent = {
    ...fixedParts(profile),
    skills,
    experience: sortedExperience(profile).map((job) => {
      const choice = plan.experience.find((e) => e.id === job.id)
      const bullets = chooseBullets(job.bullets, choice?.bullets ?? [], [], vocabulary)
      return { ...job, bullets: bullets.length ? bullets : bestBullets(job.bullets) }
    }),
    projects: pickProjects(profile, posting, plan.projects, vocabulary)
  }
  return { resume, addedSkills, changes: describeChanges(profile, posting, resume, addedSkills) }
}
