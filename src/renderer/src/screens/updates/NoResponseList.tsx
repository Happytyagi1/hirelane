import type { Application } from '@shared/types'
import { JobCell } from '../../components/JobCell'
import { daysSince, formatDate } from '../../lib/format'
import { useNav } from '../../lib/nav'

export function NoResponseList({ applications }: { applications: Application[] }) {
  const { openApplication } = useNav()
  const rows = [...applications].sort((a, b) => (a.appliedAt ?? '').localeCompare(b.appliedAt ?? ''))
  return (
    <table className="table">
      <thead>
        <tr>
          <th scope="col">Job</th>
          <th scope="col">Applied</th>
          <th scope="col">Waiting</th>
          <th scope="col"><span className="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody>
        {rows.map((app) => (
          <tr key={app.id}>
            <td><JobCell app={app} /></td>
            <td className="nowrap">{formatDate(app.appliedAt)}</td>
            <td className="nowrap muted">{app.appliedAt ? `${daysSince(app.appliedAt)} days` : ''}</td>
            <td><div className="row-actions"><button className="btn" onClick={() => openApplication(app.id)}>View application</button></div></td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
