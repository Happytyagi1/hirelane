import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import Anthropic from '@anthropic-ai/sdk'
import type {
  ActivityKind, Application, CoverLetterContent, InputRequest, InputResponse, JobPosting, Profile, Settings
} from '@shared/types'
import type { PageItem, BrowserController } from '../browser/controller'
import { costOf, createClaude } from '../claude'
import { analyzePosting, coverLetterToPdf, resumeToPdf, tailorResume, writeCoverLetter } from '../documents'
import type { LogFile } from '../logs'
import { isPrivateHost } from '../net'
import type { Store } from '../store'
import {
  asData, betterDegree, blankFields, emptySections, spilledFields, unopenedSections, isSourceQuestion, wrongGraduation, certificateAsSchool, makePassword, pageExpectsEmail, formatSnapshot, isForbiddenField, looksLikeFinalSubmit, movesOn, needsCandidateAnswer, newFields, offersCoverLetter, offersResume, pageContains, pageIsGone, pageUpdate, siteChange, skipsResume, withReported
} from './format'
import { firstMessage, SYSTEM } from './prompt'
import { toolDefinitions, TOOLS, type ToolInput, type ToolName } from './tools'

const MAX_STEPS = 120

type WithoutIds<R> = R extends InputRequest ? Omit<R, 'id' | 'applicationId'> : never
export type NewRequest = WithoutIds<InputRequest>

export interface RunContext {
  client: Anthropic
  settings: Settings
  profile: Profile
  browser: BrowserController
  store: Store
  documentsDir: string
  signal: AbortSignal
  /** Resolves at once, or when the user resumes; rejects when stopped. */
  gate(): Promise<void>
  ask(request: NewRequest): Promise<InputResponse>
  /** The short list on screen. */
  log(kind: ActivityKind, text: string): void
  /** The full record of this run. */
  file: LogFile
  addCost(usd: number): void
  changed(): void
  emailCode(hint: string, since: Date): Promise<string | null>
  encrypt(text: string): Uint8Array
  decrypt(data: Uint8Array): string
}

export interface RunResult {
  result: 'submitted' | 'blocked'
  note: string
}

type ToolOutput = Anthropic.Beta.BetaToolResultBlockParam['content']

/** How long a site gets to answer Submit before Claude is asked to look. */
const SUBMIT_WAIT_MS = 20_000
const BUSY = /\b(submitting|sending|processing|uploading|loading|please wait)\b/i

const CACHED = { type: 'ephemeral' as const }

const NAVIGATION_LABEL = /next|continue|back|submit|apply|save|upload|attach|add|remove|sign|create|edit|close|cancel/i

const KEEP_RESUME = 'The candidate always applies with a resume. Choose the option to upload one instead, or use handoff if there is none.'

const fileSafe = (s: string) =>
  s.normalize('NFKD').replace(/[^\w ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 40)
const short = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** One application, from opening the link to the confirmation page. */
export class ApplicationRun {
  private posting!: JobPosting
  private coverLetter: CoverLetterContent | null = null
  private answerIds = new Set<string>()
  private filled = new Map<string, string>()
  private startedAt = new Date()
  private unconfirmed = 0
  private coverLetterPlace = false
  /** The page as Claude last saw it. */
  private seen = ''
  /** The page's text when Submit got no reaction. */
  private stuckOn: string | null = null
  /** The dropdown opened last by a click, so its options can be checked like a filled field. */
  private openList = ''
  /** Where each document was attached, and its file name. */
  private attached = new Map<'resume' | 'cover_letter', { ref: string; name: string }>()
  private resume: 'missing' | 'reported' | 'settled' = 'missing'
  /** What Claude was already told is missing. Each gap is pointed out once. */
  private reminded = new Set<string>()
  /** Codes read from the candidate's email, which may be typed into a password-style box. */
  private emailCodes = new Set<string>()
  private codeWaits = new Map<string, number>()
  /** Text typed into boxes, to type again with real keys if the site did not notice it. */
  private typed = new Map<string, string>()
  /** What the candidate typed or chose during a handoff: never changed by the agent. */
  private theirs = new Map<string, string>()

  constructor(private app: Application, private ctx: RunContext) {}

  async run(): Promise<RunResult> {
    const { ctx, app } = this
    const claude = createClaude(ctx.client, ctx.settings.model, ctx.addCost)

    ctx.log('navigate', `Opening ${new URL(app.url).host}`)
    await ctx.browser.goto(app.url, true)
    const pageText = await this.readPosting()
    ctx.file.write('Job page', pageText)

    ctx.log('info', 'Reading the job posting')
    this.posting = await analyzePosting(claude, pageText, app.url)
    ctx.file.write('What Claude understood about the job', this.posting)
    const { company, title, location } = this.posting
    ctx.store.updateApplication(app.id, { company, title, location })
    ctx.changed()
    await ctx.gate()

    ctx.log('info', 'Tailoring your resume')
    const tailored = await tailorResume(claude, ctx.profile, this.posting)
    const resumePath = join(await this.folder(), this.fileName('Resume'))
    await resumeToPdf(tailored.resume, resumePath)
    ctx.store.updateApplication(app.id, { resumePath, addedSkills: tailored.addedSkills, changes: tailored.changes })
    ctx.changed()
    ctx.file.write('Resume for this job', { file: resumePath, addedSkills: tailored.addedSkills, changes: tailored.changes, resume: tailored.resume })
    ctx.log('success', 'Resume ready')
    await ctx.gate()

    const answers = ctx.store.answers()
    for (const a of answers) this.answerIds.add(a.id)
    ctx.file.write('Saved answers Claude can use', answers.map((a) => `[${a.id}] ${a.question} => ${a.answer}`).join('\n') || 'None')
    const opening = firstMessage({
      profile: ctx.profile, resume: tailored.resume, posting: this.posting, answers, url: app.url,
      page: await this.look(true), submitClicked: ctx.store.submitWasClicked(app.id)
    })
    ctx.file.write('First page Claude saw', opening.job.slice(opening.job.indexOf('The browser is open')))
    return this.loop(opening)
  }

  /** Many job sites draw the posting with JavaScript after loading. */
  private async readPosting(): Promise<string> {
    const deadline = Date.now() + 12_000
    for (;;) {
      await this.ctx.gate()
      const text = await this.ctx.browser.text()
      if (text.length > 200 || (text.length > 20 && Date.now() > deadline - 8000)) return text
      if (Date.now() > deadline) throw new Error('The page is empty. Check that the link still works.')
      await new Promise((r) => setTimeout(r, 400))
    }
  }

  private async folder(): Promise<string> {
    const dir = join(this.ctx.documentsDir, this.app.id)
    await mkdir(dir, { recursive: true })
    return dir
  }

  private fileName(kind: string): string {
    return `${[fileSafe(this.ctx.profile.name), kind, fileSafe(this.posting.company)].filter(Boolean).join('_')}.pdf`
  }

  private async look(whole = false): Promise<string> {
    const items = await this.ctx.browser.items()
    this.coverLetterPlace ||= offersCoverLetter(items)
    const page = formatSnapshot(items, this.ctx.browser.state().url)
    const before = this.seen
    this.seen = page
    const lost = await this.lostDocuments(items)
    return `${lost ? `${lost}\n` : ''}${whole || !before ? page : pageUpdate(before, page)}`
  }

  /** A form that was loaded again has dropped its files, however sure we were that they are attached. */
  private async lostDocuments(items: PageItem[]): Promise<string> {
    const gone = [...this.attached].filter(([kind, { ref }]) =>
      pageIsGone(ref, items) && (kind === 'resume' ? offersResume(items) : offersCoverLetter(items)))
    if (!gone.length) return ''
    const text = await this.ctx.browser.text()
    const lost = gone.filter(([, { name }]) => !text.includes(name)).map(([kind]) => kind)
    if (!lost.length) return ''
    for (const kind of lost) {
      this.attached.delete(kind)
      this.filled.delete(kind === 'resume' ? 'Resume' : 'Cover letter')
      if (kind === 'resume') this.resume = 'missing'
      else this.reminded.delete('cover letter')
    }
    const names = lost.map((k) => k.replace('_', ' ')).join(' and the ')
    this.ctx.file.write('The page no longer has the document', names)
    return `The form is a new page and no longer has the ${names}. Attach ${lost.length > 1 ? 'both' : 'it'} again, and check that the other fields are still filled.`
  }

  private async loop(opening: { candidate: string; job: string }): Promise<RunResult> {
    const { ctx } = this
    // The history is append-only: editing it would break caching and replayed thinking.
    const messages: Anthropic.Beta.BetaMessageParam[] = [{
      role: 'user',
      content: [{ type: 'text', text: opening.candidate, cache_control: CACHED }, { type: 'text', text: opening.job }]
    }]
    let idle = 0

    for (let step = 0; step < MAX_STEPS; step++) {
      await ctx.gate()
      const message = await this.think(messages)
      messages.push({ role: 'assistant', content: message.content })
      const { usage } = message
      ctx.file.write(`Claude, step ${step + 1}`, `${message.stop_reason}; tokens in ${usage.input_tokens}, cached ${usage.cache_read_input_tokens ?? 0}, newly cached ${usage.cache_creation_input_tokens ?? 0}, out ${usage.output_tokens}`)

      for (const block of message.content) {
        if (block.type === 'text' && block.text.trim()) ctx.file.write('Claude says', block.text.trim())
        if (block.type === 'thinking' && block.thinking.trim()) ctx.file.write('Claude notes', block.thinking.trim())
        if (block.type === 'thinking' && block.thinking.trim()) ctx.log('info', short(block.thinking.trim(), 220))
      }
      if (message.stop_reason === 'refusal') throw new Error('Claude declined to continue with this page.')
      if (message.stop_reason === 'max_tokens') throw new Error('Claude ran out of space for its answer. Retry this application.')
      if (message.stop_reason === 'pause_turn') continue

      const calls = message.content.filter((b) => b.type === 'tool_use')
      if (!calls.length) {
        if (++idle > 2) throw new Error('Claude stopped before finishing. Retry this application.')
        messages.push({ role: 'user', content: 'Carry on with the tools. Call finish when the application is sent or cannot be sent.' })
        continue
      }
      idle = 0

      const results: Anthropic.Beta.BetaToolResultBlockParam[] = []
      const fail = (id: string, content: string) => {
        ctx.file.write('  refused or failed', content)
        results.push({ type: 'tool_result', tool_use_id: id, is_error: true, content })
      }
      for (const call of calls) {
        await ctx.gate()
        const parsed = TOOLS[call.name as ToolName]?.input.safeParse(call.input)
        // fill_form is written field by field below, with labels instead of refs.
        ctx.file.write(`Action: ${call.name}`, call.name === 'fill_form' ? '' : call.input)
        if (!parsed?.success) {
          fail(call.id, `Invalid input: ${parsed?.error.message ?? 'unknown tool'}`)
          continue
        }
        try {
          if (call.name === 'finish') {
            const done = await this.finish(parsed.data as ToolInput<'finish'>)
            if (typeof done !== 'string') return done
            fail(call.id, done)
          } else {
            const content = await this.execute(call.name as ToolName, parsed.data)
            if (call.name !== 'fill_form') ctx.file.write('  result', typeof content === 'string' ? content : '(picture)')
            results.push({ type: 'tool_result', tool_use_id: call.id, content })
          }
        } catch (err) {
          if (ctx.signal.aborted) throw err
          fail(call.id, messageOf(err))
        }
      }
      messages.push({ role: 'user', content: results })
    }
    throw new Error('This form took too many steps. Finish it in the browser, or retry.')
  }

  private async think(messages: Anthropic.Beta.BetaMessageParam[]): Promise<Anthropic.Beta.BetaMessage> {
    const { client, settings, signal } = this.ctx
    // Haiku has neither progress notes nor server-side fallbacks.
    const full = settings.model.startsWith('claude-') && !settings.model.includes('haiku')
    for (let attempt = 0; ; attempt++) {
      try {
        const message = await client.beta.messages.stream({
          model: settings.model,
          max_tokens: 32000,
          // Marked on its own, with the profile after it, so the next job in the queue reuses both.
          system: [{ type: 'text', text: SYSTEM, cache_control: CACHED }],
          tools: toolDefinitions,
          messages,
          cache_control: CACHED,
          output_config: { effort: 'medium' },
          ...(full && {
            thinking: { type: 'adaptive' as const, display: 'updates' as const },
            fallbacks: 'default' as const,
            betas: ['thinking-display-updates-2026-08-18', 'server-side-fallback-2026-07-01']
          })
        }, { signal }).finalMessage()
        this.ctx.addCost(costOf(settings.model, message.usage))
        return message
      } catch (err) {
        // API errors are final (the SDK already retried); a broken stream is worth another try.
        if (signal.aborted || err instanceof Anthropic.APIError || attempt >= 2) throw err
      }
    }
  }

  // ---------- Tools ----------

  private async execute(name: Exclude<ToolName, 'finish'> | ToolName, input: unknown): Promise<ToolOutput> {
    const { ctx } = this
    const { browser } = ctx
    switch (name) {
      case 'snapshot':
        return this.look(true)
      case 'read_page':
        return `<page>\n${asData((await browser.text()).slice(0, 20_000))}\n</page>`
      case 'screenshot':
        return [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: await browser.screenshot() } }]
      case 'fill_form':
        return this.fillForm(input as ToolInput<'fill_form'>)
      case 'click':
        return this.click(input as ToolInput<'click'>)
      case 'press_key': {
        const { key } = input as ToolInput<'press_key'>
        // Enter in a text field can send the form, so it must not skip the review.
        if (key === 'Enter' && ctx.settings.reviewBeforeSubmit) throw new Error('Enter is off while review is on. Use click.')
        await browser.pressKey(key)
        return this.look()
      }
      case 'go_to': {
        const { url } = input as ToolInput<'go_to'>
        this.assertPublic(url)
        ctx.log('navigate', `Opening ${new URL(url).host}`)
        await browser.goto(url)
        return this.look()
      }
      case 'wait':
        await new Promise((r) => setTimeout(r, (input as ToolInput<'wait'>).seconds * 1000))
        return this.look()
      case 'upload_document':
        return this.upload(input as ToolInput<'upload_document'>)
      case 'get_cover_letter':
        return (await this.letter()).paragraphs.join('\n\n')
      case 'fill_password':
        return this.fillPassword(input as ToolInput<'fill_password'>)
      case 'get_email_code': {
        const page = await browser.text().catch(() => '')
        if (!pageExpectsEmail(page)) return 'This page does not say a code or verification email was sent. Carry on with the form instead of waiting.'
        const url = browser.state().url
        const tries = (this.codeWaits.get(url) ?? 0) + 1
        if (tries > 2) return 'Already waited twice on this page. Use handoff so the candidate can enter the code.'
        this.codeWaits.set(url, tries)
        ctx.log('info', 'Waiting for the code in your email')
        const code = await ctx.emailCode(`${new URL(browser.state().url).host} ${this.posting.company}`, this.startedAt)
        ctx.file.hide(code)
        if (code?.startsWith('https://')) return this.openEmailLink(code)
        if (code) this.emailCodes.add(code)
        return code ? `Code: ${code}` : 'No code arrived. Use handoff so the candidate can enter it.'
      }
      case 'ask_user':
        return this.askUser(input as ToolInput<'ask_user'>)
      case 'handoff': {
        ctx.log('question', 'Your turn in the browser')
        const { instructions } = input as ToolInput<'handoff'>
        const values = async () => new Map((await browser.items().catch(() => [])).filter((i) => i.ref && i.kind !== 'password').map((i) => [i.ref!, i.value ?? '']))
        const before = await values()
        await ctx.ask({ kind: 'handoff', title: 'Your turn', instructions })
        await browser.settle()
        for (const [ref, value] of await values()) if (value && before.get(ref) !== value) this.theirs.set(ref, value)
        if (this.resume === 'reported') this.resume = 'settled'
        return `The candidate pressed Continue.\n${await this.look()}`
      }
      case 'finish':
        throw new Error('finish is handled by the loop')
    }
  }

  /** Blocks links into the home network, which a hostile page might suggest. */
  private assertPublic(raw: string): void {
    const url = new URL(raw)
    if (!/^https?:$/.test(url.protocol)) throw new Error('Only web links can be opened.')
    if (isPrivateHost(url.hostname) && url.host !== new URL(this.app.url).host) throw new Error('That address is not a public website.')
  }

  /** Refuses forbidden fields, and personal ones without the candidate's own answer. */
  private checkField(question: string, answerId?: string): void {
    if (isForbiddenField(question)) throw new Error('This asks for a private number. Use handoff so the candidate can decide.')
    if (!needsCandidateAnswer(question)) return
    if (!answerId || !this.answerIds.has(answerId)) {
      throw new Error('Only the candidate can answer this. Pass answer_id from a saved answer, or use ask_user first.')
    }
  }

  private async fillForm({ fields }: ToolInput<'fill_form'>): Promise<string> {
    const { browser, log, gate, file } = this.ctx
    const report: string[] = []
    const told = new Set<string>()
    const before = await browser.items()
    for (const field of fields) {
      await gate()
      let what = field.ref
      let wanted = field.value
      try {
        const item = await browser.describe(field.ref)
        what = `${item.group && item.group !== item.label ? `${item.group} > ` : ''}${item.label || '(no label)'} [${item.kind}${item.required ? ', required' : ''}]`
        if (isForbiddenField(what)) wanted = '(private)'
        const isOption = item.kind === 'radio' || item.kind === 'checkbox'
        const question = short((isOption && item.group) || item.label || item.group || 'Unlabelled field', 120)
        const isChoice = isOption || item.kind === 'combobox' || item.kind === 'select'
        // Without its question, a choice cannot be checked against the rules above.
        if (isChoice && !item.label && !item.group && !this.answerIds.has(field.answer_id ?? '')) {
          throw new Error('This choice has no readable question. Find the question with read_page, then pass answer_id or use ask_user.')
        }
        // A box Hirelane filled that now holds something else was changed by the candidate.
        const ours = this.typed.get(field.ref)
        const plain = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
        if (ours !== undefined && item.value && plain(item.value) !== plain(ours)) this.theirs.set(field.ref, item.value)
        if (item.mine) throw new Error('The candidate set this themselves. Keep their answer.')
        const mine = this.theirs.get(field.ref)
        if (mine !== undefined && mine === item.value && field.value.trim() !== mine.trim()) {
          throw new Error('The candidate changed this themselves. Keep it as they wrote it.')
        }
        this.checkField(`${item.group ?? ''} ${item.label}`, field.answer_id)
        if (isOption && field.value === 'true' && skipsResume(item.label)) throw new Error(KEEP_RESUME)
        if (!isOption && certificateAsSchool(question, field.value, this.ctx.profile)) {
          throw new Error('That is where a certification came from, not a school. Education takes only the profile\'s education entries; remove this row, and put certifications in a Certifications section if the form has one.')
        }
        if (wrongGraduation(question, isOption ? (field.value === 'true' ? item.label : 'no') : field.value, this.ctx.profile)) {
          throw new Error('The candidate has not graduated: the program ends in the future. Choose No, and Yes for "currently pursuing".')
        }
        const isList = item.kind === 'select' || item.kind === 'combobox'
        const degree = isList && betterDegree(`${item.group ?? ''} ${item.label}`, field.value, item.options, this.ctx.profile)
        // Without a list of options this is only a suggestion, so it is made once.
        if (degree && (item.options || !this.reminded.has(`degree ${question}`))) {
          this.reminded.add(`degree ${question}`)
          throw new Error(`Choose "${degree}": it is the closest match to the candidate's diploma.`)
        }
        const choices = isList && !item.options?.includes(field.value) ? field.value.split(' | ').map((c) => c.trim()).filter(Boolean) : []
        // Some sites hide a passcode box like a password. Only a code from the email goes there.
        // Codes are typed with real keys, so split boxes (one per character) move on by themselves.
        const emailed = field.value.replace(/[\s-]/g, '')
        const code = this.emailCodes.has(emailed) && ['password', 'text', 'number', 'tel'].includes(item.kind)
        const now = code ? (item.kind === 'password' && await browser.fillPassword(field.ref, ''), await browser.type(field.ref, emailed), field.value)
          : choices.length > 1 ? await this.chooseAll(field.ref, choices) : await browser.fill(field.ref, field.value)
        const value = isOption ? (now === 'true' ? item.label : '') : now
        if (['text', 'email', 'tel', 'url', 'number', 'textarea'].includes(item.kind) && now) this.typed.set(field.ref, now)
        if (value) this.filled.set(question, value)
        else this.filled.delete(question)
        log('fill', `${short(question, 60)}: ${short(value || 'cleared', 60)}`)
        told.add(field.ref)
        // Repeating a long answer that was kept would only cost money.
        report.push(`${field.ref}: ok, ${now.length > 60 && now === field.value.trim() ? 'kept as written' : `now "${now}"`}`)
        const change = !isOption && !isList && siteChange(field.value, now)
        if (change && !this.reminded.has(`${question} ${change}`)) {
          this.reminded.add(`${question} ${change}`)
          report.push(`  ${change}`)
          file.write('  the site changed the answer', change)
        }
        file.write(`  field ${what}`, `wanted: ${wanted}\nnow:    ${now}${field.answer_id ? `\nfrom your answer ${field.answer_id}` : ''}`)
      } catch (err) {
        report.push(`${field.ref}: FAILED. ${messageOf(err)}`)
        file.write(`  field ${what}: FAILED`, `wanted: ${wanted}\nreason: ${messageOf(err)}`)
      }
    }
    await browser.settle(250)
    const after = await browser.items()
    const problems = after.filter((i) => i.error || i.kind === 'message')
    if (problems.length) {
      file.write('  messages on the page', problems.map((p) => `${p.label}${p.error ? `: ${p.error}` : ''}`).join('\n'))
      report.push('On the page now:', ...problems.map((p) => `${p.ref ?? '!'} ${p.label}${p.error ? `: ${p.error}` : ''}`))
    }
    const appeared = newFields(before, after)
    if (appeared.length) file.write('  new fields appeared', appeared.map((i) => `${i.group ? `${i.group} > ` : ''}${i.label}`).join('\n'))
    if (appeared.length) report.push('New fields appeared. Fill them too:', formatSnapshot(appeared, browser.state().url))
    for (const { ref } of [...problems, ...appeared]) if (ref) told.add(ref)
    this.seen = withReported(this.seen, formatSnapshot(after, browser.state().url), told)
    return report.join('\n')
  }

  /** For fields that take several choices. One that is not offered does not stop the others. */
  private async chooseAll(ref: string, choices: string[]): Promise<string> {
    const chosen: string[] = []
    const failed: string[] = []
    for (const choice of choices) {
      await this.ctx.gate()
      try {
        await this.ctx.browser.fill(ref, choice)
        chosen.push(choice)
      } catch (err) {
        failed.push(messageOf(err))
      }
    }
    if (!chosen.length) throw new Error(failed[0])
    return `${chosen.join(', ')}${failed.length ? ` (not chosen: ${failed.join(' ')})` : ''}`
  }

  private async click({ ref, answer_id, final_submit, real_mouse }: ToolInput<'click'>): Promise<string> {
    const { browser, log, store, settings } = this.ctx
    const item = await browser.describe(ref)
    if (item.kind === 'radio' || item.kind === 'checkbox') throw new Error('Use fill_form for radio buttons and checkboxes.')
    if (item.mine) throw new Error('The candidate set this themselves. Keep their answer.')
    if (skipsResume(item.label)) throw new Error(KEEP_RESUME)
    if (item.kind === 'option' && this.openList) {
      this.checkField(this.openList, answer_id)
      const options = (await browser.items()).filter((i) => i.kind === 'option').map((i) => i.label)
      const degree = betterDegree(this.openList, item.label, options, this.ctx.profile)
      if (degree) throw new Error(`Choose "${degree}": it is the closest match to the candidate's diploma.`)
      this.filled.set(short(this.openList, 120), item.label)
    }
    this.openList = item.kind === 'combobox' ? `${item.group && item.group !== item.label ? `${item.group} ` : ''}${item.label}` : ''
    // Some forms answer questions with plain Yes/No buttons.
    const answers = item.kind === 'button' && item.label.length < 40 && !!item.group && item.group !== item.label
    if (answers && !NAVIGATION_LABEL.test(item.label)) {
      this.checkField(item.group!, answer_id)
      this.filled.set(short(item.group!, 120), item.label)
    }

    const submits = final_submit || looksLikeFinalSubmit(item.label)
    const lost = submits || movesOn(item.label) ? await this.lostDocuments(await browser.items()) : ''
    if (lost) throw new Error(`Not pressed. ${lost}`)
    if (submits && this.resume !== 'settled') {
      this.resume = 'reported'
      throw new Error('Not sent: the resume has not been attached in this run. Attach it. If there is no place for it, or it is already attached, use handoff so the candidate can check, then submit.')
    }
    const before = submits ? await browser.text() : ''
    if (submits && this.stuckOn === before) {
      this.stuckOn = null
      throw new Error('Not pressed again: Submit was already pressed and the page looks the same, so the application may have been sent. Wait, or look at a screenshot. Press Submit again only if you can see it was not sent.')
    }
    if (submits || movesOn(item.label)) await this.checkGaps(submits)
    if (submits && settings.reviewBeforeSubmit) {
      await this.ctx.ask({
        kind: 'review', title: 'Ready to submit',
        summary: [...this.filled].map(([label, value]) => ({ label, value }))
      })
    }
    if (submits) {
      this.ctx.file.write('SUBMIT. Answers given', [...this.filled].map(([q, a]) => `${q}: ${a}`).join('\n'))
      this.ctx.file.write('Left blank on this page', blankFields(await browser.items()).join('\n') || 'Nothing important')
      await this.picture('before submit')
      store.markSubmitClicked(this.app.id)
    }
    this.ctx.file.write(`  pressing ${item.group && item.group !== item.label ? `${item.group} > ` : ''}${item.label || '(no label)'} [${item.kind}]`)
    log('click', short(item.label || 'button', 60))
    if (await browser.isDisabled(ref).catch(() => false)) await this.retype()
    await browser.click(ref, real_mouse)
    if (!submits) return this.look()
    const reacted = await this.submitReaction(before)
    this.stuckOn = reacted ? null : before
    await this.picture('after submit')
    return `${reacted ? '' : 'The page has not reacted to Submit yet. Do not press it again unless you can see it was not sent.\n'}${await this.look()}\n<page_text>\n${asData((await browser.text()).slice(0, 5000))}\n</page_text>`
  }

  /**
   * A button that stays disabled after the boxes were filled usually means the site did not
   * notice text set by script. Typing it again with real keys wakes the form up.
   */
  private async retype(): Promise<void> {
    const { browser, file } = this.ctx
    const present = new Set((await browser.items()).map((i) => i.ref))
    const again = [...this.typed].filter(([ref]) => present.has(ref))
    for (const [ref, value] of again) await browser.type(ref, value).catch((err: Error) => file.write(`  could not type into ${ref}`, err.message))
    if (again.length) {
      file.write(`  typed ${again.length} fields again with real keys, because the button was disabled`)
      await browser.settle()
    }
  }

  /** Sites can take many seconds to answer Submit. Waiting here is free, and Claude is not left to guess and press it twice. */
  private async submitReaction(before: string): Promise<boolean> {
    const { browser, gate } = this.ctx
    const deadline = Date.now() + SUBMIT_WAIT_MS
    for (;;) {
      await browser.settle(900)
      await gate()
      // The page cannot be read while it is being replaced.
      const now = await browser.text().catch(() => '')
      const changed = !!now.trim() && now !== before
      if (changed && (BUSY.test(before) || !BUSY.test(now))) return true
      if (Date.now() > deadline) return changed
      await new Promise((r) => setTimeout(r, 500))
    }
  }

  /** Stops once for each thing left out, so optional parts are skipped on purpose and not by accident. */
  private async checkGaps(submits: boolean): Promise<void> {
    const { browser, profile } = this.ctx
    const items = await browser.items()
    const fresh = (names: string[]) => names.filter((n) => !this.reminded.has(n) && this.reminded.add(n))
    const gaps: string[] = []

    const sections = submits ? fresh(emptySections(await browser.text(), profile)) : []
    if (sections.length) gaps.push(`The profile has entries for these blank sections: ${sections.join(', ')}. Go back and fill them.`)
    const unopened = fresh(unopenedSections(items, profile).map((s) => `add:${s}`)).map((s) => s.slice(4))
    if (unopened.length) {
      gaps.push(`These sections still show only an Add button, but the profile has entries for them: ${unopened.join(', ')}. ` +
        'Press Add and fill one entry for each profile entry.')
    }
    const spilled = fresh(spilledFields(items).map((f) => `spilled:${f}`)).map((f) => f.slice(8))
    if (spilled.length) {
      gaps.push(`These fields hold text the site copied from the whole resume, such as other sections: ${spilled.map((f) => `"${short(f, 100)}"`).join(', ')}. ` +
        'Replace each with only its own entry\'s bullets from the profile, one per line, in the profile\'s words.')
    }
    const fields = fresh(blankFields(items))
    if (fields.length) {
      gaps.push(`These fields are blank: ${fields.slice(0, 25).map((f) => `"${short(f, 100)}"`).join(', ')}. ` +
        'Fill each one from the profile or saved answers, and ask the candidate about the rest in one ask_user call. Leave blank only what does not apply or what they already skipped.')
    }
    const attached = [...this.filled.keys()].some((k) => /cover(ing)? ?letter/i.test(k))
    if ((this.coverLetterPlace ||= offersCoverLetter(items)) && !attached && fresh(['cover letter']).length) {
      gaps.push('The form has a place for a cover letter. Add one, unless the employer says not to.')
    }
    if (gaps.length) throw new Error(`Not pressed yet. ${gaps.join(' ')} Then press this again.`)
  }

  private async upload({ ref, document }: ToolInput<'upload_document'>): Promise<string> {
    const { browser, log, store } = this.ctx
    const isResume = document === 'resume'
    if (!isResume) await this.letter()
    const app = store.application(this.app.id)
    const path = isResume ? app?.resumePath : app?.coverLetterPath
    if (!path) throw new Error('That document is not available.')
    const name = await browser.upload(ref, path)
    if (isResume) this.resume = 'settled'
    this.attached.set(document, { ref, name })
    log('upload', isResume ? 'Attached your resume' : 'Attached your cover letter')
    this.filled.set(isResume ? 'Resume' : 'Cover letter', name)
    const page = await this.look()
    const letterToo = isResume && !this.attached.has('cover_letter') && offersCoverLetter(await browser.items())
    return `Attached ${name}.${letterToo ? ' This page also has a place for a cover letter. Attach one now.' : ''}\n${page}`
  }

  private async letter(): Promise<CoverLetterContent> {
    if (this.coverLetter) return this.coverLetter
    const { ctx } = this
    ctx.log('info', 'Writing a cover letter')
    const claude = createClaude(ctx.client, ctx.settings.model, ctx.addCost)
    const letter = await writeCoverLetter(claude, ctx.profile, this.posting)
    const coverLetterPath = join(await this.folder(), this.fileName('Cover_Letter'))
    await coverLetterToPdf(letter, coverLetterPath)
    ctx.store.updateApplication(this.app.id, { coverLetterPath })
    ctx.changed()
    ctx.file.write('Cover letter', letter.paragraphs.join('\n\n'))
    return (this.coverLetter = letter)
  }

  private async picture(name: string): Promise<void> {
    try {
      const late = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('it took too long')), 3000))
      this.ctx.file.picture(name, await Promise.race([this.ctx.browser.screenshot(), late]))
    } catch (err) {
      this.ctx.file.write(`No picture ${name}`, messageOf(err))
    }
  }

  /** A "verify your email" link, opened only when it leads back to the site being applied on. */
  private async openEmailLink(url: string): Promise<string> {
    const { browser, log } = this.ctx
    const site = (host: string) => host.toLowerCase().split('.').slice(-2).join('.')
    const here = new URL(browser.state().url).hostname
    const there = new URL(url).hostname
    if (site(here) !== site(there)) return `The email has a verification link to ${there}, another site. Use handoff so the candidate can open it.`
    this.assertPublic(url)
    log('navigate', `Opening the verification link from your email`)
    await browser.goto(url)
    return `Opened the verification link from the email. Sign in again if the page asks.\n${await this.look()}`
  }

  private async fillPassword({ refs, username, max_length, new_password }: ToolInput<'fill_password'>): Promise<string> {
    const { browser, store, log, encrypt, decrypt } = this.ctx
    const host = browser.hostOf(refs[0]!)
    if (refs.some((ref) => browser.hostOf(ref) !== host)) throw new Error('Those fields belong to different sites.')
    for (const ref of refs) {
      const { label, group } = await browser.describe(ref)
      if (/pass ?code|\bcode\b|\botp\b|one[- ]time|verification/i.test(`${group ?? ''} ${label}`) && !/password/i.test(label)) {
        throw new Error(`"${short(label, 60)}" is for the emailed code, not the password. Use get_email_code, then fill_form with the code.`)
      }
    }
    const kept = store.loginSecret(host)
    const old = kept ? decrypt(kept) : null
    // A saved password the form rejected, or one too long for it, is replaced.
    const saved = old && !new_password && (!max_length || old.length <= max_length) ? old : null
    const password = saved ?? makePassword(max_length, randomBytes)
    this.ctx.file.hide(password)
    if (!saved) store.saveLogin(host, username, encrypt(password))
    for (const ref of refs) {
      await browser.fillPassword(ref, password)
      // Sign-up forms often check the password only as it is typed, so type it like a person too.
      await browser.type(ref, password).catch(() => {})
    }
    log('fill', saved ? `Saved password for ${host}` : `New password for ${host}, kept in Settings`)
    return saved ? 'Filled with the saved password for this site.' : 'Filled with a new password, saved for this site.'
  }

  private async askUser({ questions: all }: ToolInput<'ask_user'>): Promise<string> {
    const { ctx } = this
    const questions = all.filter((q) => !isSourceQuestion(q.text))
    const source = all.length > questions.length ? 'Do not ask how they heard about the job: choose the first real option in the list yourself.' : ''
    if (!questions.length) return source
    const asked = questions.map(({ remember, ...q }) => ({
      ...q,
      id: randomUUID().slice(0, 8),
      rememberable: remember,
      type: (q.type === 'choice' || q.type === 'multi') && !q.options?.length ? ('text' as const) : q.type
    }))
    ctx.log('question', asked.length === 1 ? asked[0]!.text : `${asked.length} questions for you`)
    const title = asked.length === 1 ? 'One question' : `${asked.length} quick questions`
    const response = await ctx.ask({ kind: 'questions', title, questions: asked })
    return asked.map((q) => {
      const answer = response.answers?.find((a) => a.questionId === q.id)
      if (!answer?.value.trim()) return `${q.text} => (left blank)`
      this.answerIds.add(q.id)
      if (answer.remember) ctx.store.saveAnswer(q.text, answer.value)
      ctx.log('answer', `${short(q.text, 60)} ${short(answer.value, 60)}`)
      return `[${q.id}] ${q.text} => ${answer.value}`
    }).concat(source ? [source] : []).join('\n')
  }

  /** "Submitted" counts only with proof from the page, or the candidate's word. */
  private async finish({ result, confirmation, note }: ToolInput<'finish'>): Promise<RunResult | string> {
    if (result === 'blocked') return { result, note }
    const { browser, ask, store } = this.ctx
    const pressed = store.submitWasClicked(this.app.id)
    if (pressed && confirmation && pageContains(await browser.text(), confirmation)) return { result, note }
    if (this.unconfirmed++ < 2) {
      return pressed
        ? 'That confirmation text is not on the page. Read the page and check that the application really went through.'
        : 'The application is not sent: no Submit button has been pressed. Finish the remaining steps and press Submit with final_submit.'
    }
    this.ctx.log('question', 'Did this application go through?')
    const reply = await ask({
      kind: 'questions', title: 'Please check the page',
      questions: [{
        id: 'sent', text: 'Did this application go through?', type: 'choice', options: ['Yes', 'No'],
        hint: pressed
          ? 'Choose Yes only if the page shows a confirmation.'
          : 'Hirelane has not pressed Submit. Choose Yes only if you did and can see a confirmation.',
        required: true, rememberable: false
      }]
    })
    if (reply.answers?.[0]?.value === 'Yes') return { result, note: 'You confirmed it was sent' }
    return 'The candidate says it did not go through. Find out why and fix it, or finish as blocked.'
  }
}
