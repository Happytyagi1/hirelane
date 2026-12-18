import type { ApplicationStatus, UpdateCategory } from '@shared/types'

export type Tone = 'neutral' | 'accent' | 'blue' | 'green' | 'amber' | 'red'

export const STATUS: Record<ApplicationStatus, { label: string; tone: Tone }> = {
  queued: { label: 'Queued', tone: 'neutral' },
  running: { label: 'Applying', tone: 'accent' },
  needs_input: { label: 'Needs you', tone: 'amber' },
  paused: { label: 'Paused', tone: 'neutral' },
  failed: { label: 'Failed', tone: 'red' },
  applied: { label: 'Applied', tone: 'accent' },
  in_review: { label: 'In review', tone: 'blue' },
  interview: { label: 'Interview', tone: 'amber' },
  offer: { label: 'Offer', tone: 'green' },
  rejected: { label: 'Rejected', tone: 'red' },
  withdrawn: { label: 'Withdrawn', tone: 'neutral' }
}

export const CATEGORY: Record<UpdateCategory, { label: string; tone: Tone }> = {
  interview: { label: 'Interview', tone: 'amber' },
  offer: { label: 'Offer', tone: 'green' },
  rejection: { label: 'Rejected', tone: 'red' },
  action_needed: { label: 'Action needed', tone: 'amber' },
  received: { label: 'Received', tone: 'accent' },
  other: { label: 'Other', tone: 'neutral' }
}
