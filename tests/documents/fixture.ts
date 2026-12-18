import type { JobPosting, Profile, ProfileProject } from '@shared/types'
import type { Claude } from '../../src/main/claude'

const project = (id: string, name: string, tech: string[], date: string, bullets: string[]): ProfileProject => ({
  id, name, tech, date,
  links: [{ label: 'GitHub', url: `https://github.com/jordan-lee/${id}` }],
  bullets: bullets.map((text, i) => ({ id: `${id}-${i + 1}`, text }))
})

export const profile: Profile = {
  name: 'Jordan Lee',
  email: 'jordan.lee@example.com',
  phone: '+1 (519) 555-0142',
  location: 'Windsor, ON, Canada',
  links: [
    { label: 'linkedin.com/in/jordanlee', url: 'https://www.linkedin.com/in/jordanlee' },
    { label: 'GitHub', url: 'https://github.com/jordan-lee' }
  ],
  education: [
    {
      school: 'Lakeview University', location: 'Sudbury, ON, Canada',
      credential: 'Bachelor of Science in Computer Science', dates: 'Sept 2020 - May 2024',
      coursework: ['Operating Systems', 'Discrete Mathematics', 'Computer Networks', 'Object-Oriented Programming']
    },
    {
      school: 'St. Clair College', location: 'Windsor, ON, Canada',
      credential: 'Graduate Certificate in Data Analytics', dates: 'January 2025 - April 2027',
      coursework: ['Machine Learning', 'Database Systems', 'Statistics', 'Cloud Computing', 'Data Visualization']
    }
  ],
  experience: [],
  projects: [
    project('shop', 'Corner Shop', ['Python', 'Django', 'SQLite'], 'March 2025', [
      'Built an online store with a cart, order history and 12 product pages.',
      'Wrote 34 tests that cover checkout, stock and refunds.'
    ]),
    project('tracker', 'Route Tracker', ['TypeScript', 'React', 'Node.js', 'PostgreSQL', 'Docker'], 'December 2026', [
      'Built a delivery dashboard that shows 250 live routes on one map and updates every 5 seconds.',
      'Cut the slowest query from 1,800 ms to 90 ms by adding 3 indexes and batching reads.',
      'Wrote 120 unit and integration tests that run on every commit in under 2 minutes.'
    ]),
    project('notes', 'Lecture Notes Search', ['Python', 'FastAPI', 'PostgreSQL', 'pgvector'], 'October 2026', [
      'Indexed 4,200 pages of lecture notes and returned the right page in the top 3 results for 91% of test questions.',
      'Reduced answer cost by 60% by caching repeated prompts and sending only the 5 closest passages.',
      'Designed 8 REST endpoints with typed request and response models.'
    ]),
    project('churn', 'Customer Churn Study', ['Python', 'pandas', 'scikit-learn', 'Power BI'], 'June 2026', [
      'Trained a churn model on 7,043 customer records and reached 0.84 ROC AUC on held-out data.',
      'Presented 6 charts in Power BI that show which 3 contract types lose the most customers.'
    ]),
    project('bot', 'Campus Event Bot', ['JavaScript', 'Node.js', 'Redis'], 'November 2025', [
      'Sent event reminders to 310 students and kept duplicate messages at 0 with Redis locks.',
      'Added rate limits that held memory use below 120 MB during 1,000 message bursts.'
    ])
  ],
  certifications: [
    { name: 'AWS Certified Cloud Practitioner', issuer: 'Amazon Web Services', date: 'August 2026' },
    { name: 'Google Data Analytics', issuer: 'Coursera', date: 'May 2025' }
  ],
  skills: [
    { group: 'Languages', items: ['Python', 'TypeScript', 'JavaScript', 'SQL', 'Java', 'HTML', 'CSS'] },
    { group: 'Frameworks', items: ['React', 'Node.js', 'FastAPI', 'Django', 'Express'] },
    { group: 'Data & AI', items: ['pandas', 'scikit-learn', 'NumPy', 'Power BI', 'pgvector'] },
    { group: 'Databases', items: ['PostgreSQL', 'SQLite', 'Redis', 'MongoDB'] },
    { group: 'Cloud & Tools', items: ['Docker', 'AWS', 'Git', 'GitHub Actions', 'Linux'] }
  ],
  languages: [{ name: 'English', level: 'Fluent' }],
  claimPostingSkills: true
}

export const posting: JobPosting = {
  title: 'Junior Software Developer',
  company: 'Northwind Labs',
  location: 'Toronto, ON',
  description: 'Build web services in TypeScript and Python.',
  requiredSkills: ['TypeScript', 'Kubernetes', 'PostgreSQL', 'Go', 'Communication skills', '5+ years of experience', 'French'],
  coverLetterRequired: false
}

/** Answers with the given replies in turn and records what it was asked. */
export function fakeClaude(...replies: unknown[]): { claude: Claude; prompts: string[]; systems: string[] } {
  const prompts: string[] = []
  const systems: string[] = []
  const claude: Claude = {
    async json({ system, prompt, schema }) {
      systems.push(system)
      prompts.push(prompt)
      return schema.parse(replies[Math.min(prompts.length, replies.length) - 1])
    }
  }
  return { claude, prompts, systems }
}
