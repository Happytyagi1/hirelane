import Anthropic from '@anthropic-ai/sdk'
import { randomUUID } from 'node:crypto'

/**
 * Lets the rest of the app use Gemini through the same calls it makes to Claude:
 * messages.stream(...).finalMessage() and models.retrieve(). Requests and replies
 * are translated here, so the form filler, documents and email need no changes.
 */

type Block = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
type Part = Record<string, unknown>
interface Params {
  model: string
  max_tokens: number
  system?: string | { text: string }[]
  tools?: { name: string; description?: string; input_schema: unknown }[]
  messages: { role: 'user' | 'assistant'; content: string | Block[] }[]
  output_config?: { format?: { type: string; schema: Record<string, unknown> } }
}
interface Reply {
  candidates?: { content?: { parts?: Part[] }; finishReason?: string }[]
  promptFeedback?: { blockReason?: string }
  usageMetadata?: { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number }
}

const BASE = process.env['GEMINI_BASE_URL'] || 'https://generativelanguage.googleapis.com'
const MAX_OUTPUT = 64_000
// The free tier allows only a few requests a minute, so a short wait is normal.
const RATE_WAIT_MS = 65_000
const RATE_TRIES = 6
const REFUSED = ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT']

/** Gemini answers a call by the function's name, so the name is found from the call's id. */
function toContents(messages: Params['messages']): { role: string; parts: Part[] }[] {
  const names = new Map<string, string>()
  return messages.map(({ role, content }) => {
    const blocks: Block[] = typeof content === 'string' ? [{ type: 'text', text: content }] : content
    const parts = blocks.flatMap((b): Part[] => {
      const signed = b.signature ? { thoughtSignature: b.signature } : {}
      if (b.type === 'text') return b.text ? [{ text: b.text, ...signed }] : []
      if (b.type === 'image') return [{ inlineData: { mimeType: b.source.media_type, data: b.source.data } }]
      if (b.type === 'tool_use') {
        names.set(b.id, b.name)
        return [{ functionCall: { id: b.id, name: b.name, args: b.input ?? {} }, ...signed }]
      }
      if (b.type === 'tool_result') {
        const items: Block[] = typeof b.content === 'string' ? [{ type: 'text', text: b.content }] : b.content ?? []
        const text = items.filter((i) => i.type === 'text').map((i) => i.text).join('\n')
        const images = items.filter((i) => i.type === 'image').map((i) => ({ inlineData: { mimeType: i.source.media_type, data: i.source.data } }))
        return [{ functionResponse: {
          id: b.tool_use_id, name: names.get(b.tool_use_id) ?? 'tool',
          response: b.is_error ? { error: text } : { result: text },
          ...(images.length && { parts: images })
        } }]
      }
      return [] // thinking blocks belong to Claude
    })
    return { role: role === 'assistant' ? 'model' : 'user', parts: parts.length ? parts : [{ text: ' ' }] }
  })
}

export function toRequest(params: Params, plainJson = false): Record<string, unknown> {
  const system = typeof params.system === 'string' ? params.system : (params.system ?? []).map((s) => s.text).join('\n\n')
  const schema = params.output_config?.format?.schema
  // If the schema itself is refused, it is given in words instead.
  const note = schema && plainJson ? `\n\nAnswer with JSON only, matching this JSON Schema:\n${JSON.stringify(schema)}` : ''
  return {
    ...((system || note) && { systemInstruction: { parts: [{ text: `${system}${note}` }] } }),
    contents: toContents(params.messages),
    ...(params.tools?.length && {
      tools: [{ functionDeclarations: params.tools.map((t) => ({ name: t.name, description: t.description ?? '', parametersJsonSchema: t.input_schema })) }]
    }),
    generationConfig: {
      maxOutputTokens: Math.min(params.max_tokens, MAX_OUTPUT),
      ...(schema && { responseMimeType: 'application/json', ...(!plainJson && { responseJsonSchema: schema }) })
    }
  }
}

export function toMessage(model: string, reply: Reply): Anthropic.Beta.BetaMessage {
  const candidate = reply.candidates?.[0]
  const content: Block[] = []
  for (const part of candidate?.content?.parts ?? []) {
    if (part['thought']) continue
    const signed = part['thoughtSignature'] ? { signature: part['thoughtSignature'] } : {}
    const call = part['functionCall'] as { id?: string; name: string; args?: unknown } | undefined
    if (call) content.push({ type: 'tool_use', id: call.id || `call_${randomUUID()}`, name: call.name, input: call.args ?? {}, ...signed })
    else if (typeof part['text'] === 'string') content.push({ type: 'text', text: part['text'], citations: null, ...signed })
  }
  const reason = candidate?.finishReason ?? ''
  const refused = !candidate || REFUSED.includes(reason) || !!reply.promptFeedback?.blockReason
  const stop = content.some((b) => b.type === 'tool_use') ? 'tool_use' : reason === 'MAX_TOKENS' ? 'max_tokens' : refused && !content.length ? 'refusal' : 'end_turn'
  const usage = reply.usageMetadata ?? {}
  const cached = usage.cachedContentTokenCount ?? 0
  return {
    id: `msg_${randomUUID()}`, type: 'message', role: 'assistant', model, content, stop_reason: stop, stop_sequence: null,
    usage: {
      input_tokens: (usage.promptTokenCount ?? 0) - cached, cache_read_input_tokens: cached, cache_creation_input_tokens: 0,
      output_tokens: (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0)
    }
  } as unknown as Anthropic.Beta.BetaMessage
}

interface GoogleError { error?: { code?: number; message?: string; status?: string; details?: { reason?: string; retryDelay?: string }[] } }

/** Shaped like Claude's errors, so the queue holds on a bad key and the messages stay the same. */
function apiError(status: number, body: GoogleError, headers: Headers): Error {
  const details = body.error?.details ?? []
  const badKey = details.some((d) => d.reason === 'API_KEY_INVALID') || /api key not valid/i.test(body.error?.message ?? '')
  const message = body.error?.message ?? `HTTP ${status}`
  return Anthropic.APIError.generate(badKey ? 401 : status, body, message, headers)
}

const retryDelay = (body: GoogleError): number | null => {
  const delay = body.error?.details?.find((d) => d.retryDelay)?.retryDelay
  const seconds = delay ? Number.parseFloat(delay) : NaN
  return Number.isFinite(seconds) ? seconds * 1000 : null
}

const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason)
  const timer = setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, { once: true })
})

export class GeminiClient {
  constructor(private key: string, private fetcher: typeof fetch = fetch) {}

  private async call(path: string, body?: unknown, signal?: AbortSignal): Promise<unknown> {
    for (let attempt = 1; ; attempt++) {
      let res: Response
      try {
        res = await this.fetcher(`${BASE}/v1beta/${path}`, {
          method: body ? 'POST' : 'GET',
          headers: { 'x-goog-api-key': this.key, ...(body ? { 'content-type': 'application/json' } : {}) },
          ...(body ? { body: JSON.stringify(body) } : {}),
          signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(600_000)]) : AbortSignal.timeout(600_000)
        })
      } catch (err) {
        if (signal?.aborted) throw err
        if (attempt < 3) { await pause(2000 * attempt, signal); continue }
        throw new Anthropic.APIConnectionError({ message: 'Could not reach Gemini.', cause: err instanceof Error ? err : undefined })
      }
      if (res.ok) return res.json()
      const error = (await res.json().catch(() => ({}))) as GoogleError
      const wait = res.status === 429 ? retryDelay(error) : null
      // A wait of minutes means the day's quota is used up, not the minute's.
      if (res.status === 429 && attempt < RATE_TRIES && (wait ?? 30_000) <= RATE_WAIT_MS) {
        await pause((wait ?? 30_000) + 1000, signal)
        continue
      }
      if (res.status >= 500 && attempt < 3) { await pause(3000 * attempt, signal); continue }
      throw apiError(res.status, error, res.headers)
    }
  }

  private async generate(params: Params, signal?: AbortSignal): Promise<Anthropic.Beta.BetaMessage> {
    const path = `models/${encodeURIComponent(params.model)}:generateContent`
    try {
      return toMessage(params.model, (await this.call(path, toRequest(params), signal)) as Reply)
    } catch (err) {
      // Some JSON Schemas are too much for Gemini's own schema reader.
      if (!(err instanceof Anthropic.BadRequestError) || !params.output_config?.format) throw err
      return toMessage(params.model, (await this.call(path, toRequest(params, true), signal)) as Reply)
    }
  }

  private stream = (params: Params, options?: { signal?: AbortSignal }) => ({ finalMessage: () => this.generate(params, options?.signal) })

  readonly messages = { stream: this.stream }
  readonly beta = { messages: { stream: this.stream } }
  readonly models = {
    retrieve: async (model: string) => {
      const found = (await this.call(`models/${encodeURIComponent(model)}`)) as { displayName?: string }
      return { id: model, display_name: found.displayName ?? model }
    }
  }
}

/** Used where the app expects Claude's client; only the calls above are made on it. */
export const geminiClient = (key: string): Anthropic => new GeminiClient(key) as unknown as Anthropic
