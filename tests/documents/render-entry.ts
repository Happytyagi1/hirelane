import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import type { Profile } from '@shared/types'
import { baseResume, coverLetterToPdf, resumeToPdf } from '../../src/main/documents'
import { contactRow } from '../../src/main/documents/base'
import { posting, profile } from './fixture'

const [outDir, profilePath, resumePath] = process.argv.slice(-3) as [string, string, string]

async function main(): Promise<void> {
  if (profilePath !== '-') {
    const real = JSON.parse(await readFile(profilePath, 'utf8')) as Profile
    const printed = await resumeToPdf(baseResume(real), resumePath)
    console.log('projects printed:', printed.projects.map((p) => `${p.name} (${p.bullets.length})`).join(', '))
    return
  }
  const job = {
    id: 'job', title: 'Software Developer Intern', company: 'Harbour Systems', location: 'Toronto, ON, Canada', dates: 'May 2023 - Aug 2023',
    bullets: [
      { id: 'a', text: 'Moved 14 nightly reports from spreadsheets to a scheduled Python job, which saved 6 hours of work a week.' },
      { id: 'b', text: 'Fixed 23 reported bugs in the customer portal and added a regression test for each one.' }
    ]
  }
  const long = profile.projects.map((p) => ({ ...p, bullets: p.bullets.map((b) => ({ ...b, text: `${b.text} ${b.text}` })) }))
  await resumeToPdf(baseResume(profile), join(outDir, 'resume.pdf'))
  await resumeToPdf(baseResume({ ...profile, experience: [job, { ...job, id: 'job2', dates: 'May 2022 - Aug 2022' }], projects: long }), join(outDir, 'full.pdf'))
  await coverLetterToPdf({
    name: profile.name, contact: contactRow(profile), date: 'December 18, 2026', company: posting.company, role: posting.title,
    paragraphs: [
      'The Junior Software Developer role asks for someone who can build web services in TypeScript and keep them fast. That is what I did in Route Tracker, a delivery dashboard that shows 250 live routes on one map.',
      'The hardest part was speed. I cut the slowest query from 1,800 ms to 90 ms by adding 3 indexes and batching reads, then wrote 120 tests that run on every commit. In Lecture Notes Search I designed 8 REST endpoints in Python and reduced answer cost by 60%.',
      'Northwind Labs builds services that other teams depend on, and I would like to work on software with that kind of responsibility. I would welcome a conversation about the role.'
    ]
  }, join(outDir, 'cover.pdf'))
}

// Keep the app alive between the hidden windows that each PDF uses.
app.on('window-all-closed', () => {})
app.whenReady().then(main).then(() => app.exit(0), (err) => { console.error(err); app.exit(1) })
