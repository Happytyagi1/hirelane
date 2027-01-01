import type { Profile, ProfileBullet, ProfileExperience, ProfileProject, ResumeContent } from '@shared/types'
import { compactSkills, mentionsSkill } from './skills'

export const MAX_PROJECTS = 5
export const MAX_BULLETS = 3
const MAX_CERTIFICATIONS = 4
const MAX_COURSEWORK = 8

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
]

/**
 * One date style everywhere: "January 2025 - April 2027". A plain hyphen, because many
 * applicant tracking systems split date ranges on it and drop dates written with a dash.
 */
export function formatDates(dates: string): string {
  return dates
    .trim()
    .replace(/\b(jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b\.?/gi, (m) =>
      MONTHS.find((full) => full.slice(0, 3).toLowerCase() === m.slice(0, 3).toLowerCase())!)
    .replace(/\s*(?:[-–—]|\bto\b)\s*(?=\p{L}|\d{4})/giu, ' - ')
}

/** Months since year 0 of the last date mentioned; "Present" sorts first, unknown last. */
export function endOf(dates: string): number {
  const end = formatDates(dates).split(' - ').pop() ?? ''
  if (/present|current|now|ongoing|progress/i.test(end)) return Infinity
  const year = /\d{4}/.exec(end)
  return year ? Number(year[0]) * 12 + Math.max(0, MONTHS.findIndex((m) => end.includes(m))) : -1
}

function newestFirst<T>(items: T[], datesOf: (item: T) => string): T[] {
  return [...items].sort((a, b) => {
    const [x, y] = [endOf(datesOf(a)), endOf(datesOf(b))]
    return x === y ? 0 : y > x ? 1 : -1
  })
}

/** Project links read as words; the resume header shows the addresses themselves. */
function linkLabel(label: string, url: string): string {
  if (label && !/[/:]|\.[a-z]{2,}$/i.test(label)) return label
  if (/linkedin\.com/i.test(url)) return 'LinkedIn'
  if (/github\.com/i.test(url)) return 'GitHub'
  return 'Website'
}

const cleanLinks = (links: { label: string; url: string }[]): { label: string; url: string }[] =>
  links.map((l) => ({ label: linkLabel(l.label.trim(), l.url), url: l.url }))

/** "https://www.linkedin.com/in/me/" as "linkedin.com/in/me". */
export const shortUrl = (url: string): string => url.trim().replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '')

/**
 * Applicant tracking systems read the words on the page, not where a link points,
 * so profile links are written out rather than shown as "LinkedIn".
 */
export function contactRow(profile: Profile): ResumeContent['contact'] {
  return [
    { text: profile.location },
    { text: profile.phone, url: `tel:${profile.phone.replace(/[^\d+]/g, '')}` },
    { text: profile.email, url: `mailto:${profile.email}` },
    ...profile.links.filter((l) => l.url.trim()).map((l) => ({ text: shortUrl(l.url), url: l.url }))
  ].filter((c) => c.text.trim())
}

/** A program that ends in the future says so, or it reads as a finished degree. */
export function markExpected(dates: string, now = new Date()): string {
  if (/expected|present|current|ongoing|progress/i.test(dates)) return dates.replace(/\(?expected\)?/i, '(Expected)')
  const end = endOf(dates)
  const month = now.getFullYear() * 12 + now.getMonth()
  return end !== -1 && end > month ? `${dates} (Expected)` : dates
}

/** The parts of a resume that are always copied from the profile, never chosen by a model. */
export function fixedParts(profile: Profile): Pick<ResumeContent, 'name' | 'contact' | 'education' | 'certifications'> {
  return {
    name: profile.name,
    contact: contactRow(profile),
    education: newestFirst(profile.education, (e) => e.dates)
      .map((e) => ({ ...e, dates: markExpected(formatDates(e.dates)), coursework: e.coursework.slice(0, MAX_COURSEWORK) })),
    certifications: newestFirst(profile.certifications, (c) => c.date)
      .slice(0, MAX_CERTIFICATIONS)
      .map((c) => ({ ...c, date: formatDates(c.date) }))
  }
}

export const projectFacts = (p: ProfileProject): ProfileProject => ({
  ...p, tech: [...p.tech], date: formatDates(p.date), links: cleanLinks(p.links), bullets: [...p.bullets]
})

export const sortedExperience = (profile: Profile): ProfileExperience[] =>
  newestFirst(profile.experience, (e) => e.dates).map((e) => ({ ...e, dates: formatDates(e.dates) }))

const hasNumber = (b: ProfileBullet): boolean => /\d/.test(b.text)

/** Bullets with a number first, otherwise in the profile's order. */
export function bestBullets(bullets: ProfileBullet[]): ProfileBullet[] {
  return [...bullets].sort((a, b) => Number(hasNumber(b)) - Number(hasNumber(a))).slice(0, MAX_BULLETS)
}

/** Measured results and a link to look at make a project strong; ties keep the profile's order. */
export function strongestProjects(profile: Profile): ProfileProject[] {
  const score = (p: ProfileProject): number =>
    Math.min(MAX_BULLETS, p.bullets.filter(hasNumber).length) + (p.links.length ? 1 : 0)
  return profile.projects.filter((p) => p.bullets.length).sort((a, b) => score(b) - score(a)).map(projectFacts)
}

export function baseResume(profile: Profile): ResumeContent {
  const experience = sortedExperience(profile).map((e) => ({ ...e, bullets: bestBullets(e.bullets) }))
  const projects = strongestProjects(profile)
    .slice(0, experience.length ? MAX_PROJECTS - 1 : MAX_PROJECTS)
    .map((p) => ({ ...p, bullets: bestBullets(p.bullets) }))
  // Skills that the work on the page demonstrates matter most.
  const shown = [...projects.flatMap((p) => p.tech), ...[...projects, ...experience].flatMap((x) => x.bullets.map((b) => b.text))].join('\n')
  return {
    ...fixedParts(profile),
    skills: compactSkills(profile.skills, (skill) => mentionsSkill(shown, skill.replace(/\s*\(.*\)/, ''))),
    experience,
    projects
  }
}
