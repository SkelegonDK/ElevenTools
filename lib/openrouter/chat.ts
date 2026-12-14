/**
 * A chat completion for agents: JSON-schema replies when the model supports
 * them, retries for transient failures, and an error when a reply is cut off.
 */

const CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions'
const MAX_ATTEMPTS = 4
const REQUEST_TIMEOUT_MS = 180_000
/** Generous because reasoning models spend completion tokens on thinking too. */
const MAX_TOKENS = 16_000
const MAX_RETRY_WAIT_MS = 30_000
const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504])

export interface ChatParams {
  apiKey: string
  model: string
  system: string
  user: string
  temperature: number
  schema?: { name: string; schema: Record<string, unknown> }
  signal?: AbortSignal
}

class RetryableChatError extends Error {
  constructor(
    message: string,
    readonly retryAfterMs?: number
  ) {
    super(message)
  }
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    if (signal?.aborted) onAbort()
    else signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Pulls the readable part out of an error body, including the upstream provider's reason. */
function describeError(body: string): string {
  try {
    const { message, metadata } = JSON.parse(body).error
    if (typeof message === 'string') {
      return (metadata?.raw ? `${message} ${metadata.raw}` : message).slice(0, 500)
    }
  } catch {
    // Not JSON: fall through to the raw text.
  }
  return body.slice(0, 500)
}

async function attemptChat(params: ChatParams, useSchema: boolean): Promise<string> {
  const { apiKey, model, system, user, temperature, schema, signal } = params
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)

  let response: Response
  try {
    response = await fetch(CHAT_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        temperature,
        max_tokens: MAX_TOKENS,
        ...(useSchema && schema
          ? {
              response_format: {
                type: 'json_schema',
                json_schema: { name: schema.name, strict: true, schema: schema.schema },
              },
            }
          : {}),
      }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new RetryableChatError(
      `Could not reach OpenRouter: ${error instanceof Error ? error.message : 'network error'}`
    )
  }

  if (!response.ok) {
    const message = `OpenRouter returned ${response.status}: ${describeError(await response.text().catch(() => ''))}`
    if (RETRYABLE_STATUS.has(response.status)) {
      const seconds = Number(response.headers.get('retry-after'))
      throw new RetryableChatError(message, Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined)
    }
    throw new Error(message)
  }

  const data = await response.json()
  // OpenRouter can report upstream failures inside a 200 response.
  if (data?.error) {
    const message = `Model error: ${data.error.message ?? 'unknown error'}`
    if (RETRYABLE_STATUS.has(Number(data.error.code))) throw new RetryableChatError(message)
    throw new Error(message)
  }

  const choice = data?.choices?.[0]
  if (choice?.error) throw new RetryableChatError(`Model error: ${choice.error.message ?? 'unknown error'}`)
  if (choice?.finish_reason === 'length') {
    throw new Error('The model ran out of output tokens before finishing its reply.')
  }
  const content = choice?.message?.content
  if (typeof content !== 'string' || !content.trim()) {
    throw new RetryableChatError('The model returned an empty reply.')
  }
  return content
}

export async function completeChat(params: ChatParams): Promise<string> {
  let useSchema = !!params.schema
  for (let attempt = 1; ; attempt++) {
    try {
      return await attemptChat(params, useSchema)
    } catch (error) {
      if (params.signal?.aborted) throw error

      // Not every model takes response_format. Replies are validated either way,
      // so fall back to asking through the prompt alone.
      if (
        useSchema &&
        error instanceof Error &&
        /returned 400/.test(error.message) &&
        /response_format|json_schema|structured/i.test(error.message)
      ) {
        useSchema = false
        continue
      }

      if (!(error instanceof RetryableChatError) || attempt >= MAX_ATTEMPTS) throw error
      const backoff = 1000 * 2 ** (attempt - 1)
      await abortableSleep(Math.min(error.retryAfterMs ?? backoff, MAX_RETRY_WAIT_MS), params.signal)
    }
  }
}
