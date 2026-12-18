import type { ApplicationStatus, UpdateCategory } from '@shared/types'

const ORDER: ApplicationStatus[] = ['failed', 'applied', 'in_review', 'interview', 'offer', 'rejected']

const TARGET: Partial<Record<UpdateCategory, ApplicationStatus>> = {
  received: 'applied',
  action_needed: 'in_review',
  interview: 'interview',
  offer: 'offer',
  rejection: 'rejected'
}

/**
 * Status an application should move to because of an update, or null.
 * Only moves forward. Withdrawn and unfinished runs are left alone; a failed
 * run does move, because a reply proves the application went through.
 */
export function nextStatus(current: ApplicationStatus, category: UpdateCategory): ApplicationStatus | null {
  const target = TARGET[category]
  if (!target || !ORDER.includes(current)) return null
  // "Finish your application" does not prove a failed run was sent.
  if (current === 'failed' && category === 'action_needed') return null
  return ORDER.indexOf(target) > ORDER.indexOf(current) ? target : null
}
