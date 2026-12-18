import { FileText } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Profile } from '@shared/types'
import { Dialog } from '../../components/Dialog'
import { useNav } from '../../lib/nav'
import { attempt, toast } from '../../lib/toast'
import { DetailsSection } from './DetailsSection'
import { CertificationsSection, EducationSection, ExperienceSection, LanguagesSection, ProjectsSection } from './HistorySections'
import { SavedAnswers } from './SavedAnswers'
import { SkillsSection } from './SkillsSection'

export type Patch = (patch: Partial<Profile>) => void

const SECTIONS = [
  ['details', 'Details'],
  ['skills', 'Skills'],
  ['education', 'Education'],
  ['experience', 'Experience'],
  ['projects', 'Projects'],
  ['certifications', 'Certifications'],
  ['languages', 'Languages'],
  ['answers', 'Saved answers']
] as const

export function ProfileScreen() {
  const { setGuard } = useNav()
  const [saved, setSaved] = useState<Profile | null>(null)
  const [draft, setDraft] = useState<Profile | null>(null)
  const [saving, setSaving] = useState(false)
  const [leaving, setLeaving] = useState<(() => void) | null>(null)
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    void attempt(() => window.hirelane.getProfile()).then((result) => {
      if (!active || !result) return
      setSaved(result.value)
      setDraft(result.value)
    })
    return () => { active = false }
  }, [])

  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(saved)

  useEffect(() => {
    setGuard(dirty ? (proceed) => { setLeaving(() => proceed); return false } : null)
    return () => setGuard(null)
  }, [dirty])

  const patch: Patch = useCallback((change) => setDraft((current) => current && { ...current, ...change }), [])

  const save = async (): Promise<boolean> => {
    if (!draft) return false
    setSaving(true)
    const done = await attempt(() => window.hirelane.saveProfile(draft))
    setSaving(false)
    if (!done) return false
    setSaved(draft)
    toast.ok('Profile saved')
    return true
  }

  const preview = async () => {
    if (dirty && !(await save())) return
    await attempt(() => window.hirelane.previewResume())
  }

  if (!draft) return null

  const jump = (id: string) => scroller.current?.querySelector(`#${id}`)?.scrollIntoView({ block: 'start' })

  return (
    <>
      <div className="toolbar">
        <nav className="jump" aria-label="Profile sections">
          {SECTIONS.map(([id, label]) => <button key={id} className="link-btn quiet" onClick={() => jump(id)}>{label}</button>)}
        </nav>
        {dirty && <span className="unsaved" role="status">Unsaved changes</span>}
        {dirty && <button className="btn" onClick={() => setDraft(saved)}>Discard</button>}
        <button className="btn" disabled={saving} onClick={() => void preview()}>
          <FileText size={14} aria-hidden /> {dirty ? 'Save and preview' : 'Preview resume'}
        </button>
        <button className="btn primary" disabled={!dirty || saving} onClick={() => void save()}>Save</button>
      </div>
      <div className="scroll" ref={scroller}>
        <div className="form-page">
          <DetailsSection profile={draft} patch={patch} />
          <SkillsSection profile={draft} patch={patch} />
          <EducationSection profile={draft} patch={patch} />
          <ExperienceSection profile={draft} patch={patch} />
          <ProjectsSection profile={draft} patch={patch} />
          <CertificationsSection profile={draft} patch={patch} />
          <LanguagesSection profile={draft} patch={patch} />
          <SavedAnswers />
        </div>
      </div>
      {leaving && (
        <Dialog
          title="Save your changes?"
          onClose={() => setLeaving(null)}
          actions={
            <>
              <button className="btn" onClick={() => setLeaving(null)}>Keep editing</button>
              <button className="btn" onClick={leaving}>Discard</button>
              <button className="btn primary" disabled={saving} onClick={() => void save().then((ok) => (ok ? leaving() : setLeaving(null)))}>Save</button>
            </>
          }
        >
          <p>Your profile has changes that are not saved.</p>
        </Dialog>
      )}
    </>
  )
}
