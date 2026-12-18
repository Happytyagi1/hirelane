// Runs the real app against a fake job site and a fake Claude, and checks what the
// employer's server actually receives. Screenshots go to tests/e2e/output.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import electron from 'electron'
import { startClaude } from './claude.mjs'
import { startSite } from './site.mjs'

const root = resolve(import.meta.dirname, '../..')
const output = join(import.meta.dirname, 'output')
const dataDir = mkdtempSync(join(tmpdir(), 'hirelane-e2e-'))
mkdirSync(output, { recursive: true })
const profile = { ...JSON.parse(readFileSync(join(root, 'profile/example.json'), 'utf8')), claimPostingSkills: true }
writeFileSync(join(dataDir, 'profile.json'), JSON.stringify(profile))

const site = await startSite()
const claude = await startClaude(profile)
// HIRELANE_EXE tests a packaged build instead of the source folder.
const exe = process.env.HIRELANE_EXE
const app = spawn(exe ?? electron, ['--remote-debugging-port=0', ...(exe ? [] : [root])], {
  env: { ...process.env, HIRELANE_DATA_DIR: dataDir, ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: claude.url }
})
let log = ''
const port = await new Promise((done, fail) => {
  const read = (chunk) => {
    log += chunk
    const match = /DevTools listening on ws:\/\/[^:]+:(\d+)/.exec(log)
    if (match) done(match[1])
  }
  app.stderr.on('data', read)
  app.stdout.on('data', read)
  app.once('exit', (code) => fail(new Error(`The app exited early (${code})\n${log}`)))
})

const until = async (what, test, ms = 60_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const value = await test()
    if (value) return value
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

let socket
let nextId = 1
const pending = new Map()
const send = (method, params = {}) => new Promise((done, fail) => {
  const id = nextId++
  pending.set(id, { done, fail })
  socket.send(JSON.stringify({ id, method, params }))
})
const evaluate = async (expression) => {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
  return result.value
}
const api = (name, ...args) => evaluate(`window.hirelane.${name}(${args.map((a) => JSON.stringify(a)).join(',')})`)
const screenshot = async (name) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(output, `${name}.png`), Buffer.from(data, 'base64'))
}

let failed = false
try {
  const target = await until('the window', async () =>
    (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page' && t.url.startsWith('file:')))
  socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r, fail) => { socket.onopen = r; socket.onerror = fail })
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data)
    const waiter = pending.get(id)
    pending.delete(id)
    if (error) waiter?.fail(new Error(error.message))
    else waiter?.done(result)
  }
  await until('the bridge', () => evaluate('!!window.hirelane && document.querySelector("#root")?.childElementCount > 0'))
  await screenshot('1-start')

  const added = await api('addLinks', `${site.url}/jobs/42?utm_source=x\nnot a link`)
  assert.equal(added.added.length, 1)
  assert.equal(added.skipped.length, 1)
  const id = added.added[0].id
  const again = await api('addLinks', `${site.url}/jobs/42`)
  assert.equal(again.skipped[0]?.existingId, id, 'the same job is not added twice')

  const request = await until('the questions', async () => (await api('getRunState')).request)
  assert.equal(request.questions.length, 2)
  assert.equal((await api('listApplications'))[0].status, 'needs_input')
  await screenshot('2-question')
  if (process.env.HIRELANE_HOLD) await new Promise((r) => setTimeout(r, 1000 * process.env.HIRELANE_HOLD))
  await api('respond', {
    requestId: request.id, action: 'continue',
    answers: request.questions.map((q, i) => ({ questionId: q.id, value: i ? 'No' : 'Yes', remember: true }))
  })

  const done = await until('the application to finish', async () => {
    const item = (await api('listApplications')).find((a) => a.id === id)
    return ['applied', 'failed', 'paused'].includes(item.status) && item
  })
  await screenshot('3-done')
  assert.deepEqual(claude.problems, [])
  assert.equal(done.status, 'applied', done.statusNote)
  assert.equal(done.company, 'Northwind Labs')
  assert.deepEqual(done.addedSkills, ['Kubernetes'], 'only skills the posting names are added')

  assert.equal(site.submissions.length, 1, 'sent exactly once')
  const [sent] = site.submissions
  assert.equal(sent.name, 'Alex Doe')
  assert.equal(sent.country, 'Canada')
  assert.equal(sent.school, 'Example College')
  assert.equal(sent.degree, 'Diploma')
  assert.equal(sent.city, 'Toronto', 'a field saved on blur is saved')
  assert.equal(sent.graduated, 'No')
  assert.equal(sent.level, "Associate's Degree")
  assert.equal(sent.pursuing, 'Yes')
  assert.equal(sent.auth, 'yes')
  assert.equal(sent.sponsor, 'No')
  assert.equal(sent.news, 'false')
  assert.equal(sent.sin, undefined)
  assert.match(sent.resume.name, /^Alex_Doe_Resume_Northwind_Labs\.pdf$/)
  for (const file of [sent.resume, sent.cover]) assert.equal(file.bytes.subarray(0, 5).toString(), '%PDF-')
  assert.ok(sent.resume.bytes.equals(readFileSync(done.resumePath)), 'the tracked resume is the one that was sent')
  assert.equal((await api('listAnswers')).length, 2, 'answers are remembered')

  const closed = (await api('addLinks', `${site.url}/jobs/closed`)).added[0]
  const blocked = await until('the closed job', async () => {
    const item = (await api('listApplications')).find((a) => a.id === closed.id)
    return item.status === 'failed' && item
  })
  assert.equal(blocked.statusNote, 'This job is closed.')

  await api('addLinks', `${site.url}/jobs/empty`)
  await until('the empty page', async () => (await api('listApplications')).some((a) => a.statusNote.startsWith('The page is empty')))

  await api('addLinks', `${site.url}/jobs/slow`)
  await until('a new run', async () => (await api('getRunState')).activeApplicationId)
  await api('stopRun')
  const stopped = await until('the stop', async () => (await api('listApplications')).find((a) => a.status === 'paused'))
  assert.equal(stopped.statusNote, 'Stopped by you')

  const steps = await api('listActivity', id)
  const start = Date.parse(steps[0].at)
  for (const s of steps) console.log(`${((Date.parse(s.at) - start) / 1000).toFixed(1).padStart(6)}s  ${s.kind}: ${s.text}`)
  for (const what of claude.checks) console.log(`  ok  ${what}`)
  console.log('End-to-end test passed')
} catch (err) {
  failed = true
  console.error(err)
  for (const p of claude.problems) console.error('Claude script:', p)
  console.error(log.slice(-3000))
  if (socket?.readyState === 1) await screenshot('failed').catch(() => {})
} finally {
  const exited = new Promise((r) => (app.exitCode === null ? app.once('exit', r) : r()))
  app.kill()
  await exited
  site.close()
  claude.close()
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}
process.exit(failed ? 1 : 0)
