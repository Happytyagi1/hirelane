import Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it, vi } from 'vitest'
import { GeminiClient, toMessage, toRequest } from '../src/main/gemini'
import { explainClaudeError } from '../src/main/claude'

const reply = (parts: Record<string, unknown>[], finishReason = 'STOP') => ({
  candidates: [{ content: { role: 'model', parts }, finishReason }],
  usageMetadata: { promptTokenCount: 120, cachedContentTokenCount: 20, candidatesTokenCount: 7, thoughtsTokenCount: 3 }
})
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
const fail = (status: number, error: unknown) => new Response(JSON.stringify({ error }), { status })

describe('Gemini requests', () => {
  it('turns a conversation with tools, results and pictures into Gemini parts', () => {
    const request = toRequest({
      model: 'gemini-3.8-flash', max_tokens: 100_000,
      system: [{ text: 'Fill forms.' }],
      tools: [{ name: 'click', description: 'Click', input_schema: { type: 'object', properties: { ref: { type: 'string' } } } }],
      messages: [
        { role: 'user', content: [{ type: 'text', text: 'Apply' }, { type: 'text', text: 'Page' }] },
        { role: 'assistant', content: [{ type: 'tool_use', id: 'a1', name: 'click', input: { ref: 'f0e1' }, signature: 'sig' }, { type: 'tool_use', id: 'a2', name: 'screenshot', input: {} }] },
        { role: 'user', content: [
          { type: 'tool_result', tool_use_id: 'a1', content: 'Element is gone', is_error: true },
          { type: 'tool_result', tool_use_id: 'a2', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAA' } }] }
        ] }
      ]
    }) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(request.systemInstruction).toEqual({ parts: [{ text: 'Fill forms.' }] })
    expect(request.tools[0].functionDeclarations[0]).toMatchObject({ name: 'click', parametersJsonSchema: { type: 'object' } })
    expect(request.generationConfig.maxOutputTokens).toBe(64_000)
    expect(request.contents[0]).toEqual({ role: 'user', parts: [{ text: 'Apply' }, { text: 'Page' }] })
    // The signature goes back where it came from, or Gemini refuses the next request.
    expect(request.contents[1].parts[0]).toEqual({ functionCall: { id: 'a1', name: 'click', args: { ref: 'f0e1' } }, thoughtSignature: 'sig' })
    expect(request.contents[2].parts[0].functionResponse).toEqual({ id: 'a1', name: 'click', response: { error: 'Element is gone' } })
    expect(request.contents[2].parts[1].functionResponse).toMatchObject({ name: 'screenshot', parts: [{ inlineData: { mimeType: 'image/jpeg', data: 'AAA' } }] })
  })

  it('asks for JSON by schema, and in words when the schema is refused', () => {
    const params = { model: 'g', max_tokens: 10, system: 'S', messages: [{ role: 'user' as const, content: 'Hi' }], output_config: { format: { type: 'json_schema', schema: { type: 'object' } } } }
    expect((toRequest(params) as any).generationConfig).toEqual({ maxOutputTokens: 10, responseMimeType: 'application/json', responseJsonSchema: { type: 'object' } }) // eslint-disable-line @typescript-eslint/no-explicit-any
    const plain = toRequest(params, true) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(plain.generationConfig.responseJsonSchema).toBeUndefined()
    expect(plain.systemInstruction.parts[0].text).toMatch(/JSON Schema:\n\{"type":"object"\}/)
  })
})

describe('Gemini replies', () => {
  it('become tool calls with their signatures, skipping thoughts', () => {
    const message = toMessage('gemini-3.8-flash', reply([
      { text: 'thinking', thought: true }, { text: 'Clicking Apply.' },
      { functionCall: { name: 'click', args: { ref: 'f0e2' } }, thoughtSignature: 'sig1' }
    ]))
    expect(message.stop_reason).toBe('tool_use')
    expect(message.content.map((b) => b.type)).toEqual(['text', 'tool_use'])
    expect(message.content[1]).toMatchObject({ name: 'click', input: { ref: 'f0e2' }, signature: 'sig1' })
    expect((message.content[1] as { id: string }).id).toMatch(/^call_/)
    expect(message.usage).toMatchObject({ input_tokens: 100, cache_read_input_tokens: 20, output_tokens: 10 })
  })

  it('report a cut-off answer and a refusal', () => {
    expect(toMessage('g', reply([{ text: '{"a"' }], 'MAX_TOKENS')).stop_reason).toBe('max_tokens')
    expect(toMessage('g', { promptFeedback: { blockReason: 'SAFETY' } }).stop_reason).toBe('refusal')
    expect(toMessage('g', reply([], 'SAFETY')).stop_reason).toBe('refusal')
  })
})

describe('Gemini client', () => {
  const params = { model: 'gemini-3.8-flash', max_tokens: 10, messages: [{ role: 'user' as const, content: 'Hi' }] }

  it('sends the key in a header and answers like Claude', async () => {
    const fetcher = vi.fn(async () => ok(reply([{ text: 'Hello' }])))
    const message = await new GeminiClient('key-1', fetcher).beta.messages.stream(params).finalMessage()
    expect(message.content[0]).toMatchObject({ type: 'text', text: 'Hello' })
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toMatch(/\/v1beta\/models\/gemini-3\.8-flash:generateContent$/)
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('key-1')
    expect(url).not.toContain('key-1')
  })

  it('waits out a per-minute limit, but not a used-up day', async () => {
    vi.useFakeTimers()
    try {
      const minute = fail(429, { code: 429, status: 'RESOURCE_EXHAUSTED', details: [{ retryDelay: '2s' }] })
      const fetcher = vi.fn().mockResolvedValueOnce(minute).mockResolvedValueOnce(ok(reply([{ text: 'Done' }])))
      const pending = new GeminiClient('k', fetcher).messages.stream(params).finalMessage()
      await vi.advanceTimersByTimeAsync(3500)
      expect((await pending).content[0]).toMatchObject({ text: 'Done' })

      const day = vi.fn(async () => fail(429, { code: 429, status: 'RESOURCE_EXHAUSTED', details: [{ retryDelay: '40000s' }] }))
      const err = await new GeminiClient('k', day).messages.stream(params).finalMessage().catch((e) => e)
      expect(err).toBeInstanceOf(Anthropic.RateLimitError)
      expect(day).toHaveBeenCalledTimes(1)
      expect(explainClaudeError(err, 'Gemini')).toMatch(/free limit is used up/)
    } finally {
      vi.useRealTimers()
    }
  })

  it('treats a bad key as a rejected key, so the queue holds', async () => {
    const fetcher = vi.fn(async () => fail(400, { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] }))
    const err = await new GeminiClient('bad', fetcher).messages.stream(params).finalMessage().catch((e) => e)
    expect(err).toBeInstanceOf(Anthropic.AuthenticationError)
    expect(explainClaudeError(err, 'Gemini')).toBe('Gemini rejected the API key. Check it in Settings.')
  })

  it('retries a JSON request without the schema when Gemini refuses the schema', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(fail(400, { code: 400, message: 'Invalid JSON payload', status: 'INVALID_ARGUMENT' }))
      .mockResolvedValueOnce(ok(reply([{ text: '{"a":1}' }])))
    const json = { ...params, output_config: { format: { type: 'json_schema', schema: { type: 'object' } } } }
    const message = await new GeminiClient('k', fetcher).messages.stream(json).finalMessage()
    expect(message.content[0]).toMatchObject({ text: '{"a":1}' })
    const second = JSON.parse((fetcher.mock.calls[1] as [string, RequestInit])[1].body as string)
    expect(second.generationConfig.responseJsonSchema).toBeUndefined()
  })

  it('reads the model name for the settings test', async () => {
    const fetcher = vi.fn(async () => ok({ name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash' }))
    expect(await new GeminiClient('k', fetcher).models.retrieve('gemini-3.8-flash')).toEqual({ id: 'gemini-3.8-flash', display_name: 'Gemini 3.8 Flash' })
  })
})
