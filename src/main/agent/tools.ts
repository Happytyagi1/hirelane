import type Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'

const ref = z.string().describe('Element ref from the snapshot, e.g. f0e12')
const answerId = z.string().optional()
  .describe('Id of the saved or just-given answer this comes from. Needed for personal questions.')

export const TOOLS = {
  snapshot: {
    description: 'List the form fields, buttons, headings and messages on the current page, each with a ref.',
    input: z.object({})
  },
  read_page: {
    description: 'Read the full visible text of the page. Use for confirmations, long questions or instructions; use snapshot to act.',
    input: z.object({})
  },
  screenshot: {
    description: 'See the page as a picture. Use only when the snapshot does not explain what is going on.',
    input: z.object({})
  },
  fill_form: {
    description: 'Fill many fields at once: text, selects, dropdowns with search, checkboxes ("true"/"false") and radio options ("true" on the option to choose). For a list that takes several choices, separate them with " | ". Each field reports its result.',
    input: z.object({
      fields: z.array(z.object({ ref, value: z.string(), answer_id: answerId })).min(1).max(60)
    })
  },
  click: {
    description: 'Click a button, link, tab or option.',
    input: z.object({
      ref,
      answer_id: answerId,
      final_submit: z.boolean().optional().describe('True only when this click sends the finished application.'),
      real_mouse: z.boolean().optional().describe('Use a real mouse event, for buttons that ignored a normal click.')
    })
  },
  press_key: {
    description: 'Press a key in the focused element.',
    input: z.object({ key: z.enum(['Enter', 'Escape', 'Tab', 'Down', 'Up', 'Backspace']) })
  },
  go_to: {
    description: 'Open a link that belongs to this application.',
    input: z.object({ url: z.string() })
  },
  wait: {
    description: 'Wait for the page to finish something, such as parsing a resume.',
    input: z.object({ seconds: z.number().min(1).max(15) })
  },
  upload_document: {
    description: 'Attach the tailored resume or the cover letter to a file field. The cover letter is written when first used.',
    input: z.object({ ref, document: z.enum(['resume', 'cover_letter']) })
  },
  get_cover_letter: {
    description: 'Get the cover letter as text, to paste into a cover letter text box.',
    input: z.object({})
  },
  fill_password: {
    description: 'Fill password fields with a strong password kept for this site. You never see it. Pass both fields when there is a confirmation.',
    input: z.object({
      refs: z.array(ref).min(1).max(3),
      username: z.string().describe('The email or username used for the account'),
      max_length: z.number().int().min(8).max(64).optional().describe("The form's longest allowed password, when it states one"),
      new_password: z.boolean().optional().describe('Make a new password. Only when this sign-up form rejected the saved one, so no account was made with it')
    })
  },
  get_email_code: {
    description: 'Wait up to 90 seconds for the verification code or link the site just emailed. A link is opened for you.',
    input: z.object({})
  },
  ask_user: {
    description: 'Ask the candidate everything you need in one go. They see one short form.',
    input: z.object({
      questions: z.array(z.object({
        text: z.string().describe('The question, under 15 words'),
        hint: z.string().optional().describe('Only if the question is unclear without it'),
        type: z.enum(['choice', 'multi', 'text', 'longtext']),
        options: z.array(z.string()).optional(),
        suggestion: z.string().optional(),
        required: z.boolean(),
        remember: z.boolean().describe('True if the answer stays the same for other applications')
      })).min(1).max(12)
    })
  },
  handoff: {
    description: 'Let the candidate do something in the browser themselves (captcha, login), then carry on.',
    input: z.object({
      instructions: z.string().describe('One short sentence, e.g. "Solve the captcha, then press Continue."')
    })
  },
  finish: {
    description: 'End this application.',
    input: z.object({
      result: z.enum(['submitted', 'blocked']),
      confirmation: z.string().optional().describe('For submitted: the exact confirmation text shown on the page'),
      note: z.string().describe('One short sentence for the candidate')
    })
  }
} as const

export type ToolName = keyof typeof TOOLS
export type ToolInput<K extends ToolName> = z.infer<(typeof TOOLS)[K]['input']>

export const toolDefinitions: Anthropic.Beta.BetaTool[] = Object.entries(TOOLS).map(([name, tool]) => {
  const schema = z.toJSONSchema(tool.input) as Record<string, unknown>
  delete schema['$schema']
  return {
    name,
    description: tool.description,
    eager_input_streaming: true,
    input_schema: schema as Anthropic.Beta.BetaTool.InputSchema
  }
})
