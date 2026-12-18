import type { Settings } from '@shared/types'
import { ExternalLink } from '../../components/Controls'
import { FormSection } from '../profile/Editors'
import { CommitField } from './CommitField'
import { SecretField } from './SecretField'
import type { SaveSettings } from './SettingsScreen'
import { TestButton } from './TestButton'

export function EmailSettings({ settings, save }: { settings: Settings; save: SaveSettings }) {
  return (
    <FormSection id="email" title="Email" hint="Used to find replies from employers.">
      <CommitField
        type="email"
        label="Email address"
        placeholder="you@gmail.com"
        value={settings.emailAddress}
        onCommit={(emailAddress) => save({ emailAddress })}
      />
      <SecretField
        label="Gmail app password"
        saved={settings.hasEmailPassword}
        savedText="Password saved"
        placeholder="16 letters"
        hint={
          <ol className="mini-steps">
            <li>Turn on 2-Step Verification in your Google account.</li>
            <li>Open <ExternalLink href="https://myaccount.google.com/apppasswords">App passwords</ExternalLink> and create one called Hirelane.</li>
            <li>Paste the 16 letters here. Your normal password won’t work.</li>
          </ol>
        }
        onSave={(emailPassword) => save({ emailPassword })}
      />
      <CommitField
        className="short"
        type="number" min={1} max={1440}
        label="Check every (minutes)"
        value={String(settings.emailSyncMinutes)}
        onCommit={(value) => save({ emailSyncMinutes: Number(value) })}
      />
      <details className="advanced">
        <summary>Advanced</summary>
        <div className="grid-2">
          <CommitField label="IMAP host" value={settings.imapHost} onCommit={(imapHost) => save({ imapHost })} />
          <CommitField label="IMAP port" type="number" min={1} max={65535} value={String(settings.imapPort)} onCommit={(value) => save({ imapPort: Number(value) })} />
        </div>
      </details>
      <TestButton label="Test email" disabled={!settings.emailAddress || !settings.hasEmailPassword} test={() => window.hirelane.testEmail()} />
    </FormSection>
  )
}
