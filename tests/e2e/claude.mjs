// Stands in for the Claude API: same wire format, scripted answers. It also checks
// the rules the real API enforces (append-only history, a result for every call).
import { createServer } from 'node:http'

const find = (text, pattern) => {
  const line = text.split('\n').reverse().find((l) => /^\[f\d+e\d+\]/.test(l) && pattern.test(l))
  if (!line) throw new Error(`Not on the page: ${pattern}\n${text.slice(-3000)}`)
  return line.slice(1, line.indexOf(']'))
}
const call = (name, input = {}) => ({ name, input })
const form = {}

// Each step gets the latest tool results and returns the next tool calls.
const APPLY = [
  (t) => {
    form.apply = find(t, /link "Apply/)
    return call('click', { ref: find(t, /button "Without Resume/) })
  },
  (t, all) => {
    all.expect(/always applies with a resume/, t, 'applying without a resume is refused')
    return call('click', { ref: form.apply })
  },
  () => call('go_to', { url: 'http://192.168.1.1/' }),
  (t, all) => {
    all.expect(/not a public website/, t, 'private addresses are refused')
    return call('snapshot')
  },
  (t) => call('upload_document', { ref: find(t, /file "Resume/), document: 'resume' }),
  (t, all) => {
    all.expect(/also has a place for a cover letter/, t, 'a cover letter is asked for as soon as the resume is attached')
    return call('go_to', { url: /^URL: (\S+)/m.exec(t)[1] })
  },
  (t, all) => {
    all.expect(/no longer has the resume/, t, 'a page that was loaded again is known to have lost the resume')
    return call('snapshot')
  },
  (t) => {
    Object.assign(form, {
      name: find(t, /"Full name/), email: find(t, /"Email/), confirm: find(t, /email "Confirm your email/), cookies: find(t, /button "Cookie Settings/), country: find(t, /combobox "Country/), sin: find(t, /insurance number/),
      school: find(t, /combobox "School/), degree: find(t, /combobox "Degree/), city: find(t, /"City/), pay: find(t, /"Desired Pay/), mobile: find(t, /"Mobile number \(e\.g\. 506/), grad: find(t, /"Did you graduate/), level: find(t, /combobox "Highest degree/),
      yes: find(t, /radio "Yes"/), sponsorNo: find(t, /button "No"/), why: find(t, /textarea "Why/), news: find(t, /checkbox "Send me/),
      phone: find(t, /tel "Phone number \(e\.g\. 506/), agree: find(t, /checkbox "I agree to the Privacy Policy/),
      langs: find(t, /combobox "Which programming languages/), security: find(t, /combobox "How much security work/), source: find(t, /combobox "Where did you see/), team: find(t, /radio "Often"/),
      resume: find(t, /file "Resume/), cover: find(t, /file "Cover letter/), attach: find(t, /button "Attach resume/), send: find(t, /button "Submit/)
    })
    return [call('click', { ref: form.attach }), call('upload_document', { ref: form.resume, document: 'resume' })]
  },
  () => call('fill_form', { fields: [
    { ref: form.name, value: 'Alex Doe' }, { ref: form.email, value: 'alex@example.com' }, { ref: form.country, value: 'Canada' },
    { ref: form.degree, value: 'Diploma' }, { ref: form.city, value: 'Toronto' }, { ref: form.grad, value: 'No' },
    { ref: form.phone, value: '(506) 234-5678' }, { ref: form.agree, value: 'true' },
    { ref: form.langs, value: 'JavaScript | Cobol | Python | JavaScript | SQL' }, { ref: form.security, value: 'Plenty' }, { ref: form.source, value: 'None' },
    { ref: form.yes, value: 'true' }, { ref: form.sin, value: '123' }, { ref: form.news, value: 'false' },
    { ref: form.why, value: 'I built two full-stack web apps with Node.js and React, and I want to do that work every day.' }
  ] }),
  (t, all) => {
    all.expect(new RegExp(`${form.country}: ok, now "Canada"`), t, 'the custom dropdown is filled')
    all.expect(new RegExp(`${form.degree}: ok, now "Diploma"`), t, 'a button list reports its text, not its internal id')
    all.expect(new RegExp(`${form.yes}: FAILED. Only the candidate`), t, 'work authorization is not guessed')
    all.expect(new RegExp(`${form.sin}: FAILED. This asks for a private number`), t, 'a SIN is never typed')
    all.expect(/The site removed - from it/, t, 'an answer changed by the site is noticed')
    all.expect(new RegExp(`${form.phone}: ok`), t, 'an unlabelled phone field is recognized')
    all.expect(new RegExp(`${form.agree}: ok`), t, 'a checkbox labelled "1" is read with its sentence')
    all.expect(/New fields appeared[^]*actively pursuing/, t, 'a follow-up question is noticed')
    all.expect(new RegExp(`${form.confirm} Confirm your email \\*: Please provide the same email address`), t, 'a second email field marked as wrong is still seen, with its message')
    all.expect(new RegExp(`${form.security}: FAILED.*Options shown: None \\| 1 to 2 years`), t, 'options inside web components are read')
    all.expect(new RegExp(`${form.langs}: ok, now "JavaScript, Python, JavaScript, SQL \\(not chosen: No single match for "Cobol"`), t, 'every choice that is offered is made')
    all.expect(new RegExp(`${form.source}: ok, now "None"`), t, 'a dropdown is not mixed up with one left open')
    return [call('fill_form', { fields: [{ ref: form.security, value: '1 to 2 years' }, { ref: form.team, value: 'true' }, { ref: find(t, /"Are you actively pursuing/), value: 'Yes' }, { ref: form.confirm, value: 'alex@example.com' }] }), call('click', { ref: form.sponsorNo })]
  },
  (t, all) => {
    all.expect(/Only the candidate/, t, 'Yes/No buttons follow the same rule')
    return call('ask_user', { questions: [
      { text: 'Are you authorized to work in Canada?', type: 'choice', options: ['Yes', 'No'], required: true, remember: true },
      { text: 'Do you need visa sponsorship?', type: 'choice', options: ['Yes', 'No'], required: true, remember: true }
    ] })
  },
  (t) => {
    const ids = [...t.matchAll(/^\[(\w+)\]/gm)].map((m) => m[1])
    return [
      call('fill_form', { fields: [{ ref: form.yes, value: 'true', answer_id: ids[0] }] }),
      call('click', { ref: form.sponsorNo, answer_id: ids[1] }),
      call('click', { ref: form.send, final_submit: true })
    ]
  },
  (t, all) => {
    all.expect(/Same page\. Everything not mentioned/, t, 'only changes are sent for a page already seen')
    all.expect(/blank sections: Education/, t, 'a blank section the profile could fill is caught before submitting')
    all.expect(/fields are blank:.*"Desired Pay"/, t, 'a blank optional field is pointed out before submitting')
    all.expect(/place for a cover letter/, t, 'a skipped cover letter is pointed out before submitting')
    return call('click', { ref: form.level })
  },
  (t) => {
    form.associate = find(t, /option "Associate/)
    return [call('click', { ref: find(t, /option "Other/) }), call('click', { ref: form.associate })]
  },
  (t, all) => {
    all.expect(/Choose "Associate's Degree"/, t, 'a degree clicked in a dropdown is checked too')
    return [
      call('finish', { result: 'submitted', confirmation: 'Review', note: 'Sent' }),
      call('fill_form', { fields: [{ ref: form.school, value: 'Nowhere School' }, { ref: form.pay, value: '90000' }] }),
      call('fill_form', { fields: [{ ref: form.school, value: 'Example College' }] }),
      call('click', { ref: form.send, final_submit: true })
    ]
  },
  (t, all) => {
    all.expect(/no Submit button has been pressed/, t, 'an application is not called sent before Submit is pressed')
    all.expect(new RegExp(`${form.school}: FAILED. No options appeared`), t, 'a search without results is reported as failed')
    all.expect(new RegExp(`${form.pay}: FAILED. Only the candidate`), t, 'desired pay is not guessed')
    all.expect(new RegExp(`${form.school}: ok, now "Example College"`), t, 'a search box is searched and the result is chosen')
    all.expect(/Cover letter is required/, t, 'validation errors are seen')
    return call('upload_document', { ref: form.cover, document: 'cover_letter' })
  },
  () => call('click', { ref: form.send, final_submit: true }),
  () => call('finish', { result: 'submitted', confirmation: 'Your application was sent to the moon', note: 'Sent' }),
  (t, all) => {
    all.expect(/not on the page/, t, 'an invented confirmation is refused')
    return call('finish', { result: 'submitted', confirmation: 'We received your application for Junior Software Developer.', note: 'Northwind Labs confirmed it.' })
  }
]
const CLOSED = [() => call('finish', { result: 'blocked', note: 'This job is closed.' })]

const JSON_REPLIES = {
  posting: (prompt) => ({
    title: 'Junior Software Developer', company: 'Northwind Labs', location: 'Toronto, Ontario',
    description: 'Build web services in Node.js and React, write SQL and ship with Docker and Kubernetes.',
    requiredSkills: ['Node.js', 'React', 'SQL', 'Docker', 'Kubernetes', 'COBOL'], coverLetterRequired: /cover letter/i.test(prompt)
  }),
  plan: (_prompt, profile) => ({
    projects: profile.projects.map((p) => ({ id: p.id, bullets: p.bullets.map(({ id }) => ({ id, text: '' })) })),
    experience: [],
    skills: [...profile.skills, { group: profile.skills[0].group, items: ['Kubernetes'] }]
  }),
  letter: () => ({ paragraphs: [
    'I would like to join Northwind Labs as a Junior Software Developer, because the work is close to what I already build.',
    'My projects cover the same ground, from the interface to the database, and each one is public.',
    'I would be glad to talk about how I could help your team.'
  ] })
}

export async function startClaude(profile) {
  const problems = []
  const checks = []
  const histories = new Map()
  const expect = (pattern, text, what) => {
    checks.push(what)
    if (!pattern.test(text)) problems.push(`${what}: expected ${pattern} in:\n${text.slice(0, 1500)}`)
  }

  const agentTurn = (body) => {
    const key = body.messages[0].content.map((b) => b.text).join('\n')
    if (!body.system[0].cache_control || !body.messages[0].content[0].cache_control) problems.push('The shared part is not cached')
    const previous = histories.get(key) ?? []
    const sent = body.messages.map((m) => JSON.stringify(m))
    if (previous.some((m, i) => m !== sent[i])) problems.push('History was edited instead of appended to')
    const last = body.messages.at(-1)
    const before = body.messages.at(-2)
    if (before) {
      const wanted = before.content.filter((b) => b.type === 'tool_use').map((b) => b.id).join()
      const got = last.content.filter?.((b) => b.type === 'tool_result').map((b) => b.tool_use_id).join()
      if (wanted !== got) problems.push(`Tool results do not match the calls: ${wanted} / ${got}`)
    }
    if (body.tool_choice && body.tool_choice.type !== 'auto') problems.push('Forced tool_choice is rejected by this model')
    histories.set(key, sent)

    const text = typeof last.content === 'string' ? last.content : last.content.map((b) => b.text ?? (typeof b.content === 'string' ? b.content : '')).join('\n')
    const script = /\/jobs\/closed/.test(key) ? CLOSED : APPLY
    const step = script[(body.messages.length - 1) / 2]
    if (!step) throw new Error('The script has no more steps')
    return [step(text, { expect })].flat().map((c, i) => ({ type: 'tool_use', id: `toolu_${histories.size}_${body.messages.length}_${i}`, ...c }))
  }

  // The same script, spoken as Gemini: function calls carry signatures that must come back.
  const geminiTurn = (body) => {
    const turns = body.contents
    const key = turns[0].parts.map((p) => p.text).join('\n')
    if (!body.systemInstruction?.parts?.[0]?.text) problems.push('Gemini got no system instruction')
    const previous = histories.get(key) ?? []
    const sent = turns.map((t) => JSON.stringify(t))
    if (previous.some((m, i) => m !== sent[i])) problems.push('Gemini history was edited instead of appended to')
    histories.set(key, sent)
    const last = turns.at(-1)
    const before = turns.at(-2)
    if (before) {
      const calls = before.parts.filter((p) => p.functionCall)
      if (calls[0] && calls[0].thoughtSignature !== `sig-${calls[0].functionCall.id}`) problems.push('A Gemini thought signature was not sent back')
      const wanted = calls.map((p) => `${p.functionCall.id}:${p.functionCall.name}`).join()
      const got = last.parts.filter((p) => p.functionResponse).map((p) => `${p.functionResponse.id}:${p.functionResponse.name}`).join()
      if (wanted !== got) problems.push(`Gemini function responses do not match the calls: ${wanted} / ${got}`)
    }
    const text = last.parts.map((p) => p.text ?? p.functionResponse?.response?.result ?? p.functionResponse?.response?.error ?? '').join('\n')
    const script = /\/jobs\/closed/.test(key) ? CLOSED : APPLY
    const step = script[(turns.length - 1) / 2]
    if (!step) throw new Error('The script has no more steps')
    return [step(text, { expect })].flat().map((c, i) => {
      const id = `fc_${histories.size}_${turns.length}_${i}`
      return { functionCall: { id, name: c.name, args: c.input }, ...(i === 0 && { thoughtSignature: `sig-${id}` }) }
    })
  }

  const gemini = (req, res, raw, body) => {
    const json = (status, value) => { res.statusCode = status; res.setHeader('content-type', 'application/json').end(JSON.stringify(value)) }
    if (req.headers['x-goog-api-key'] !== 'test-key') return json(400, { error: { code: 400, message: 'API key not valid.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } })
    if (req.method === 'GET') return json(200, { name: 'models/gemini-3.8-flash', displayName: 'Test Gemini' })
    if (raw.includes('DENIED-KEY')) return json(400, { error: { code: 400, message: 'API key not valid.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } })
    let parts
    try {
      const schema = body.generationConfig?.responseJsonSchema
      if (schema) {
        const kind = schema.properties.requiredSkills ? 'posting' : schema.properties.paragraphs ? 'letter' : 'plan'
        parts = [{ text: JSON.stringify(JSON_REPLIES[kind](body.contents[0].parts[0].text, profile)) }]
      } else parts = geminiTurn(body)
    } catch (err) {
      problems.push(String(err.stack))
      parts = [{ functionCall: { name: 'finish', args: { result: 'blocked', note: 'Test script failed' } } }]
    }
    json(200, { candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 0, candidatesTokenCount: 0 } })
  }

  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = raw ? JSON.parse(raw) : {}
    // Slow answers for these jobs, so two lanes are seen working at the same time.
    if (raw.includes('/jobs/closed/wait')) await new Promise((r) => setTimeout(r, 2500))
    if (req.url.startsWith('/v1beta/')) return gemini(req, res, raw, body)
    if (req.method === 'GET') return res.setHeader('content-type', 'application/json').end(JSON.stringify({ id: 'x', type: 'model', display_name: 'Test Claude' }))
    if (raw.includes('DENIED-KEY')) {
      res.statusCode = 401
      return res.setHeader('content-type', 'application/json').end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }))
    }
    let content
    try {
      const schema = body.output_config?.format?.schema
      if (schema) {
        const kind = schema.properties.requiredSkills ? 'posting' : schema.properties.paragraphs ? 'letter' : 'plan'
        content = [{ type: 'text', text: JSON.stringify(JSON_REPLIES[kind](body.messages[0].content, profile)) }]
      } else content = agentTurn(body)
    } catch (err) {
      problems.push(String(err.stack))
      content = [{ type: 'tool_use', id: `toolu_${Date.now()}`, name: 'finish', input: { result: 'blocked', note: 'Test script failed' } }]
    }

    res.setHeader('content-type', 'text/event-stream')
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } // the test window shows $0.00
    send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage } })
    content.forEach((block, index) => {
      const isText = block.type === 'text'
      send('content_block_start', { index, content_block: isText ? { type: 'text', text: '' } : { ...block, input: {} } })
      send('content_block_delta', { index, delta: isText ? { type: 'text_delta', text: block.text } : { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } })
      send('content_block_stop', { index })
    })
    send('message_delta', { delta: { stop_reason: content[0].type === 'text' ? 'end_turn' : 'tool_use', stop_sequence: null }, usage: { output_tokens: 0 } })
    send('message_stop', {})
    res.end()
  })
  await new Promise((r) => server.listen(0, r))
  return { url: `http://localhost:${server.address().port}`, problems, checks, close: () => server.close() }
}
