import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { completeChat } from '@/lib/openrouter/chat'

const params = {
  apiKey: 'key',
  model: 'some/model',
  system: 'sys',
  user: 'usr',
  temperature: 0.2,
  schema: { name: 'out', schema: { type: 'object' } },
}

const reply = (content: unknown, extra: Record<string, unknown> = {}) =>
  new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop', ...extra }] }))

describe('completeChat', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  async function settle<T>(promise: Promise<T>) {
    const outcome = promise.then(
      (value) => ({ value }),
      (error: Error) => ({ error })
    )
    await vi.runAllTimersAsync()
    return outcome as Promise<{ value?: T; error?: Error }>
  }

  it('sends the model, messages and JSON schema', async () => {
    fetchMock.mockResolvedValueOnce(reply('{"ok":true}'))
    expect((await settle(completeChat(params))).value).toBe('{"ok":true}')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toContain('/chat/completions')
    const body = JSON.parse(init.body)
    expect(body.model).toBe('some/model')
    expect(body.messages.map((m: { role: string }) => m.role)).toEqual(['system', 'user'])
    expect(body.response_format.json_schema.name).toBe('out')
  })

  it('retries rate limits and server errors, then succeeds', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('slow down', { status: 429, headers: { 'retry-after': '2' } }))
      .mockResolvedValueOnce(new Response('oops', { status: 503 }))
      .mockResolvedValueOnce(reply('done'))
    expect((await settle(completeChat(params))).value).toBe('done')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('gives up after repeated failures and reports the last error', async () => {
    fetchMock.mockImplementation(async () => new Response('nope', { status: 500 }))
    const { error } = await settle(completeChat(params))
    expect(error?.message).toContain('500')
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('does not retry errors that would fail again', async () => {
    fetchMock.mockResolvedValueOnce(new Response('insufficient credits', { status: 402 }))
    const { error } = await settle(completeChat(params))
    expect(error?.message).toContain('402')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('reports the readable reason from an error body', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'User not found.', code: 401 } }), { status: 401 })
    )
    const { error } = await settle(completeChat(params))
    expect(error?.message).toBe('OpenRouter returned 401: User not found.')
  })

  it('notices a schema rejection that only the upstream provider explains', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { message: 'Provider returned error', metadata: { raw: 'response_format not allowed' } },
          }),
          { status: 400 }
        )
      )
      .mockResolvedValueOnce(reply('plain'))
    expect((await settle(completeChat(params))).value).toBe('plain')
  })

  it('falls back to no schema for a model that rejects structured output', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('response_format is not supported', { status: 400 }))
      .mockResolvedValueOnce(reply('plain'))
    expect((await settle(completeChat(params))).value).toBe('plain')
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).response_format).toBeUndefined()
  })

  it('treats a cut-off reply as an error, since partial JSON cannot be trusted', async () => {
    fetchMock.mockResolvedValueOnce(reply('{"partial":', { finish_reason: 'length' }))
    const { error } = await settle(completeChat(params))
    expect(error?.message).toContain('ran out of output tokens')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('surfaces an error reported inside a 200 response', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: 'bad model', code: 400 } })))
    expect((await settle(completeChat(params))).error?.message).toContain('bad model')
  })

  it('retries an empty reply', async () => {
    fetchMock.mockResolvedValueOnce(reply('')).mockResolvedValueOnce(reply('ok'))
    expect((await settle(completeChat(params))).value).toBe('ok')
  })

  it('stops immediately when aborted during a backoff', async () => {
    const controller = new AbortController()
    fetchMock.mockResolvedValue(new Response('busy', { status: 429, headers: { 'retry-after': '30' } }))
    const pending = completeChat({ ...params, signal: controller.signal }).catch((e: Error) => e)
    await vi.advanceTimersByTimeAsync(10)
    controller.abort()
    const error = (await pending) as Error
    expect(error.name).toBe('AbortError')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
