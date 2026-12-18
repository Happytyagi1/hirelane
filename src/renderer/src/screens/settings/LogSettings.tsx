import { FolderOpen } from 'lucide-react'
import { attempt } from '../../lib/toast'
import { FormSection } from '../profile/Editors'

export function LogSettings() {
  return (
    <FormSection id="logs" title="Logs" hint="A full record of each application: what Claude saw, every action and its result, and pictures before and after submitting. Kept on this computer for 90 days.">
      <div>
        <button className="btn" onClick={() => void attempt(() => window.hirelane.openLogs())}><FolderOpen size={14} aria-hidden /> Open log folder</button>
      </div>
    </FormSection>
  )
}
