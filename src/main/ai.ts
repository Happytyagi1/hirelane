import Anthropic from '@anthropic-ai/sdk'
import { geminiClient } from './gemini'

/** Claude or Gemini, chosen by the model in Settings. */
export type Provider = 'claude' | 'gemini'

export const providerOf = (model: string): Provider => (model.startsWith('gemini-') ? 'gemini' : 'claude')
export const providerName = (model: string): string => (providerOf(model) === 'gemini' ? 'Gemini' : 'Claude')
export const keyName = (model: string): 'apiKey' | 'geminiKey' => (providerOf(model) === 'gemini' ? 'geminiKey' : 'apiKey')

/** A client for the model's provider. Gemini is reached through the same calls as Claude. */
export const aiClient = (model: string, key: string, maxRetries = 2): Anthropic =>
  providerOf(model) === 'gemini' ? geminiClient(key) : new Anthropic({ apiKey: key, maxRetries })
