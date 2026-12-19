import type { JobField, JobLevel, Profile } from '@shared/types'
import { mentionsSkill, profileSkills } from '../documents/skills'

/** A posting as a source gives it, before it is judged. */
export interface RawJob {
  url: string
  title: string
  company: string
  location: string
  /** ISO time, or null when the source does not say. */
  postedAt: string | null
  source: string
  /** The link leads to the employer's own application page. */
  direct: boolean
  /** Description, requirements or skill names; empty when the source has none. */
  text: string
  /** Set by sources that only list jobs in Canada. */
  canada?: boolean
}

const SOFTWARE = /software|\bdevelopers?\b|d[ée]veloppeu[rs]|programmer|full[- ]?stack|front[- ]?end|back[- ]?end|\bsde\b|\bswe\b/i
/** Data jobs by name, whatever department they are in: "Marketing Data Analyst" counts. */
const DATA = /\b(data|analytics?) (and \w+ |& \w+ )?(analy\w*|engineer\w*|scien\w*|develop\w*|model\w*|governance|quality|platform|warehouse|integration|visuali[sz]ation|management|operations)\b|\bBI\b|business intelligence|power ?bi|tableau|\betl\b|(decision|applied) scien\w+|report(ing|s)? (analyst|developer|specialist)/i
const DATA_LOOSE = /\b(data|databases?|analytics|machine learning|ml|ai|statistical)\b/i
const ROLE_WORD = /\b(analyst|engineers?|scientist|specialist|associate|consultant|graduate|grad|junior|trainee|intern|co-?op|steward|administrator|program)\b/i
const NOT_DATA = /\bdata (entry|collect\w*|annotat\w*|label\w*|cent(er|re)s?|cabling)\b|datacent(er|re)/i
const TECH = /devops|site reliability|\bsre\b|cloud (engineer|support)|platform engineer|\bqa\b|quality assurance|test automation|\bsdet\b|application (support|analyst)|\bit (support|analyst|specialist)|systems? (analyst|administrator)|technical support|support engineer|database|\bsql\b|cyber ?security|security (engineer|analyst)|embedded|firmware|automation engineer|solutions? engineer|technology analyst/i
const OTHER_WORK = /business develop|land develop|real estate|property|curriculum|franchise|developer (relations|advocate|marketing)|\b(sales|account|marketing|recruit\w*|talent|legal|counsel|nurse|civil|mechanical|electrical|structural|chemical|finance|accounting|payroll)\b/i

/** Null when the title is for another kind of work. */
export function fieldOf(title: string): JobField | null {
  if (NOT_DATA.test(title) && !/software/i.test(title)) return null
  if (DATA.test(title) && !/software/i.test(title)) return 'data'
  if (OTHER_WORK.test(title)) return null
  if (SOFTWARE.test(title)) return 'software'
  if (DATA_LOOSE.test(title) && ROLE_WORD.test(title)) return 'data'
  return TECH.test(title) ? 'tech' : null
}

const INTERN = /\b(intern|interns|internship|co-?op|stagiaire|student|summer|placement)\b/i
const JUNIOR = /\b(junior|jr|entry[- ]?level|new[- ]?grad\w*|early[- ]?career)\b/i
const SENIOR = /\b(senior|sr|staff|principal|lead|manager|director|head|vp|vice[- ]president|architect|expert|distinguished|chief|intermediate|mid[- ]?(level|senior)?|experienced|ii|iii|iv|vi?|[2-9]|ph\.?d|post-?doc\w*)\b|s[ée]nior/i
const ENTRY = /\b(graduate|grads?|associate|trainee|apprentice|level (1|one)|campus|rotational)\b|\b(developer|engineer|programmer|analyst|scientist),? (i|1)\b/i

/** The smallest number of years of experience the text asks for. */
export function yearsAsked(text: string): number | null {
  const found = [...text.matchAll(/(\d{1,2})\s*(?:\+|(?:-|–|to)\s*\d{1,2}\s*\+?)?\s*(?:years?|yrs?)\b[^.\d]{0,60}?\bexperience|experience[^.\d]{0,30}?(\d{1,2})\s*\+?\s*(?:years?|yrs?)/gi)]
    .map((m) => Number(m[1] ?? m[2])).filter((n) => n <= 20)
  return found.length ? Math.min(...found) : null
}

/** Null means the job is too senior. What the title says wins over the description. */
export function levelOf(title: string, text: string): JobLevel | null {
  // "Entry level, graduating summer 2027" is a job, not an internship.
  if (INTERN.test(title) && !(JUNIOR.test(title) && !/\b(intern\w*|co-?op|stagiaire)\b/i.test(title))) return /\bph\.?d\b|master'?s/i.test(title) ? null : 'intern'
  if (JUNIOR.test(title)) return 'entry'
  if (SENIOR.test(title)) return null
  if (ENTRY.test(title)) return 'entry'
  const years = yearsAsked(text)
  if (years !== null) return years >= 3 ? null : 'entry'
  return /\b(entry[- ]level|new grad\w*|recent graduate|junior)\b/i.test(text) ? 'entry' : 'unstated'
}

const PROVINCES: Record<string, RegExp> = {
  Ontario: /\bON\b|\bOntario\b|\b(Toronto|Ottawa|Waterloo|Kitchener|Mississauga|Markham|Brampton|Oakville|Guelph|Kanata|Vaughan|Scarborough|Etobicoke|North York)\b/,
  'British Columbia': /\bBC\b|\bBritish Columbia\b|\b(Vancouver|Burnaby|Victoria|Surrey|Kelowna)\b/,
  Quebec: /\bQC\b|Qu[ée]bec|Montr[ée]al|\b(Laval|Gatineau)\b/,
  Alberta: /\bAB\b|\bAlberta\b|\b(Calgary|Edmonton)\b/,
  Manitoba: /\bMB\b|\bManitoba\b|\bWinnipeg\b/,
  Saskatchewan: /\bSK\b|\bSaskatchewan\b|\b(Regina|Saskatoon)\b/,
  'Nova Scotia': /\bNS\b|\bNova Scotia\b|\bHalifax\b/,
  'New Brunswick': /\bNB\b|\bNew Brunswick\b|\b(Fredericton|Moncton)\b/,
  'Newfoundland and Labrador': /\bNL\b|\bNewfoundland\b/,
  'Prince Edward Island': /\bPEI?\b|\bPrince Edward Island\b/
}
const ELSEWHERE = /\b(USA?|United States|UK|United Kingdom|England|Ireland|Australia|India|Germany|France|Poland|Singapore|Mexico|Brazil)\b|U\.S\.|,\s*(AL|AK|AZ|AR|CA|CO|CT|DC|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b/

export const provinceOf = (location: string): string | null =>
  Object.keys(PROVINCES).find((name) => PROVINCES[name]!.test(location)) ?? null

export function inCanada(location: string): boolean {
  if (/\bCanad(a|ian)\b/i.test(location)) return true
  // Several places can share one line: "Toronto, ON; Austin, TX".
  return location.split(/[;|/]|\bor\b/).some((place) => !ELSEWHERE.test(place) && provinceOf(place) !== null)
}

/** Some sources only give a word or two, such as "New grad". */
export const isDescribed = (job: RawJob): boolean => job.text.length >= 40

const CITIES = ['Toronto', 'Ottawa', 'Waterloo', 'Kitchener', 'Cambridge', 'Guelph', 'Mississauga', 'Markham', 'Brampton', 'Oakville', 'Burlington', 'Hamilton', 'Vaughan',
  'Richmond Hill', 'London', 'Windsor', 'Kingston', 'Montreal', 'Laval', 'Gatineau', 'Quebec City', 'Vancouver', 'Burnaby', 'Richmond', 'Surrey', 'Victoria', 'Kelowna',
  'Calgary', 'Edmonton', 'Winnipeg', 'Regina', 'Saskatoon', 'Halifax', 'Fredericton', 'Moncton']
/** Districts and other spellings people search under the main name. */
const SAME_CITY: [RegExp, string][] = [
  [/Scarborough|Etobicoke|North York/i, 'Toronto'], [/Kanata|Nepean/i, 'Ottawa'], [/Montréal/i, 'Montreal'], [/Ville de Québec|Québec, QC/i, 'Quebec City']
]

/** The Canadian cities a job names. */
export function citiesOf(location: string): string[] {
  const places = location.split(/[;|/]|\bor\b/).filter((place) => !ELSEWHERE.test(place)).join('; ')
  return [...new Set([
    ...CITIES.filter((city) => new RegExp(`\\b${city}\\b${city === 'Richmond' ? '(?! Hill)' : ''}`, 'i').test(places)),
    ...SAME_CITY.filter(([pattern]) => pattern.test(places)).map(([, city]) => city)
  ])]
}

export interface Verdict {
  score: number
  field: JobField
  level: JobLevel
  skills: string[]
  canada: boolean
  province: string | null
  cities: string[]
  remote: boolean
}

/** The skills to look for in postings. */
export const skillNames = (profile: Profile): string[] =>
  [...new Set(profileSkills(profile).map((s) => s.replace(/\s*\(.*\)/, '').trim()).filter(Boolean))]

/** Scores a job against the profile, from 0 to 100. Null when it is not an early-career software, data or related job. */
export function judge(job: RawJob, profile: Profile, now = Date.now(), names = skillNames(profile)): Verdict | null {
  const field = fieldOf(job.title)
  if (!field) return null
  const level = levelOf(job.title, job.text)
  if (!level) return null
  const canada = job.canada || inCanada(job.location)
  const province = canada ? provinceOf(job.location) : null

  const skills = names.filter((s) => mentionsSkill(`${job.title}\n${job.text}`, s))

  let score = field === 'tech' ? 20 : 35
  score += { entry: 25, intern: 18, unstated: 11 }[level]
  // Without a description there is nothing to compare, which is not the same as a poor match.
  score += !isDescribed(job) && !skills.length ? 9 : Math.min(25, skills.length * 4)
  score += canada ? (province && province === provinceOf(profile.location) ? 10 : 7) : 0
  const days = job.postedAt ? (now - Date.parse(job.postedAt)) / 86_400_000 : 99
  score += days <= 1 ? 5 : days <= 3 ? 4 : days <= 7 ? 2 : 0
  return {
    score, field, level, skills, canada, province,
    cities: canada ? citiesOf(job.location) : [], remote: /\bremote\b|t[ée]l[ée]travail|work from home/i.test(`${job.title} ${job.location}`)
  }
}

const simple = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim()
const SUFFIX = /\b(incorporated|inc|ltd|limited|corporation|corp|company|co|llc|ulc|plc|lp|gmbh|canada|canadian|group|holdings|technologies|technology|brokerage)\b/g

export const companyKey = (name: string): string => simple(name).replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim() || simple(name)

/** Names a company may use for its careers board, most likely first. */
export function boardNames(company: string): string[] {
  const core = companyKey(company).split(' ')
  return [...new Set([core.join(''), core.join('-'), simple(company).replaceAll(' ', '')])].filter((n) => n.length > 1 && /^[\w-]+$/.test(n))
}

const SAME_WORD: Record<string, string> = { jr: 'junior', sr: 'senior', fullstack: 'full', frontend: 'front', backend: 'back' }
const FILLER = ['the', 'a', 'of', 'and', 'stack', 'end', 'remote', 'hybrid']

/** How alike two job titles are, from 0 to 1, ignoring order and punctuation. */
export function titleLikeness(a: string, b: string): number {
  const words = (s: string) => new Set(simple(s.replace(/\(.*?\)/g, ' ')).split(' ').map((w) => SAME_WORD[w] ?? w).filter((w) => w && !FILLER.includes(w)))
  const [x, y] = [words(a), words(b)]
  const shared = [...x].filter((w) => y.has(w)).length
  return x.size + y.size ? (2 * shared) / (x.size + y.size) : 0
}

export const sameJobKey = (job: Pick<RawJob, 'company' | 'title' | 'location'>): string =>
  `${companyKey(job.company)}|${simple(job.title).replace(/\bi\b/g, '1')}|${provinceOf(job.location) ?? simple(job.location)}`
