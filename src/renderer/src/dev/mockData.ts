import type { ActivityEntry, ActivityKind, Application, ApplicationStatus, EmailUpdate, FoundJob, InputRequest, Profile, SavedAnswer, SiteLogin } from '@shared/types'

const HOUR = 3_600_000

export const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString()

export function newApplication(url: string, id: string): Application {
  const now = new Date().toISOString()
  return {
    id, url, company: '', title: '', location: '', status: 'queued', statusNote: '', createdAt: now, updatedAt: now,
    appliedAt: null, lastReplyAt: null, resumePath: null, coverLetterPath: null, addedSkills: [], changes: [], noResponse: false
  }
}

type Row = [id: string, title: string, company: string, location: string, status: ApplicationStatus, days: number, extra?: Partial<Application>]

const SENT: Row[] = [
  ['b1', 'Frontend developer', 'Brightwater', 'Toronto, ON', 'interview', 6, { coverLetterPath: 'cover.pdf', lastReplyAt: ago(5) }],
  ['b2', 'Junior software engineer', 'Kestrel Health', 'Remote, Canada', 'offer', 21, { lastReplyAt: ago(26) }],
  ['b3', 'Web developer, design systems', 'Oakline Software', 'Waterloo, ON', 'in_review', 4, { lastReplyAt: ago(70) }],
  ['b4', 'Full stack developer', 'Harbourfront Media', 'Toronto, ON', 'applied', 19, { noResponse: true }],
  ['b5', 'QA automation analyst', 'Pinecrest Credit Union', 'Hamilton, ON', 'rejected', 16, { lastReplyAt: ago(50) }],
  ['b6', 'Software developer co-op', 'Lumen Robotics', 'Ottawa, ON', 'applied', 2, { coverLetterPath: 'cover.pdf' }],
  ['b7', 'Application support developer', 'Fairmont Logistics', 'Mississauga, ON', 'applied', 31, { noResponse: true }],
  ['b8', 'React developer', 'Sable & Finch', 'Remote', 'applied', 1],
  ['b9', 'Backend developer, payments', 'Tidewater Pay', 'Montreal, QC', 'rejected', 24, { lastReplyAt: ago(190) }],
  ['b10', 'IT developer', 'City of Guelph', 'Guelph, ON', 'withdrawn', 40],
  ['b11', 'Product engineer', 'Quillwork', 'Remote, Canada', 'in_review', 9, { lastReplyAt: ago(120) }]
]

export function applications(live: boolean, waiting: boolean): Application[] {
  const base = (id: string, title: string, company: string, location: string): Application => ({
    ...newApplication(`https://jobs.${company.toLowerCase().replace(/\W+/g, '')}.example/${id}`, id), title, company, location
  })
  const pending: Application[] = [
    { ...base('p1', 'Platform developer', 'Meridian Grid', 'Calgary, AB'), status: 'failed', statusNote: 'The posting has closed', updatedAt: ago(3) },
    { ...base('p2', 'Software engineer, new grad', 'Alder & Stone', 'Vancouver, BC'), status: 'paused', statusNote: 'Stopped by you', updatedAt: ago(28) },
    { ...base('p3', '', '', ''), url: 'https://careers.copperfield.example/roles/2291', status: live ? 'queued' : 'paused', statusNote: live ? 'Next in line' : 'Stopped by you', updatedAt: ago(0.2) }
  ]
  if (live) {
    pending.unshift({
      ...base('a1', 'Frontend developer', 'Northwind Labs', 'Toronto, ON'),
      status: waiting ? 'needs_input' : 'running', statusNote: waiting ? 'Waiting for your answer' : 'Filling in the form', updatedAt: ago(0)
    })
  }
  const sent = SENT.map(([id, title, company, location, status, days, extra]): Application => ({
    ...base(id, title, company, location), status, appliedAt: ago(days * 24), updatedAt: extra?.lastReplyAt ?? ago(days * 24), resumePath: 'resume.pdf',
    addedSkills: ['Next.js', 'Playwright', 'GraphQL'],
    changes: ['Moved the two React projects to the top', 'Rewrote three bullets to match the posting’s wording', 'Left out the Java coursework'],
    ...extra
  }))
  return [...pending, ...sent]
}

export function updates(): EmailUpdate[] {
  const make = (id: string, applicationId: string | null, company: string, category: EmailUpdate['category'], hours: number, read: boolean, subject: string, summary: string, nextStep = ''): EmailUpdate => ({
    id, applicationId, company, category, important: ['interview', 'offer', 'action_needed'].includes(category),
    subject, from: `careers@${company.toLowerCase().replace(/\W+/g, '')}.example`, receivedAt: ago(hours), summary, nextStep, read
  })
  return [
    make('u1', 'b1', 'Brightwater', 'interview', 5, false, 'Interview for the frontend developer role', 'They want a 45 minute video call with the team lead next week.', 'Pick a time from their calendar link by Monday.'),
    make('u2', 'b2', 'Kestrel Health', 'offer', 26, false, 'Your offer from Kestrel Health', 'An offer letter is attached, with a start date of 18 January.', 'Read the letter and reply by 23 December.'),
    make('u3', 'b3', 'Oakline Software', 'action_needed', 30, true, 'Short coding exercise', 'They sent a take-home exercise that should take about two hours.', 'Submit it before Sunday evening.'),
    make('u4', 'b5', 'Pinecrest Credit Union', 'rejection', 50, true, 'Update on your application', 'They are moving ahead with other candidates.'),
    make('u5', 'b11', 'Quillwork', 'received', 120, true, 'We got your application', 'Your application is in. They expect to reply within two weeks.'),
    make('u6', 'b9', 'Tidewater Pay', 'rejection', 190, true, 'Thank you for applying', 'The role has been filled.'),
    make('u7', null, 'Cobalt Talent', 'other', 210, true, 'Roles you may like', 'A recruiter shared three openings. None match a job you applied to.')
  ]
}

export function activity(): ActivityEntry[] {
  const steps: [ActivityKind, string][] = [
    ['navigate', 'Opened the posting'], ['info', 'Read the job description'], ['success', 'Tailored your resume'], ['click', 'Opened the application form'],
    ['fill', 'Filled in your contact details'], ['upload', 'Uploaded your resume'], ['question', 'Asked about your notice period'], ['answer', 'You answered: 2 weeks']
  ]
  const entries = ['a1', ...SENT.map((row) => row[0])].flatMap((applicationId) => {
    const list = applicationId === 'a1' ? steps : [...steps, ['success', 'Submitted the application'] as [ActivityKind, string]]
    return list.map(([kind, text], index) => ({ applicationId, kind, text, at: ago((list.length - index) * 0.012) }))
  })
  return entries.map((entry, index) => ({ id: index + 1, ...entry }))
}

const authorised = { id: 'q1', text: 'Are you authorised to work in Canada?', type: 'choice' as const, options: ['Yes, no sponsorship needed', 'Yes, with sponsorship', 'No'], required: true, rememberable: true }

export const requests: Record<'question' | 'one' | 'handoff' | 'review', InputRequest> = {
  one: { id: 'r0', applicationId: 'a1', kind: 'questions', title: 'Work authorisation', questions: [authorised] },
  question: {
    id: 'r1', applicationId: 'a1', kind: 'questions', title: 'Three things the form asks',
    questions: [
      authorised,
      { id: 'q2', text: 'Which days can you be in the office?', type: 'multi', options: ['Monday', 'Tuesday', 'Wednesday', 'Thursday'], required: false, rememberable: true },
      { id: 'q3', text: 'Why do you want to work at Northwind Labs?', hint: 'Up to 100 words on the form.', type: 'longtext', suggestion: 'Your team ships accessible interfaces that people use every day, and that is the work I enjoy most.', required: true, rememberable: false }
    ]
  },
  handoff: { id: 'r2', applicationId: 'a1', kind: 'handoff', title: 'Complete the captcha', instructions: 'Tick the “I’m not a robot” box in the page on the left, then press Continue.' },
  review: {
    id: 'r3', applicationId: 'a1', kind: 'review', title: 'Ready to submit',
    summary: [
      { label: 'Name', value: 'Alex Rivera' }, { label: 'Email', value: 'alex.rivera@example.com' }, { label: 'Resume', value: 'Alex Rivera Resume.pdf' },
      { label: 'Work authorisation', value: 'Yes, no sponsorship needed' }, { label: 'Notice period', value: '2 weeks' }, { label: 'Salary expectation', value: '' }
    ]
  }
}

export function answers(): SavedAnswer[] {
  return [
    { id: 's1', question: 'What is your notice period?', answer: '2 weeks', updatedAt: ago(40) },
    { id: 's2', question: 'Are you willing to relocate?', answer: 'Yes, within Ontario', updatedAt: ago(90) }
  ]
}

export function logins(): SiteLogin[] {
  return [
    { host: 'kestrel.workday.example', username: 'alex.rivera@example.com', createdAt: ago(500) },
    { host: 'careers.fairmont.example', username: 'alex.rivera@example.com', createdAt: ago(740) }
  ]
}

export function profile(): Profile {
  return {
    name: 'Alex Rivera', email: 'alex.rivera@example.com', phone: '416 555 0142', location: 'Toronto, ON',
    links: [{ label: 'GitHub', url: 'https://github.example/alexrivera' }, { label: 'Portfolio', url: 'https://alexrivera.example' }],
    education: [{ school: 'Lakeshore College', location: 'Toronto, ON', credential: 'Diploma, Computer Programming', dates: 'Sep 2024 to Apr 2026', coursework: ['Data structures', 'Web development', 'Databases'] }],
    experience: [],
    projects: [{
      id: 'x1', name: 'Transit board', tech: ['React', 'TypeScript', 'Node.js'], date: 'June 2026', links: [{ label: 'Code', url: 'https://github.example/alexrivera/transit' }],
      bullets: [{ id: 'b1', text: 'Built a live departures board that reads public transit data and refreshes every 20 seconds.' }, { id: 'b2', text: 'Added offline support so the last known times still show without a connection.' }]
    }],
    certifications: [{ name: 'Cloud Practitioner', issuer: 'AWS', date: 'May 2026' }],
    skills: [{ group: 'Languages', items: ['TypeScript', 'JavaScript', 'Python', 'SQL'] }, { group: 'Tools', items: ['React', 'Node.js', 'Git', 'Docker'] }],
    languages: [{ name: 'English', level: 'Fluent' }],
    claimPostingSkills: true
  }
}

const found = (title: string, company: string, location: string, hours: number, score: number, extra: Partial<FoundJob> = {}): FoundJob => ({
  url: `https://jobs.example/${company}/${title}`.replaceAll(' ', '-'), title, company, location, postedAt: ago(hours), source: 'Company careers page', direct: true,
  score, field: 'software', level: 'entry', skills: ['Python', 'React', 'SQL', 'Docker'], canada: true, province: 'Ontario', cities: [location.split(',')[0]!], remote: false, applicationId: null, ...extra
})

export const foundJobs: FoundJob[] = [
  found('Junior software developer', 'Northgate Labs', 'Waterloo, ON', 2, 92),
  found('Software engineer, new grad', 'Kestrel Health', 'Toronto, ON', 9, 84, { source: 'U of T Startups' }),
  found('Web developer', 'Maple Insurance Brokers', 'Oakville, ON', 20, 61, { source: 'Indeed, through Job Bank', direct: false, level: 'unstated', skills: ['JavaScript'] }),
  found('Data analyst', 'Harbour Credit Union', 'Vancouver, BC', 60, 48, { source: 'Zapply', field: 'data', level: 'unstated', skills: [], province: 'British Columbia' }),
  found('Software developer intern', 'Lumen Robotics', 'Ottawa, ON', 100, 70, { level: 'intern' }),
  found('Software engineer I', 'Tidewater Pay', 'Austin, TX', 200, 66, { source: 'Simplify', canada: false, province: null, cities: [] })
]
