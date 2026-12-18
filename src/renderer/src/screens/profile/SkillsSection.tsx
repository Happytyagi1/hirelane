import type { Profile } from '@shared/types'
import { SwitchRow, TextField } from '../../components/Controls'
import { FormSection, ListEditor, TagInput } from './Editors'
import type { Patch } from './ProfileScreen'

export function SkillsSection({ profile, patch }: { profile: Profile; patch: Patch }) {
  return (
    <FormSection id="skills" title="Skills" hint="Claude picks the ones that fit each job.">
      <SwitchRow
        label="List skills the job asks for"
        hint="Turn this on only if you know them. They are added under skills, never as made-up projects or experience."
        checked={profile.claimPostingSkills}
        onChange={(claimPostingSkills) => patch({ claimPostingSkills })}
      />
      <ListEditor
        items={profile.skills}
        onChange={(skills) => patch({ skills })}
        create={() => ({ group: '', items: [] })}
        addLabel="Add skill group"
        name={(group) => group.group}
      >
        {(group, set) => (
          <>
            <TextField label="Group" placeholder="Languages" value={group.group} onChange={(e) => set({ group: e.target.value })} />
            <TagInput label="Skills" values={group.items} onChange={(items) => set({ items })} />
          </>
        )}
      </ListEditor>
    </FormSection>
  )
}
