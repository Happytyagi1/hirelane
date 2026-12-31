import Anthropic from '@anthropic-ai/sdk'
import { z } from 'zod'

/**
 * The one place that talks to Claude for single-shot structured calls.
 * Documents and email use this interface, so tests can pass a fake.
 */
export interface Claude {
  /** One structured call: returns a value that satisfies `schema`, or throws. */
  json<T>(args: {
    system: string
    prompt: string
    schema: z.ZodType<T>
    effort?: 'low' | 'medium' | 'high'
  }): Promise<T>
}

/** USD per million tokens. Cache writes cost 1.25x input. */
const PRICES: Record<string, { input: number; output: number; cacheRead: number }> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 }
}

/** Gemini is counted as free: its free tier costs nothing, and a paid key is billed by Google. */
export function costOf(model: string, usage: Anthropic.Usage): number {
  if (model.startsWith('gemini-')) return 0
  const p = PRICES[model] ?? PRICES['claude-opus-5-5']!
  return (
    usage.input_tokens * p.input +
    (usage.cache_creation_input_tokens ?? 0) * p.input * 1.25 +
    (usage.cache_read_input_tokens ?? 0) * p.cacheRead +
    usage.output_tokens * p.output
  ) / 1e6
}

/** Turn SDK errors into one sentence a person can act on. */
export function explainClaudeError(err: unknown, who = 'Claude'): string {
  if (err instanceof Anthropic.AuthenticationError) return `${who} rejected the API key. Check it in Settings.`
  if (err instanceof Anthropic.PermissionDeniedError) return 'This API key is not allowed to use the selected model.'
  if (err instanceof Anthropic.RateLimitError) {
    return who === 'Gemini'
      ? "Gemini's free limit is used up for now. It resets at midnight Pacific time, or choose a Claude model in Settings."
      : 'Claude rate limit reached. Wait a minute and retry.'
  }
  if (err instanceof Anthropic.APIConnectionError) return `Could not reach ${who}. Check your internet connection.`
  if (err instanceof Anthropic.APIError) return `${who} returned an error: ${err.message}`
  return err instanceof Error ? err.message : String(err)
}

export function createClaude(client: Anthropic, model: string, onCost?: (usd: number) => void): Claude {
  return {
    async json({ system, prompt, schema, effort = 'medium' }) {
      const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>
      delete jsonSchema['$schema']
      const message = await client.messages
        .stream({
          model,
          max_tokens: 32000,
          system,
          output_config: { effort, format: { type: 'json_schema', schema: jsonSchema } },
          messages: [{ role: 'user', content: prompt }]
        })
        .finalMessage()
      onCost?.(costOf(model, message.usage))
      if (message.stop_reason === 'refusal') throw new Error('Claude declined this request.')
      if (message.stop_reason === 'max_tokens') throw new Error('Claude ran out of space for its answer.')
      const text = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('')
      return schema.parse(JSON.parse(text))
    }
  }
}
