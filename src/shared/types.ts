/** Types shared by the main process, the preload bridge and the UI. */

// ---------- Profile (the single source of truth about the candidate) ----------

export interface ProfileBullet {
  id: string
  text: string
}

export interface ProfileProject {
  id: string
  name: string
  tech: string[]
  /** e.g. "December 2026"; empty when unknown. Never invented. */
  date: string
  links: { label: string; url: string }[]
  bullets: ProfileBullet[]
}

export interface ProfileExperience {
  id: string
  title: string
  company: string
  location: string
  dates: string
  bullets: ProfileBullet[]
}

export interface ProfileEducation {
  school: string
  location: string
  credential: string
  dates: string
  coursework: string[]
}

export interface Profile {
  name: string
  email: string
  phone: string
  location: string
  links: { label: string; url: string }[]
  education: ProfileEducation[]
  experience: ProfileExperience[]
  projects: ProfileProject[]
  certifications: { name: string; issuer: string; date: string }[]
  skills: { group: string; items: string[] }[]
  /** Spoken languages, for forms that ask. They are not printed on the resume. */
  languages: { name: string; level: string }[]
  /**
   * The candidate has confirmed they know the technical skills a posting asks
   * for, so those may be listed under skills. They are never turned into
   * invented projects, employers, years or numbers.
   */
  claimPostingSkills: boolean
}

// ---------- Job posting and tailored documents ----------

export interface JobPosting {
  title: string
  company: string
  location: string
  description: string
  requiredSkills: string[]
  coverLetterRequired: boolean
}

export interface ResumeContent {
  name: string
  contact: { text: string; url?: string }[]
  education: ProfileEducation[]
  skills: { group: string; items: string[] }[]
  experience: ProfileExperience[]
  projects: ProfileProject[]
  certifications: { name: string; issuer: string; date: string }[]
}

export interface CoverLetterContent {
  name: string
  contact: { text: string; url?: string }[]
  date: string
  company: string
  role: string
  paragraphs: string[]
}

export interface TailorResult {
  resume: ResumeContent
  /** Skills taken from the posting that were not in the master profile. */
  addedSkills: string[]
  /** Short plain-language notes on what changed and why. */
  changes: string[]
}

// ---------- Applications ----------

export type ApplicationStatus =
  // still open: shown in Pending
  | 'queued'
  | 'running'
  | 'needs_input'
  | 'paused'
  | 'failed'
  // sent: shown in Applied
  | 'applied'
  | 'in_review'
  | 'interview'
  | 'offer'
  | 'rejected'
  | 'withdrawn'

export const PENDING_STATUSES: ApplicationStatus[] = ['queued', 'running', 'needs_input', 'paused', 'failed']
export const APPLIED_STATUSES: ApplicationStatus[] = ['applied', 'in_review', 'interview', 'offer', 'rejected', 'withdrawn']

export interface Application {
  id: string
  url: string
  company: string
  title: string
  location: string
  status: ApplicationStatus
  /** One line on where things stand, e.g. "Waiting for your answer". */
  statusNote: string
  createdAt: string
  updatedAt: string
  appliedAt: string | null
  lastReplyAt: string | null
  resumePath: string | null
  coverLetterPath: string | null
  addedSkills: string[]
  changes: string[]
  /** No reply for `noResponseDays` after applying. Computed when read. */
  noResponse: boolean
}

// ---------- Live run ----------

export type ActivityKind = 'info' | 'navigate' | 'click' | 'fill' | 'upload' | 'question' | 'answer' | 'success' | 'error'

export interface ActivityEntry {
  id: number
  applicationId: string
  at: string
  kind: ActivityKind
  text: string
}

export interface Question {
  id: string
  /** Short and direct, one thing at a time. */
  text: string
  /** Small hint: why it is asked or how it looks on the form. */
  hint?: string
  type: 'choice' | 'multi' | 'text' | 'longtext'
  options?: string[]
  /** Prefilled answer the user can accept as is. */
  suggestion?: string
  required: boolean
  /** Offer "remember for next time". */
  rememberable: boolean
}

export type InputRequest =
  | { id: string; applicationId: string; kind: 'questions'; title: string; questions: Question[] }
  /** The user does something in the browser (captcha, login), then presses Continue. */
  | { id: string; applicationId: string; kind: 'handoff'; title: string; instructions: string }
  /** Only when "review before submit" is on. */
  | { id: string; applicationId: string; kind: 'review'; title: string; summary: { label: string; value: string }[] }

export interface InputResponse {
  requestId: string
  action: 'continue' | 'cancel'
  answers?: { questionId: string; value: string; remember: boolean }[]
}

export interface BrowserState {
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
}

export interface RunState {
  activeApplicationId: string | null
  paused: boolean
  /** Why the queue stopped by itself, such as a rejected API key. */
  holdReason: string | null
  request: InputRequest | null
  browser: BrowserState
  /** USD spent on the current application, estimated from token usage. */
  costUsd: number
  /** Every lane. The fields above repeat the one that needs the user, else a busy one. */
  lanes: LaneState[]
}

/** One API key and the application it is working on. */
export interface LaneState extends LaneFields {
  id: string
  /** "Key 1", "Key 2"… */
  name: string
  model: string
}

type LaneFields = Omit<RunState, 'lanes'>

// ---------- Finding jobs ----------

export type JobLevel = 'entry' | 'intern' | 'unstated'

export type JobField = 'software' | 'data' | 'tech'

export interface FoundJob {
  url: string
  title: string
  company: string
  location: string
  postedAt: string | null
  source: string
  /** The link leads to the employer's own application page, so Hirelane can apply there. */
  direct: boolean
  /** 0 to 100, from the title, level, skills, place and age. */
  score: number
  field: JobField
  level: JobLevel
  /** Skills from the profile that the posting names. */
  skills: string[]
  canada: boolean
  province: string | null
  cities: string[]
  remote: boolean
  /** The application already made or waiting for this job. */
  applicationId: string | null
}

export interface JobSearch {
  jobs: FoundJob[]
  at: string
  /** Sources that could not be read this time. */
  failed: string[]
}

export interface CompanyPage {
  url: string
  title: string
  company: string
  location: string
}

// ---------- Email updates ----------

export type UpdateCategory = 'interview' | 'offer' | 'rejection' | 'action_needed' | 'received' | 'other'

export interface EmailUpdate {
  id: string
  applicationId: string | null
  company: string
  category: UpdateCategory
  /** Needs the user's attention: interview, offer or action needed. */
  important: boolean
  subject: string
  from: string
  receivedAt: string
  summary: string
  /** What to do next; empty if nothing. */
  nextStep: string
  read: boolean
}

export interface SyncResult {
  ok: boolean
  newUpdates: number
  message: string
}

export interface EmailSyncState {
  connected: boolean
  syncing: boolean
  lastSyncAt: string | null
  error: string | null
}

// ---------- Settings ----------

export interface SavedAnswer {
  id: string
  question: string
  answer: string
  updatedAt: string
}

/** An account Hirelane created on a job site. The password stays in the main process. */
export interface SiteLogin {
  host: string
  username: string
  createdAt: string
}

export interface Settings {
  model: string
  /** Whether there is a key for the selected model. */
  hasApiKey: boolean
  hasClaudeKey: boolean
  hasGeminiKey: boolean
  /** More keys, each applying to one more job at the same time. The keys stay in the main process. */
  extraKeys: ExtraKey[]
  reviewBeforeSubmit: boolean
  noResponseDays: number
  emailAddress: string
  imapHost: string
  imapPort: number
  hasEmailPassword: boolean
  emailSyncMinutes: number
  theme: 'system' | 'light' | 'dark'
}

export interface ExtraKey {
  id: string
  model: string
}

export type SettingsPatch = Partial<Omit<Settings, 'hasApiKey' | 'hasClaudeKey' | 'hasGeminiKey' | 'hasEmailPassword' | 'extraKeys'>> & {
  /** Write-only. Stored encrypted with Windows DPAPI; an empty string removes it. */
  apiKey?: string
  geminiKey?: string
  emailPassword?: string
  /** One more key for one more lane. */
  addKey?: { model: string; key: string }
  removeKey?: string
}

export interface TestResult {
  ok: boolean
  message: string
}
