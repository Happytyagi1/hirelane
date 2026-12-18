import type { Profile } from '@shared/types'
import { TextField } from '../../components/Controls'
import { newId } from '../../lib/format'
import { BulletEditor, FormSection, LinksEditor, ListEditor, TagInput } from './Editors'
import type { Patch } from './ProfileScreen'

interface Props {
  profile: Profile
  patch: Patch
}

export function EducationSection({ profile, patch }: Props) {
  return (
    <FormSection id="education" title="Education">
      <ListEditor
        items={profile.education}
        onChange={(education) => patch({ education })}
        create={() => ({ school: '', location: '', credential: '', dates: '', coursework: [] })}
        addLabel="Add education"
        name={(item) => item.school}
      >
        {(item, set) => (
          <>
            <div className="grid-2">
              <TextField label="School" value={item.school} onChange={(e) => set({ school: e.target.value })} />
              <TextField label="Location" value={item.location} onChange={(e) => set({ location: e.target.value })} />
              <TextField label="Degree or diploma" value={item.credential} onChange={(e) => set({ credential: e.target.value })} />
              <TextField label="Dates" placeholder="Sep 2024 to Apr 2026" value={item.dates} onChange={(e) => set({ dates: e.target.value })} />
            </div>
            <TagInput label="Coursework" values={item.coursework} onChange={(coursework) => set({ coursework })} />
          </>
        )}
      </ListEditor>
    </FormSection>
  )
}

export function ExperienceSection({ profile, patch }: Props) {
  return (
    <FormSection id="experience" title="Experience" hint="Leave empty if you have none. Claude never invents any.">
      <ListEditor
        items={profile.experience}
        onChange={(experience) => patch({ experience })}
        create={() => ({ id: newId(), title: '', company: '', location: '', dates: '', bullets: [] })}
        addLabel="Add experience"
        name={(item) => item.company}
      >
        {(item, set) => (
          <>
            <div className="grid-2">
              <TextField label="Job title" value={item.title} onChange={(e) => set({ title: e.target.value })} />
              <TextField label="Company" value={item.company} onChange={(e) => set({ company: e.target.value })} />
              <TextField label="Location" value={item.location} onChange={(e) => set({ location: e.target.value })} />
              <TextField label="Dates" value={item.dates} onChange={(e) => set({ dates: e.target.value })} />
            </div>
            <BulletEditor bullets={item.bullets} onChange={(bullets) => set({ bullets })} />
          </>
        )}
      </ListEditor>
    </FormSection>
  )
}

export function ProjectsSection({ profile, patch }: Props) {
  return (
    <FormSection id="projects" title="Projects" hint="Claude chooses the most relevant ones for each job.">
      <ListEditor
        items={profile.projects}
        onChange={(projects) => patch({ projects })}
        create={() => ({ id: newId(), name: '', tech: [], date: '', links: [], bullets: [] })}
        addLabel="Add project"
        name={(item) => item.name}
      >
        {(item, set) => (
          <>
            <div className="grid-2">
              <TextField label="Name" value={item.name} onChange={(e) => set({ name: e.target.value })} />
              <TextField label="Date" placeholder="December 2026" value={item.date} onChange={(e) => set({ date: e.target.value })} />
            </div>
            <TagInput label="Built with" values={item.tech} onChange={(tech) => set({ tech })} />
            <BulletEditor bullets={item.bullets} onChange={(bullets) => set({ bullets })} />
            <LinksEditor links={item.links} onChange={(links) => set({ links })} />
          </>
        )}
      </ListEditor>
    </FormSection>
  )
}

export function CertificationsSection({ profile, patch }: Props) {
  return (
    <FormSection id="certifications" title="Certifications">
      <ListEditor
        items={profile.certifications}
        onChange={(certifications) => patch({ certifications })}
        create={() => ({ name: '', issuer: '', date: '' })}
        addLabel="Add certification"
        name={(item) => item.name}
      >
        {(item, set) => (
          <div className="grid-3">
            <TextField label="Name" value={item.name} onChange={(e) => set({ name: e.target.value })} />
            <TextField label="Issuer" value={item.issuer} onChange={(e) => set({ issuer: e.target.value })} />
            <TextField label="Date" value={item.date} onChange={(e) => set({ date: e.target.value })} />
          </div>
        )}
      </ListEditor>
    </FormSection>
  )
}

export function LanguagesSection({ profile, patch }: Props) {
  return (
    <FormSection id="languages" title="Languages" hint="Languages you speak, for forms that ask. They are not printed on your resume.">
      <ListEditor
        items={profile.languages}
        onChange={(languages) => patch({ languages })}
        create={() => ({ name: '', level: '' })}
        addLabel="Add language"
        name={(item) => item.name}
      >
        {(item, set) => (
          <div className="grid-2">
            <TextField label="Language" placeholder="English" value={item.name} onChange={(e) => set({ name: e.target.value })} />
            <TextField label="Level" placeholder="Native, Fluent, Intermediate or Beginner" value={item.level} onChange={(e) => set({ level: e.target.value })} />
          </div>
        )}
      </ListEditor>
    </FormSection>
  )
}
