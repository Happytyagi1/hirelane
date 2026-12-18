import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import { z } from 'zod'
import type { Profile } from '@shared/types'
import type { Store } from './store'

const text = z.string().max(4000)
const links = z.array(z.object({ label: text, url: z.string().regex(/^(https?:\/\/|mailto:|$)/i, 'Links must start with https://') }))
const bullets = z.array(z.object({ id: text, text }))

export const ProfileSchema: z.ZodType<Profile> = z.object({
  name: text, email: text, phone: text, location: text, links,
  education: z.array(z.object({ school: text, location: text, credential: text, dates: text, coursework: z.array(text) })),
  experience: z.array(z.object({ id: text, title: text, company: text, location: text, dates: text, bullets })),
  projects: z.array(z.object({ id: text, name: text, tech: z.array(text), date: text, links, bullets })),
  certifications: z.array(z.object({ name: text, issuer: text, date: text })),
  skills: z.array(z.object({ group: text, items: z.array(text) })),
  // Profiles saved before languages existed have none.
  languages: z.array(z.object({ name: text, level: text })).default([]),
  claimPostingSkills: z.boolean()
})

const EMPTY: Profile = {
  name: '', email: '', phone: '', location: '', links: [], education: [], experience: [],
  projects: [], certifications: [], skills: [], languages: [], claimPostingSkills: true
}

/** Kept in the local database. The first start imports profile.json from the data folder or profile/. */
export class ProfileStore {
  private value: Profile

  constructor(private store: Store) {
    const saved = store.get('profile')
    this.value = saved ? ProfileSchema.parse(JSON.parse(saved)) : this.importFile()
  }

  get(): Profile { return this.value }

  save(profile: Profile): void {
    this.value = ProfileSchema.parse(profile)
    this.store.set('profile', JSON.stringify(this.value))
  }

  private importFile(): Profile {
    const places = [join(app.getPath('userData'), 'profile.json'), join(app.getAppPath(), 'profile', 'profile.json')]
    const file = places.find((path) => existsSync(path))
    if (!file) return EMPTY
    const profile = ProfileSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
    this.store.set('profile', JSON.stringify(profile))
    return profile
  }
}
