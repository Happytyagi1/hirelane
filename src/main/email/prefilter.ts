import { namesCompany } from './match'
import { isAts } from './senders'
import type { Envelope, Mail } from './types'

/**
 * Decides on this computer whether a message is likely about a job application.
 * Only messages that pass are ever sent to Claude; nothing is sent about the rest.
 */
export interface FilterContext {
  ownAddress: string
  /** Companies applied to. */
  companies: string[]
}

const DIGEST_SENDER =
  /^(jobalerts?|job-?alerts?|alerts?|newsletters?|digest|jobs-listings|jobs-recommendations|news|marketing|invitations|messages-noreply)\b.*@|@(match\.indeed|alerts?|jobalerts?|news|newsletter)\./i

const DIGEST_SUBJECT = [
  /\bjob alerts?\b/i,
  /\b\d+\+? (\S+ ){0,4}jobs\b/i,
  /\b(new|recommended|similar|top|latest|more) jobs\b/i,
  /\bjobs (for you|you may|you might|matching|near|similar|recommendations?|picks)\b/i,
  /\b(is|are) (now )?hiring\b/i,
  /\bnewsletter\b|\b(weekly|daily|monthly) (digest|roundup)\b/i,
  /\b(interview|resume|career|job search) (tips|advice|guide)\b/i,
  /\bviewed your (profile|resume)\b/i
]

const CODE_SUBJECT =
  /\b(verification|security|one[- ]time|confirmation|login|sign[- ]?in|access) (pass)?code\b|\bone[- ]time password\b|\bpasscode\b|\breset your password\b/i

const NOT_A_JOB =
  /\b(credit card|loan|mortgage|visa application|rental application|lease|insurance (policy|application)|admissions?|scholarship|passport|warranty|patent)\b/i

const SUBJECT_HINT =
  /\b(appl(y|ying|ied|ication|icant)s?|interview\w*|candida(te|cy|ture)|recruit\w*|hiring|position|role|job|intern(ship)?|co-?op|career|offer|assessment|coding (challenge|test)|take[- ]home|phone (screen|call)|next steps?|availability|resume|opportunity|talent|(your|thank) .*interest|thanks? .*(talking|speaking|chatting|meeting))\b/i

/** Two points: hard to see outside job mail. One point: only suggestive. */
const SIGNALS: [RegExp, number][] = [
  [/\b(thank you|thanks) (so much |very much )?for (applying|your (recent )?(interest|application)|submitting your)/i, 2],
  [/\byour (recent |job )?(application|candidacy)\b|\bapplication (has been |was |is )?(received|submitted|status|update)/i, 2],
  [/\b(phone|technical|on-?site|video|virtual|final|first[- ]round|second[- ]round) (interview|screen)\b|\binterview (invitation|invite|request|confirm\w*|schedul\w*|with|for|availability)\b/i, 2],
  [/\b(schedul\w+|invit\w+|set up|book)\b.{0,60}\b(interview|call|chat|conversation)\b/i, 2],
  [/\b(offer letter|job offer|offer of employment|(pleased|excited|thrilled|happy) to offer)\b/i, 2],
  [/\b(coding (challenge|test|assessment)|online assessment|take[- ]home|technical assessment)\b/i, 2],
  [/\b(other (candidates|applicants)|not (be )?(moving|proceeding) forward|not been selected|position has been filled)\b/i, 2],
  [/\b(recruiter|recruiting|recruitment|hiring (team|manager)|talent (acquisition|team|partner)|human resources|people team)\b/i, 1],
  [/\b(position|role|job|internship|co-?op|opening|vacancy|requisition)\b/i, 1],
  [/\b(candidates?|applicants?|resume|cv)\b/i, 1]
]

function isExcluded(mail: Envelope, ctx: FilterContext): boolean {
  return (
    mail.fromAddress.toLowerCase() === ctx.ownAddress.trim().toLowerCase() ||
    DIGEST_SENDER.test(mail.fromAddress) ||
    DIGEST_SUBJECT.some((p) => p.test(mail.subject)) ||
    CODE_SUBJECT.test(mail.subject)
  )
}

function isKnown(mail: Envelope, ctx: FilterContext): boolean {
  return isAts(mail.fromAddress) || ctx.companies.some((c) => namesCompany(mail, c))
}

/** First pass, on the envelope alone: is the body worth downloading? */
export function worthDownloading(mail: Envelope, ctx: FilterContext): boolean {
  if (isExcluded(mail, ctx)) return false
  if (isKnown(mail, ctx)) return true
  // Spam is full of fake job offers, so strangers there are ignored.
  return !mail.folder.junk && SUBJECT_HINT.test(mail.subject)
}

/** Second pass, with the body. */
export function isLikelyJobMail(mail: Mail, ctx: FilterContext): boolean {
  if (!worthDownloading(mail, ctx)) return false
  if (isAts(mail.fromAddress)) return true
  const text = `${mail.subject}\n${mail.text}`
  const score = SIGNALS.reduce((sum, [pattern, points]) => sum + (pattern.test(text) ? points : 0), 0)
  if (isKnown(mail, ctx)) return score >= 2
  return score >= 3 && !NOT_A_JOB.test(text)
}
