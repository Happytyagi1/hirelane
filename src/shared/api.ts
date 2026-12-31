import type {
  ActivityEntry, Application, ApplicationStatus, CompanyPage, EmailSyncState, EmailUpdate, InputResponse, JobSearch,
  Profile, RunState, SavedAnswer, Settings, SettingsPatch, SiteLogin, SyncResult, TestResult
} from './types'

export interface Rect { x: number; y: number; width: number; height: number }

export interface AddLinksResult {
  added: Application[]
  /** Links already tracked, not valid or not usable here, with the reason. */
  skipped: { url: string; reason: string; existingId?: string; linkedIn?: boolean }[]
}

/** Everything the UI can ask the main process to do (request/response). */
export interface Api {
  listApplications(): Promise<Application[]>
  addLinks(text: string): Promise<AddLinksResult>
  /** Put a paused or failed application back in the queue. */
  retryApplication(id: string): Promise<void>
  setApplicationStatus(id: string, status: ApplicationStatus): Promise<void>
  deleteApplication(id: string): Promise<void>
  openDocument(id: string, kind: 'resume' | 'cover'): Promise<void>
  /** Save-as dialog. Resolves to the saved path, or null if cancelled. */
  downloadDocument(id: string, kind: 'resume' | 'cover'): Promise<string | null>
  listActivity(applicationId: string): Promise<ActivityEntry[]>

  /** Recent results are reused unless `refresh` is set. Does not use Claude. */
  findJobs(refresh: boolean): Promise<JobSearch>
  hideJob(url: string): Promise<void>
  findCompanyPage(company: string, title: string): Promise<CompanyPage | null>

  getRunState(): Promise<RunState>
  /** Each run call takes a lane id; without one it acts on every lane (stop: the busy one). */
  pauseRun(lane?: string): Promise<void>
  resumeRun(lane?: string): Promise<void>
  /** Stop the current application and move it to Pending as paused. */
  stopRun(lane?: string): Promise<void>
  respond(response: InputResponse): Promise<void>

  /** Where the live browser sits in the window, in CSS pixels; null hides it. */
  setBrowserBounds(bounds: Rect | null, lane?: string): Promise<void>
  browserNavigate(action: 'back' | 'forward' | 'reload' | 'external', lane?: string): Promise<void>

  listUpdates(): Promise<EmailUpdate[]>
  markUpdateRead(id: string): Promise<void>
  syncEmail(): Promise<SyncResult>
  getEmailState(): Promise<EmailSyncState>

  getProfile(): Promise<Profile>
  saveProfile(profile: Profile): Promise<void>
  /** Build the untailored resume and open it. */
  previewResume(): Promise<void>
  getSettings(): Promise<Settings>
  saveSettings(patch: SettingsPatch): Promise<Settings>
  testClaude(): Promise<TestResult>
  testEmail(): Promise<TestResult>
  listAnswers(): Promise<SavedAnswer[]>
  saveAnswer(answer: { id?: string; question: string; answer: string }): Promise<void>
  deleteAnswer(id: string): Promise<void>
  listLogins(): Promise<SiteLogin[]>
  /** Puts the password on the clipboard without showing it to the UI. */
  copyLoginPassword(host: string): Promise<void>
  deleteLogin(host: string): Promise<void>
  openExternal(url: string): Promise<void>
}

/** Pushed from the main process. */
export interface ApiEvents {
  applications: Application[]
  activity: ActivityEntry
  run: RunState
  updates: EmailUpdate[]
  email: EmailSyncState
}

export const API_METHODS = [
  'listApplications', 'addLinks', 'retryApplication', 'setApplicationStatus', 'deleteApplication',
  'openDocument', 'downloadDocument', 'listActivity', 'findJobs', 'hideJob', 'findCompanyPage', 'getRunState', 'pauseRun', 'resumeRun', 'stopRun',
  'respond', 'setBrowserBounds', 'browserNavigate', 'listUpdates', 'markUpdateRead', 'syncEmail',
  'getEmailState', 'getProfile', 'saveProfile', 'previewResume', 'getSettings', 'saveSettings',
  'testClaude', 'testEmail', 'listAnswers', 'saveAnswer', 'deleteAnswer',
  'listLogins', 'copyLoginPassword', 'deleteLogin', 'openExternal'
] as const satisfies readonly (keyof Api)[]

export type HirelaneBridge = Api & {
  on<K extends keyof ApiEvents>(event: K, handler: (payload: ApiEvents[K]) => void): () => void
}

declare global {
  interface Window { hirelane: HirelaneBridge }
}
