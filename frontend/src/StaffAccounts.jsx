import {useEffect, useRef, useState} from 'react'
import {LoaderCircle, RefreshCw, X} from 'lucide-react'
import {api} from './api'
import {useAccount} from './account'
import {Empty, Filter} from './shared'

const states = {
  Pending: {tone: 'orange', actions: ['Approve', 'Reject']},
  Active: {tone: 'green', actions: ['Suspend']},
  Rejected: {tone: 'red', actions: []},
  Suspended: {tone: 'blue', actions: ['Reactivate']}
}
const effects = {
  Approve: 'They will be able to sign in with read-only Staff access. Confirm their identity before approving.',
  Reject: 'They will be unable to sign in. This decision cannot be reversed here.',
  Suspend: 'Their current sessions will be denied on the next request. You can reactivate them later.',
  Reactivate: 'They will need to sign in again to regain Staff access.'
}

function ConfirmAction({person, action, close, saved}) {
  const dialog = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { dialog.current.showModal() }, [])

  async function confirm() {
    if (busy) return
    setBusy(true)
    try {
      const updated = await api.post('/users/' + person._id + '/' + action.toLowerCase())
      saved(updated)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  return <dialog ref={dialog} aria-labelledby="action-title"
    onCancel={e => busy ? e.preventDefault() : close()}>
    <div className="flex items-center justify-between mb-4">
      <h2 id="action-title">{action} Staff account?</h2>
      <button aria-label="Close" onClick={close} disabled={busy}><X/></button>
    </div>
    <div className="break-all mb-3"><b>{person.name}</b><small>{person.email}</small></div>
    <p>{effects[action]}</p>
    {error && <p role="alert" className="mt-3 text-red-700">{error}</p>}
    <div className="flex justify-end gap-3 mt-7">
      <button className="outlineBtn" disabled={busy} onClick={close}>Cancel</button>
      <button className={'primary ' + (['Reject','Suspend'].includes(action) ? 'danger' : '')}
        disabled={busy} onClick={confirm}>{busy && <LoaderCircle className="animate-spin"/>}{action}</button>
    </div>
  </dialog>
}

export default function StaffAccounts() {
  const {notify} = useAccount()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [decision, setDecision] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    setRows(null)
    setError('')
    api.get('/users', {signal: controller.signal})
      .then(data => { if (!controller.signal.aborted) setRows(data) })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [version])

  function saved(updated) {
    setRows(current => current.map(row => row._id === updated._id ? updated : row))
    setDecision(null)
    notify(updated.name + ' · Account status changed to ' + updated.status)
  }
  const search = query.trim().toLowerCase()
  const visible = rows?.filter(row => (!status || row.status === status) &&
    (row.name + ' ' + row.email).toLowerCase().includes(search))

  return <div className="content">
    <div className="flex items-center justify-between gap-3 mb-6">
      <div><h1>User management</h1><p className="mt-2">Review requests and manage Staff access.</p></div>
      <button className="outlineBtn" disabled={!rows && !error} onClick={() => setVersion(v => v + 1)}>
        <RefreshCw/>Refresh
      </button>
    </div>
    <section className="card">
      <div className="toolbar">
        <Filter value={query} change={setQuery} placeholder="Search name or email"/>
        <select aria-label="Account status" value={status} onChange={e => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {Object.keys(states).map(s => <option key={s}>{s}</option>)}
        </select>
      </div>
      {error ? <div role="alert" className="p-6 text-red-700">{error} Use Refresh to retry.</div>
        : !rows ? <div className="center" role="status"><LoaderCircle className="animate-spin"/>Loading accounts…</div>
        : !visible.length ? <Empty>{rows.length ? 'No matching accounts' : 'No Staff accounts yet'}</Empty>
        : <div className="overflow-auto"><table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Registered</th><th>Actions</th></tr></thead>
          <tbody>{visible.map(person => {
            const state = states[person.status]
            return <tr key={person._id}>
              <td><b>{person.name}</b></td><td>{person.email}</td><td>{person.role}</td>
              <td><span className={'badge ' + state.tone}>{person.status}</span></td>
              <td>{new Date(person.registeredAt).toLocaleDateString('en-IN', {dateStyle:'medium'})}
                {person.estimatedDate && <small>Estimated</small>}</td>
              <td><div className="flex gap-4">
                {!state.actions.length && <small>No actions</small>}
                {state.actions.map(action => <button key={action}
                  className={['Reject','Suspend'].includes(action) ? 'text-red-700' : 'text-teal-700'}
                  onClick={() => setDecision({person, action})}>{action}</button>)}
              </div></td>
            </tr>
          })}</tbody>
        </table></div>}
    </section>
    {decision && <ConfirmAction {...decision} close={() => setDecision(null)} saved={saved}/>}
  </div>
}
