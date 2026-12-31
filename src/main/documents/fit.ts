import type { ResumeContent } from '@shared/types'
import { ROOMY, type Density } from './html'
import { LINE_CHARS } from './skills'

/** Roomiest first. Body text never goes below 9.5pt. */
export const DENSITIES: Density[] = [
  ROOMY,
  { font: 10.5, line: 1.22, section: 9, entry: 5, marginY: 0.5, marginX: 0.6 },
  { font: 10.5, line: 1.17, section: 7, entry: 4, marginY: 0.45, marginX: 0.55 },
  { font: 10, line: 1.18, section: 7, entry: 4, marginY: 0.45, marginX: 0.55 },
  { font: 10, line: 1.14, section: 6, entry: 3, marginY: 0.4, marginX: 0.5 },
  { font: 9.5, line: 1.14, section: 5, entry: 3, marginY: 0.4, marginX: 0.5 }
]

/** Removes the last bullet of the last item that has more than `keep`. */
function dropBullet<T extends { bullets: unknown[] }>(items: T[], keep: number): T[] | null {
  const i = items.findLastIndex((x) => x.bullets.length > keep)
  return i < 0 ? null : items.map((x, n) => (n === i ? { ...x, bullets: x.bullets.slice(0, -1) } : x))
}

const dropLast = <T>(items: T[], keep: number): T[] | null => (items.length > keep ? items.slice(0, -1) : null)

/** The last skill of the last group that takes more than one line. */
function dropWrappedSkill(skills: ResumeContent['skills']): ResumeContent['skills'] | null {
  const width = (g: ResumeContent['skills'][number]) => g.group.length + g.items.join(', ').length + 2
  const i = skills.findLastIndex((g) => width(g) > LINE_CHARS && g.items.length > 1)
  return i < 0 ? null : skills.map((g, n) => (n === i ? { ...g, items: g.items.slice(0, -1) } : g))
}

/** The same resume without its least important piece, or null when only the essentials are left. */
export function dropLeastImportant(c: ResumeContent): ResumeContent | null {
  const set = <K extends keyof ResumeContent>(key: K, value: ResumeContent[K] | null): ResumeContent | null =>
    value && { ...c, [key]: value }
  const noCoursework = c.education.some((e) => e.coursework.length)
    ? c.education.map((e) => ({ ...e, coursework: [] }))
    : null

  return set('projects', dropBullet(c.projects, 2)) ??
    set('skills', dropWrappedSkill(c.skills)) ??
    set('projects', dropLast(c.projects, 3)) ??
    set('experience', dropBullet(c.experience, 2)) ??
    set('education', noCoursework) ??
    set('projects', dropBullet(c.projects, 1)) ??
    set('projects', dropLast(c.projects, 1)) ??
    set('experience', dropBullet(c.experience, 1)) ??
    set('skills', dropLast(c.skills, 3)) ??
    set('certifications', dropLast(c.certifications, 0))
}

/**
 * Tightens spacing and size first; only then removes content, least important first.
 * After a removal the roomiest layout that still fits is used, so the page is not left half empty.
 */
export async function fitOnePage<T>(
  content: ResumeContent,
  render: (content: ResumeContent, density: Density) => Promise<{ pages: number; result: T }>
): Promise<{ content: ResumeContent; density: Density; result: T }> {
  const tightest = DENSITIES.at(-1)!
  for (let c: ResumeContent | null = content; c; c = dropLeastImportant(c)) {
    const smallest = await render(c, tightest)
    if (smallest.pages > 1) continue
    for (const density of DENSITIES.slice(0, -1)) {
      const attempt = await render(c, density)
      if (attempt.pages === 1) return { content: c, density, result: attempt.result }
    }
    return { content: c, density: tightest, result: smallest.result }
  }
  throw new Error('This resume does not fit on one page. Shorten some bullets in your profile.')
}
