import { Download, FileText } from 'lucide-react'
import type { Application } from '@shared/types'
import { jobCompany } from '../lib/format'
import { attempt, toast } from '../lib/toast'

interface Props {
  app: Application
  kind: 'resume' | 'cover'
}

export function DocumentActions({ app, kind }: Props) {
  const name = kind === 'resume' ? 'Resume' : 'Cover letter'
  if (!(kind === 'resume' ? app.resumePath : app.coverLetterPath)) return null

  const download = async () => {
    const saved = await attempt(() => window.hirelane.downloadDocument(app.id, kind))
    if (saved?.value) toast.ok(`Saved to ${saved.value}`)
  }

  return (
    <span className="doc-actions">
      <button title={`Open ${name.toLowerCase()}`} onClick={() => void attempt(() => window.hirelane.openDocument(app.id, kind))}>
        <FileText size={14} aria-hidden /> {name}
      </button>
      <button title="Download" aria-label={`Download ${name.toLowerCase()} for ${jobCompany(app)}`} onClick={() => void download()}>
        <Download size={14} />
      </button>
    </span>
  )
}
