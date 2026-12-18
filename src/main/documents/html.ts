import type { CoverLetterContent, ProfileProject, ResumeContent } from '@shared/types'

export interface Density {
  /** Body text size in pt. */
  font: number
  line: number
  /** Space above a section and above an entry, in pt. */
  section: number
  entry: number
  /** Page margins in inches. */
  marginY: number
  marginX: number
}

export const ROOMY: Density = { font: 11, line: 1.24, section: 10, entry: 6, marginY: 0.5, marginX: 0.6 }

const MAX_TECH = 5

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}

export function safeUrl(url: string): string | null {
  try {
    const parsed = new URL(url.trim())
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(parsed.protocol) ? parsed.href : null
  } catch {
    return null
  }
}

function link(text: string, url?: string): string {
  const href = url ? safeUrl(url) : null
  return href ? `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>` : escapeHtml(text)
}

const row = (left: string, right: string): string =>
  `<div class="row"><span>${left}</span>${right ? ` <span class="right">${right}</span>` : ''}</div>`

const bold = (text: string): string => (text ? `<b>${escapeHtml(text)}</b>` : '')
const italic = (text: string): string => (text ? `<i>${escapeHtml(text)}</i>` : '')
const list = (items: string[]): string => (items.length ? `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>` : '')
/** Keeps "cross-validation" on one line, so text extraction does not split the word. */
const keepHyphens = (html: string): string =>
  html.replace(/\S+-\S+/g, (word) => (word.length <= 30 ? `<span class="word">${word}</span>` : word))
const bullets = (items: { text: string }[]): string => list(items.map((b) => keepHyphens(escapeHtml(b.text))))
const entry = (html: string): string => `<div class="entry">${html}</div>`
const section = (title: string, parts: string[]): string =>
  parts.length ? `<section><h2>${escapeHtml(title)}</h2>${parts.join('')}</section>` : ''

function projectTitle(p: ProfileProject): string {
  const tech = escapeHtml(p.tech.slice(0, MAX_TECH).join(', '))
  return [bold(p.name), tech, ...p.links.map((l) => link(l.label, l.url))].filter(Boolean).join(' | ')
}

function page(title: string, d: Density, extraCss: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${escapeHtml(title)}</title>
<style>
@page { size: 8.5in 11in; margin: ${d.marginY}in ${d.marginX}in; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font: ${d.font}pt/${d.line} Calibri, Carlito, Arial, sans-serif; color: #000; font-variant-ligatures: none; overflow-wrap: anywhere; }
h1 { font-size: ${d.font * 1.9}pt; line-height: 1.1; text-align: center; }
a { color: inherit; text-decoration: underline; text-decoration-thickness: 0.5pt; text-underline-offset: 1.5pt; }
.contact { text-align: center; margin-top: 2pt; }${extraCss}
</style></head><body>${body}</body></html>`
}

const header = (c: { name: string; contact: ResumeContent['contact'] }): string =>
  `<header><h1>${escapeHtml(c.name)}</h1><p class="contact">${c.contact.map((x) => link(x.text, x.url)).join(' | ')}</p></header>`

export function renderResumeHtml(content: ResumeContent, density: Density = ROOMY): string {
  const d = density
  const css = `
section { margin-top: ${d.section}pt; }
h2 { font-size: ${d.font + 0.5}pt; line-height: 1.2; color: #1f66ad; text-transform: uppercase; letter-spacing: 0.3pt;
  border-bottom: 0.75pt solid #000; padding-bottom: 1pt; margin-bottom: ${d.entry / 2}pt; }
.entry + .entry { margin-top: ${d.entry}pt; }
.row { display: flex; justify-content: space-between; align-items: baseline; column-gap: 14pt; }
.right { flex: none; text-align: right; }
ul { padding-left: 13pt; }
li { padding-left: 2pt; text-wrap: pretty; }
.word { white-space: nowrap; }`

  const body = [
    header(content),
    section('Education', content.education.map((e) => entry(
      row(bold(e.school), bold(e.location)) +
      row(escapeHtml(e.credential), italic(e.dates)) +
      list(e.coursework.length ? [`Relevant Coursework: ${escapeHtml(e.coursework.join(', '))}`] : [])
    ))),
    section('Languages & Technologies', content.skills.length
      ? [list(content.skills.map((g) => `${bold(`${g.group}:`)} ${escapeHtml(g.items.join(', '))}`))]
      : []),
    section('Experience', content.experience.map((e) => entry(
      row(bold(e.company), bold(e.location)) + row(escapeHtml(e.title), italic(e.dates)) + bullets(e.bullets)
    ))),
    section('Projects', content.projects.map((p) => entry(row(projectTitle(p), italic(p.date)) + bullets(p.bullets)))),
    section('Certifications', content.certifications.map((c) =>
      row([bold(c.name), escapeHtml(c.issuer)].filter(Boolean).join(' | '), italic(c.date))))
  ].join('')
  return page(`${content.name} Resume`, d, css, body)
}

export function renderCoverLetterHtml(content: CoverLetterContent): string {
  const css = `
header { border-bottom: 0.75pt solid #000; padding-bottom: 8pt; margin-bottom: 22pt; }
main p { margin-bottom: 11pt; }`
  const company = escapeHtml(content.company)
  const paragraphs = [
    escapeHtml(content.date),
    content.role && bold(`Re: ${content.role}`),
    company ? `Dear ${company} Hiring Team,` : 'Dear Hiring Team,',
    ...content.paragraphs.map(escapeHtml),
    `Sincerely,<br>${escapeHtml(content.name)}`
  ].filter(Boolean)
  const body = `${header(content)}<main>${paragraphs.map((p) => `<p>${p}</p>`).join('')}</main>`
  return page(`${content.name} Cover Letter`, { ...ROOMY, line: 1.35, marginY: 0.9, marginX: 1 }, css, body)
}
