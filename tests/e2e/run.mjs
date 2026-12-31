// Runs the real app against a fake job site and a fake Claude, and checks what the
// employer's server actually receives. Screenshots go to tests/e2e/output.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
// HIRELANE_TEST_AI=gemini runs the same test through Gemini's request format.
const gemini = process.env.HIRELANE_TEST_AI === 'gemini'
const keys = gemini ? { GEMINI_API_KEY: 'test-key', GEMINI_BASE_URL: claude.url, ANTHROPIC_API_KEY: '' } : { ANTHROPIC_API_KEY: 'test-key', ANTHROPIC_BASE_URL: claude.url }
const app = spawn(exe ?? electron, ['--remote-debugging-port=0', '--host-resolver-rules=MAP public.test 127.0.0.1', ...(exe ? [] : [root])], {
  env: { ...process.env, HIRELANE_DATA_DIR: dataDir, ...keys, HIRELANE_JOB_SITES: `${site.url}/job-sites?url=` }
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
  if (socket.readyState !== WebSocket.OPEN) return fail(new Error('The test window was closed'))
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
  // Closing the test window must end the test, not leave it waiting for an answer.
  socket.onclose = () => {
    for (const { fail } of pending.values()) fail(new Error('The test window was closed'))
    pending.clear()
  }
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data)
    const waiter = pending.get(id)
    pending.delete(id)
    if (error) waiter?.fail(new Error(error.message))
    else waiter?.done(result)
  }
  await until('the bridge', () => evaluate('!!window.hirelane && document.querySelector("#root")?.childElementCount > 0'))
  if (gemini) {
    await api('saveSettings', { model: 'gemini-3.8-flash' })
    assert.match((await api('testClaude')).message, /Using Test Gemini/)
    // The screen read the settings at start; Settings itself would update it.
    await evaluate('window.beforeReload = true')
    await send('Page.reload')
    await until('the reloaded window', () => evaluate('!window.beforeReload && !!window.hirelane && document.querySelector("#root")?.childElementCount > 0').catch(() => false))
  }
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
  assert.equal(sent.confirm, 'alex@example.com', 'the email is typed the second time')
  assert.equal(sent.country, 'Canada')
  assert.equal(sent.security, '1 to 2 years')
  assert.equal(sent.source, 'None', 'chosen in its own list')
  assert.equal(sent.languages, 'JavaScript,Python,SQL')
  assert.equal(sent.team, 'Often')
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

  const outside = site.url.replace('localhost', 'public.test')
  await api('addLinks', `${outside}/jobs/inside`)
  const kept = await until('the blocked redirect', async () => (await api('listApplications')).find((a) => a.url.startsWith(outside) && a.status === 'failed'))
  assert.match(kept.statusNote, /did not load \(ERR_BLOCKED_BY_CLIENT\)/, 'a website cannot lead into the home network')

  await api('addLinks', `${site.url}/jobs/slow`)
  await until('a new run', async () => (await api('getRunState')).activeApplicationId)
  await api('stopRun')
  const stopped = await until('the stop', async () => (await api('listApplications')).find((a) => a.status === 'paused'))
  assert.equal(stopped.statusNote, 'Stopped by you')

  // LinkedIn links are turned away before anything is spent on them.
  await until('the link box', () => evaluate('!!document.querySelector(".link-field textarea")'))
  await evaluate(`(() => {
    const box = document.querySelector('.link-field textarea')
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, 'https://www.linkedin.com/jobs/view/1')
    box.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await until('the start button', () => evaluate('!document.querySelector(".link-field button").disabled'))
  await evaluate('document.querySelector(".link-field button").click()')
  await until('the LinkedIn note', () => evaluate('document.body.innerText.includes("Open in my browser")'))
  await screenshot('5-linkedin')
  assert.ok(!(await api('listApplications')).some((a) => a.url.includes('linkedin')))

  // A Claude error holds the queue. The screen must say so and offer a way on.
  const byPath = async (path) => (await api('listApplications')).find((a) => a.url.endsWith(path))
  await api('addLinks', `${site.url}/jobs/denied\n${site.url}/jobs/closed/2`)
  await until('the hold', async () => (await api('getRunState')).paused)
  assert.match((await api('getRunState')).holdReason, /rejected the API key/)
  assert.equal((await byPath('/closed/2')).status, 'queued')
  const start = 'Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Start the queue")'
  await until('the hold on screen', () => evaluate(`!!(${start})`))
  await screenshot('4-hold')
  await evaluate(`${start}.click()`)
  await until('the held job', async () => (await byPath('/closed/2')).status === 'failed')
  assert.equal((await api('getRunState')).paused, false)

  await api('addLinks', `${site.url}/jobs/denied/2`)
  await until('the second hold', async () => (await api('getRunState')).paused)
  await api('addLinks', `${site.url}/jobs/closed/3`)
  await until('a new link to start the queue', async () => (await byPath('/closed/3')).status === 'failed')

  await api('addLinks', `${site.url}/jobs/slow/2\n${site.url}/jobs/closed/4`)
  await until('the run to pause', async () => (await api('getRunState')).activeApplicationId)
  await api('pauseRun')
  await api('stopRun')
  await until('the next job after stopping a paused one', async () => (await byPath('/closed/4')).status === 'failed')

  // Finding jobs: search, filter by age, apply, and look a job up on the company's site.
  const text = () => evaluate('document.querySelector("main")?.innerText ?? document.body.innerText')
  const press = (label, within = 'document') => evaluate(`(() => {
    const button = [...${within}.querySelectorAll('button')].find((b) => b.innerText.trim().startsWith(${JSON.stringify(label)}))
    if (!button) throw new Error('No button ${label}')
    button.click()
  })()`)
  await press('Find jobs')
  await until('the found jobs', async () => (await text()).includes('Found Works'))
  const shown = await text()
  assert.ok(shown.includes('Northwind Labs') && !shown.includes('Too Senior') && !shown.includes('Old Post'), shown)
  assert.ok(shown.includes('View application'), 'a job already applied to is marked')
  assert.match(shown, /Could not reach: .*Job Bank/)
  await screenshot('6-find')
  const choose = (label, value) => evaluate(`(() => {
    const select = document.querySelector('select[aria-label="${label}"]')
    select.value = ${JSON.stringify(value)}
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  await choose('Kind of job', 'data')
  await until('only data jobs', async () => { const t = await text(); return t.includes('Data Works') && !t.includes('Found Works') })
  await choose('Kind of job', 'all')
  await choose('Location', 'city:Toronto')
  await until('only Toronto jobs', async () => { const t = await text(); return t.includes('Found Works') && !t.includes('Data Works') })
  await choose('Location', 'canada')
  await press('3 hours')
  await until('the 3 hour filter', async () => !(await text()).includes('Northwind Labs'))
  await press('Any time')
  await until('older jobs', async () => (await text()).includes('Old Post'))
  const row = '[...document.querySelectorAll(".find-table tbody tr")].find((r) => r.innerText.includes("Found Works"))'
  await press('Apply', row)
  await until('the found job to be tried', async () => (await byPath('/closed/found'))?.status === 'failed')
  await until('the row to change', () => evaluate(`${row}.innerText.includes('View application')`))
  await evaluate(`[...document.querySelectorAll('.find-table tbody tr')].find((r) => r.innerText.includes('Old Post')).querySelector('[title="Not interested"]').click()`)
  await until('the hidden job to go', async () => !(await text()).includes('Old Post'))
  assert.ok(!(await api('findJobs', true)).jobs.some((j) => j.company === 'Old Post'), 'a hidden job stays hidden')
  await evaluate(`(() => {
    for (const [i, value] of ['Seen Elsewhere Inc.', 'Software Developer'].entries()) {
      const box = document.querySelectorAll('.company-page input')[i]
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, value)
      box.dispatchEvent(new Event('input', { bubbles: true }))
    }
  })()`)
  await until('the find button', () => evaluate('!document.querySelector(".company-page button").disabled'))
  await press('Find company page', 'document.querySelector(".company-page")')
  await until('the company page', () => evaluate('!!document.querySelector(".company-page-result .primary")'))
  await evaluate('document.querySelector(".find-elsewhere").scrollIntoView()')
  await screenshot('7-company-page')
  await press('Apply', 'document.querySelector(".company-page-result")')
  await until('the looked-up job to be tried', async () => (await byPath('/closed/seen'))?.status === 'failed')

  // A second key is a second lane: two applications at once, one tab each.
  const { model } = await api('getSettings')
  const withKey = await api('saveSettings', { addKey: { model, key: 'test-key' } })
  assert.equal(withKey.extraKeys.length, 1)
  assert.ok(!JSON.stringify(withKey).includes('test-key'), 'the key never comes back to the window')
  await api('addLinks', `${site.url}/jobs/closed/wait/1\n${site.url}/jobs/closed/wait/2`)
  const both = await until('two lanes at once', async () => {
    const lanes = (await api('getRunState')).lanes
    return lanes.length === 2 && lanes.every((l) => l.activeApplicationId) && lanes
  })
  assert.notEqual(both[0].activeApplicationId, both[1].activeApplicationId)
  await press('Apply', 'document.querySelector("nav")')
  await until('the lane tabs', () => evaluate('document.querySelectorAll(".lane-tab").length === 2'))
  await screenshot('8-two-lanes')
  await evaluate('document.querySelectorAll(".lane-tab")[1].click()')
  await until('the second tab', () => evaluate('document.querySelectorAll(".lane-tab")[1].getAttribute("aria-selected") === "true"'))
  await until('both waiting jobs', async () =>
    (await api('listApplications')).filter((a) => a.url.includes('/closed/wait/') && a.status === 'failed').length === 2)
  await api('saveSettings', { removeKey: withKey.extraKeys[0].id })
  await until('one lane again', async () => (await api('getRunState')).lanes.length === 1)

  const logs = join(dataDir, 'logs')
  const names = readdirSync(logs).sort()
  const full = readFileSync(join(logs, names.find((n) => n.endsWith('localhost.log'))), 'utf8')
  writeFileSync(join(output, 'example.log'), full)
  for (const what of ['What Claude understood about the job', 'Resume for this job', 'Action: click', 'wanted: Toronto', 'reason: Only the candidate',
    'Cover letter', 'SUBMIT. Answers given', 'Left blank on this page', 'always applies with a resume', 'End of run']) assert.ok(full.includes(what), `the log has "${what}"`)
  assert.ok(!full.includes('test-key') && !full.includes('wanted: 123'), 'the log has no key or private number')
  assert.ok(names.some((n) => n.endsWith('before submit.jpg')) && names.some((n) => n.endsWith('after submit.jpg')), `pictures are saved: ${names}`)
  assert.ok(names.some((n) => n.startsWith('app ')))

  const steps = await api('listActivity', id)
  const began = Date.parse(steps[0].at)
  for (const s of steps) console.log(`${((Date.parse(s.at) - began) / 1000).toFixed(1).padStart(6)}s  ${s.kind}: ${s.text}`)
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
