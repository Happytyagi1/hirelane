/** Hours back, or null for any time. */
export type Age = 3 | 24 | 72 | 168 | null

const link = (base: string, params: Record<string, string>) => `${base}?${new URLSearchParams(params)}`
/** These sites count whole days, so three hours becomes one day. */
const days = (age: number) => String(Math.max(1, Math.round(age / 24)))

const WORDS = { all: 'software developer', software: 'software developer', data: 'data analyst', tech: 'IT support' }
export type Field = keyof typeof WORDS

/** Ready-made searches on sites that only people may search. They open in the user's own browser. */
export const siteSearches = (age: Age, place: string, field: Field, remote: boolean): { name: string; url: string }[] => [
  {
    name: 'LinkedIn',
    // f_E 2 and 3 are entry level and associate; f_TPR is the age in seconds.
    url: link('https://www.linkedin.com/jobs/search/', { keywords: WORDS[field], ...(remote && { f_WT: '2' }), location: place, f_E: '2,3', sortBy: 'R', ...(age && { f_TPR: `r${age * 3600}` }) })
  },
  { name: 'Indeed', url: link('https://ca.indeed.com/jobs', { q: `junior ${WORDS[field]}${remote ? ' remote' : ''}`, l: place, ...(age && { fromage: days(age) }) }) },
  { name: 'SimplyHired', url: link('https://www.simplyhired.ca/search', { q: `junior ${WORDS[field]}${remote ? ' remote' : ''}`, l: place, ...(age && { t: days(age) }) }) }
]

export const webSearch = (company: string, title: string): string =>
  link('https://www.google.com/search', { q: `"${company}" careers ${title}` })
