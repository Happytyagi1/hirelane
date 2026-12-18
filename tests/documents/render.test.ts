import { describe, expect, it } from 'vitest'
import type { ResumeContent } from '@shared/types'
import { baseResume } from '../../src/main/documents/base'
import { writeCoverLetter } from '../../src/main/documents/cover'
import { DENSITIES, dropLeastImportant, fitOnePage } from '../../src/main/documents/fit'
import { renderCoverLetterHtml, renderResumeHtml, safeUrl } from '../../src/main/documents/html'
import { countPdfPages } from '../../src/main/documents/pages'
import { fakeClaude, posting, profile } from './fixture'

const resume = baseResume(profile)

describe('html', () => {
  it('escapes every value and refuses unsafe links', () => {
    const evil = '<img src=x onerror="a()">\'&'
    const poison = <T>(v: T): T => (typeof v === 'string' ? evil
      : Array.isArray(v) ? v.map(poison)
        : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, poison(x)])) : v) as T
    const job = { id: 'j', title: 'a', company: 'b', location: 'c', dates: 'd', bullets: [{ id: 'b', text: 'e' }] }
    const letter = { name: 'a', contact: resume.contact, date: 'b', company: 'c', role: 'd', paragraphs: ['e'] }
    for (const html of [renderResumeHtml(poison({ ...resume, experience: [job] })), renderCoverLetterHtml(poison(letter))]) {
      expect(html).not.toMatch(/<img|onerror="/)
      expect(html).not.toContain('<a ')
      expect(html).toContain('&#60;img')
    }
  })
  it('allows only web, mail and phone links', () => {
    expect(safeUrl('https://example.com/a"b')).toBe('https://example.com/a%22b')
    expect(safeUrl('mailto:a@b.co')).toBe('mailto:a@b.co')
    for (const url of ['javascript:alert(1)', ' JavaScript:alert(1)', 'file:///c:/x', 'data:text/html,x', 'nope']) expect(safeUrl(url)).toBeNull()
  })
  it('keeps the section order and leaves out empty sections', () => {
    const headings = (c: ResumeContent): string[] => [...renderResumeHtml(c).matchAll(/<h2>(.*?)<\/h2>/g)].map((m) => m[1]!)
    expect(headings(resume)).toEqual(['Education', 'Languages &#38; Technologies', 'Projects', 'Certifications'])
    expect(renderResumeHtml(resume)).not.toMatch(/<table|<img|<script/)
  })
})

describe('fitting one page', () => {
  const size = (c: ResumeContent): number => c.projects.reduce((n, p) => n + 1 + p.bullets.length, 0)

  it('tightens the layout before removing anything', async () => {
    const fitted = await fitOnePage(resume, async (_c, d) => ({ pages: d.font <= 10 ? 1 : 2, result: null }))
    expect(fitted.content).toEqual(resume)
    expect(fitted.density).toBe(DENSITIES[3])
  })
  it('removes the least important content last project first, then loosens again', async () => {
    const fitted = await fitOnePage(resume, async (c, d) => ({ pages: size(c) * d.font > 130 ? 2 : 1, result: null }))
    expect(fitted.content.projects.map((p) => p.id)).toEqual(resume.projects.map((p) => p.id).slice(0, fitted.content.projects.length))
    expect(fitted.content.projects.length).toBeLessThan(resume.projects.length)
    expect(fitted.density.font).toBeGreaterThan(9.5)
  })
  it('never goes below 9.5pt, and keeps the essentials to the end', () => {
    expect(Math.min(...DENSITIES.map((d) => d.font))).toBe(9.5)
    let c = resume
    for (let next = dropLeastImportant(c); next; next = dropLeastImportant(c)) c = next
    expect(c.projects).toHaveLength(1)
    expect(c.projects[0]!.bullets).toHaveLength(1)
    expect(c.education).toHaveLength(2)
  })
  it('reports content that can never fit', async () => {
    await expect(fitOnePage(resume, async () => ({ pages: 2, result: null }))).rejects.toThrow('one page')
  })
  it('counts pages, not the page tree', () => {
    expect(countPdfPages(Buffer.from('<</Type /Pages /Count 2>> <</Type /Page>> <</Type/Page/Parent 1 0 R>>'))).toBe(2)
    expect(() => countPdfPages(Buffer.from('not a pdf'))).toThrow()
  })
})

describe('writeCoverLetter', () => {
  const good = [
    'The Junior Software Developer role at Northwind Labs matches my work on Route Tracker.',
    'I cut its slowest query from 1,800 ms to 90 ms. I also wrote 120 tests.',
    'Your work on web services is what I want to build. I would like to talk.'
  ]
  const strict = { ...profile, claimPostingSkills: false }

  it('accepts a truthful draft and fills the rest in code', async () => {
    const { claude, prompts } = fakeClaude({ paragraphs: [good[0]!, good[1]!.replace('. I also', ' — I also'), good[2]!] })
    const letter = await writeCoverLetter(claude, strict, posting)
    expect(prompts).toHaveLength(1)
    expect(letter).toMatchObject({ name: profile.name, company: posting.company, role: posting.title })
    expect(letter.paragraphs.join()).not.toContain('—')
  })
  it('asks once more, then removes sentences that cannot be backed up', async () => {
    const bad = [
      good[0]!,
      `${good[1]!} I improved sales by 300%. I deployed Kubernetes daily. I have many years of experience. I am passionate about code.`,
      `${good[2]!} ${'I would like to build this with you and learn from it. '.repeat(30)}`
    ]
    const { claude, prompts } = fakeClaude({ paragraphs: bad })
    const letter = await writeCoverLetter(claude, strict, posting)
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('"300%"')
    expect(letter.paragraphs[1]).toBe(good[1])
    expect(letter.paragraphs.join(' ').split(' ').length).toBeLessThan(250)
  })
})
