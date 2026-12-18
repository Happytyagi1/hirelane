import type { Application, UpdateCategory } from '@shared/types'
import { isAts } from './senders'
import { oneLine, withoutQuotes } from './text'
import type { Mail } from './types'

export interface RuleResult {
  category: UpdateCategory
  /** False when the wording is unclear and Claude should have another look. */
  confident: boolean
}

const REJECTION = [
  /\b(will not|won't|not|unable to|cannot|can't) (be )?(mov|proceed|progress|advanc|continu)(e|ing|ed)?\b.{0,40}\b(forward|ahead|application|candidacy|process|you|further|next)/i,
  /\b(not|unable) to (move|proceed|go|progress) (forward|ahead)|\bnot to (proceed|progress|advance|continue)\b/i,
  /\b(pursue|pursuing|(move|moving|moved) forward with|(proceed|proceeding|go|going) with|selected|chosen|hired)\b.{0,30}\b(other|another|different) (\w+ ){0,3}(candidate|applicant)s?\b/i,
  /\b(candidates?|applicants?) (whose|who) .{0,60}\b(more closely|closer|better|closely) (match|align|fit|suit|meet)/i,
  /\b(not (been )?(selected|shortlisted|chosen|successful)|unsuccessful)\b/i,
  /\bno longer (being considered|under consideration|in consideration|considering)\b/i,
  /\b(position|role|job|opening) (has|have) (already |now )?been (filled|closed|cancell?ed)\b/i,
  /\bregret to (inform|tell|let you know|advise)\b/i,
  /\b(not|unable|cannot) .{0,25}\b(extend|make|offer) (you )?(an? )?(offer|position|role|interview)\b/i,
  /\bnot (a|the) (right |good |strong |best )*(fit|match)\b/i
]

const OFFER = [
  /\b(pleased|excited|thrilled|happy|delighted) to (offer you|extend|present)\b/i,
  /\b(extend|extending|make|making) (to )?(you )?(a |an )(formal |job |employment |verbal )?offer\b/i,
  /\b(your|the|attached|signed) (formal )?offer letter\b|\boffer of employment\b|\byour (job |employment )?offer (from|with|at|for|is)\b/i
]

const INTERVIEW = [
  /\b(invite|inviting|invitation)\b.{0,60}\b(interview|call|chat|conversation|speak|meet)\b/i,
  /\b(schedul\w+|reschedul\w+|book|set up|arrang\w+|confirm\w*)\b.{0,60}\b(interview|phone screen|call|chat|conversation|time to (speak|talk|meet|chat))\b/i,
  /\b(would|we'd|i'd|we would|i would) (like|love) to (interview|speak|talk|meet|chat|connect)\b/i,
  /\binterview (invitation|invite|request|confirm\w*|schedul\w*|availability|details|is (set|booked|confirmed))\b/i,
  /\byour (upcoming )?(\w+ )?(interview|phone screen) (with|on|at|is|for)\b/i,
  /\b(your|share|send|provide) (\w+ )?availability\b/i,
  /\b(next|following) (stage|step|round) (is|will be|of).{0,40}\binterview\b/i
]

const ACTION = [
  /\baction (is )?(required|needed)\b/i,
  /\b(complete|finish|take|submit|start|begin)\b.{0,50}\b(assessment|coding (challenge|test)|online test|take[- ]home|questionnaire|application form)\b/i,
  /\b(invited|invitation) .{0,40}\b(assessment|coding (challenge|test)|test)\b/i,
  /\b(finish|complete|continue) your (job )?application\b|\bapplication is (incomplete|not complete)\b/i,
  /\b(verify|confirm) your (email|e-mail|account|identity)\b/i,
  /\b(please|need you to|could you|can you) (kindly )?(send|provide|upload|submit|share|reply with|fill (in|out)) (us |me )?(your|the|an?|copies|proof|additional)\b/i
]

const RECEIVED = [
  /\b(received|receipt of|reviewing|review) your (job |recent |online )?(application|resume|submission)\b/i,
  /\byour (job )?application (to .{0,80} |for .{0,80} )?(has been|was|is) (successfully )?(received|submitted|sent|being reviewed|under review)\b/i,
  /\b(thank you|thanks) (so much |very much )?for (applying|submitting|your (recent )?(application|interest))\b/i,
  /\bapplication (received|confirmation|submitted)\b/i
]

/** "if your profile is a match, we will contact you for an interview" promises nothing. */
const CONDITION = /\b(if|should|in the event|once|when|unless)\s+(that\s+)?(we|you|your|there|our|the|a|selected|it)\b/i
const ASKING = /\b(let (us|me) know|tell (us|me)|see|check) (if|when)\b/i
const SELECTED_ONLY =
  /\b(only|those|selected|shortlisted|qualified|successful) (\w+ ){0,4}(candidates?|applicants?|selected)\b.{0,60}\b(contact|interview|invite|reach|hear)/i
const MAYBE = /\b(may|might|could) (\w+ ){0,3}(contact|reach|invite|schedule|call|be (contacted|invited|asked))\b/i

const SOFT_NO = /\bunfortunately\b/i
const SOFT_NO_EXCEPTION = /\b(reschedul|respond|reply|contact|individual|feedback|conflict|delay|sick|unwell|expire|error|technical)/i

function isHypothetical(sentence: string): boolean {
  return (CONDITION.test(sentence) && !ASKING.test(sentence)) || SELECTED_ONLY.test(sentence) || MAYBE.test(sentence)
}

function isRejection(sentence: string): boolean {
  return REJECTION.some((p) => {
    const at = sentence.search(p)
    // "If you are not selected..." is boilerplate; "we will not move forward, but if you see..." is a no.
    return at >= 0 && !/\b(if|should you|in the event)\b/i.test(sentence.slice(0, at))
  })
}

export function classifyByRules(mail: Pick<Mail, 'subject' | 'text'>): RuleResult {
  // Join lines that were wrapped in the middle of a sentence.
  const body = withoutQuotes(mail.text).replace(/([^\n.!?:;])\n(?=\S)/g, '$1 ')
  const sentences = [mail.subject, ...body.split(/(?<=[.!?;])\s+|\n+/)].filter((s) => s.trim())
  const firm = sentences.filter((s) => !isHypothetical(s))
  const any = (list: string[], patterns: RegExp[]): boolean => list.some((s) => patterns.some((p) => p.test(s)))

  if (sentences.some(isRejection)) return { category: 'rejection', confident: true }
  if (firm.some((s) => SOFT_NO.test(s) && !SOFT_NO_EXCEPTION.test(s))) return { category: 'rejection', confident: false }
  if (any(firm, OFFER)) return { category: 'offer', confident: true }
  if (any(firm, INTERVIEW)) return { category: 'interview', confident: true }
  if (any(firm, ACTION)) return { category: 'action_needed', confident: true }
  if (any(sentences, RECEIVED)) return { category: 'received', confident: true }
  return { category: 'other', confident: false }
}

const NEXT_STEP: Record<UpdateCategory, string> = {
  interview: 'Open the email and reply with a time that works.',
  offer: 'Read the offer and note the date to reply by.',
  action_needed: 'Open the email and do what it asks.',
  rejection: '',
  received: '',
  other: ''
}

export function describeByRules(
  category: UpdateCategory,
  company: string,
  app: Application | null,
  subject: string
): { summary: string; nextStep: string } {
  const who = company || 'The employer'
  const job = app?.title ? ` for ${app.title}` : ''
  const summaries: Record<UpdateCategory, string> = {
    interview: `${who} wants to talk with you${job}.`,
    offer: `${who} sent you an offer${job}.`,
    action_needed: `${who} needs something from you${job}.`,
    rejection: `${who} is not moving forward with your application${job}.`,
    received: `${who} received your application${job}.`,
    other: `${who} wrote: "${oneLine(subject, 100)}"`
  }
  return { summary: summaries[category], nextStep: NEXT_STEP[category] }
}

/** Best guess at the employer's name when no application matches. */
export function guessCompany(mail: Mail): string {
  const inSubject =
    /\b(?:applying (?:to|at|with)|application (?:to|at|with)|interest in|interview with|from)\s+([A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,3})/.exec(
      mail.subject
    )?.[1]
  if (inSubject && isAts(mail.fromAddress)) return inSubject.replace(/[.'-]+$/, '')
  const name = mail.fromName
    .replace(/\s+(via|from|at)\s+.*$/i, '')
    .replace(/\b(recruiting|recruitment|recruiter|careers?|jobs|talent( acquisition)?|hiring|hr|team|no-?reply|notifications?)\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-|,@]+|[\s\-|,@]+$/g, '')
  const domain = isAts(mail.fromAddress) ? '' : (mail.fromAddress.split('@')[1] ?? '')
  return oneLine(name || inSubject || domain, 80)
}
