import type { Profile } from '@shared/types'
import { TextField } from '../../components/Controls'
import { FormSection, LinksEditor } from './Editors'
import type { Patch } from './ProfileScreen'

export function DetailsSection({ profile, patch }: { profile: Profile; patch: Patch }) {
  return (
    <FormSection id="details" title="Details" hint="Used on your resume and in forms.">
      <div className="grid-2">
        <TextField label="Name" autoComplete="off" value={profile.name} onChange={(e) => patch({ name: e.target.value })} />
        <TextField label="Email" type="email" value={profile.email} onChange={(e) => patch({ email: e.target.value })} />
        <TextField label="Phone" type="tel" value={profile.phone} onChange={(e) => patch({ phone: e.target.value })} />
        <TextField label="Location" value={profile.location} onChange={(e) => patch({ location: e.target.value })} />
      </div>
      <LinksEditor links={profile.links} onChange={(links) => patch({ links })} />
    </FormSection>
  )
}
