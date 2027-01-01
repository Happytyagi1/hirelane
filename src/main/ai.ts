import Anthropic from '@anthropic-ai/sdk'

/** The Claude client for the API key in Settings. */
export const aiClient = (key: string, maxRetries = 2): Anthropic => new Anthropic({ apiKey: key, maxRetries })
