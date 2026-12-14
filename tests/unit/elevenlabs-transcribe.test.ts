import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { transcribe } from '@/lib/elevenlabs/api'
import { buildSegments } from '@/lib/transcripts/segments'

/**
 * Runs the real SDK with only `fetch` stubbed, unlike elevenlabs-api.test.ts,
 * which fakes the SDK. That covers what a fake cannot: the request the SDK
 * actually sends and how it maps the wire format back to our fields.
 */

// The response shape documented at
// elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/batch/transcript-editing
const API_RESPONSE = {
  language_code: 'eng',
  language_probability: 0.9912,
  text: 'Hi, this is Jill.',
  words: [
    { text: 'Hi,', start: 0.12, end: 0.38, type: 'word', logprob: 0, speaker_id: 'speaker_0' },
    { text: ' ', start: 0.38, end: 0.41, type: 'spacing', logprob: 0, speaker_id: 'speaker_0' },
    { text: 'this', start: 0.41, end: 0.55, type: 'word', logprob: 0, speaker_id: 'speaker_0' },
    { text: ' ', start: 0.55, end: 0.6, type: 'spacing', logprob: 0, speaker_id: 'speaker_0' },
    { text: 'is', start: 0.6, end: 0.7, type: 'word', logprob: 0, speaker_id: 'speaker_0' },
    { text: ' ', start: 0.7, end: 0.75, type: 'spacing', logprob: 0, speaker_id: 'speaker_0' },
    { text: 'Jill.', start: 0.75, end: 1.1, type: 'word', logprob: 0, speaker_id: 'speaker_0' },
  ],
  transcription_id: 'Y2ZX8AxHUzTPCIualYiE',
  audio_duration_secs: 1.2,
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('transcribe', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => vi.unstubAllGlobals())

  /** The multipart body the SDK sent, as a real FormData. */
  async function sentForm(): Promise<FormData> {
    const [, init] = fetchMock.mock.calls[0]
    return new Response(init.body, { headers: init.headers as HeadersInit }).formData()
  }

  it('sends the file and options, and maps the response', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(API_RESPONSE))

    const result = await transcribe({
      apiKey: 'key',
      file: new File(['audio-bytes'], 'clip.mp3', { type: 'audio/mpeg' }),
      languageCode: 'eng',
      diarize: true,
      noVerbatim: true,
    })

    expect(String(fetchMock.mock.calls[0][0])).toContain('/v1/speech-to-text')
    const form = await sentForm()
    expect(form.get('model_id')).toBe('scribe_v2')
    expect(form.get('timestamps_granularity')).toBe('word')
    expect(form.get('diarize')).toBe('true')
    expect(form.get('tag_audio_events')).toBe('false')
    expect(form.get('language_code')).toBe('eng')
    expect(form.get('no_verbatim')).toBe('true')
    expect(form.get('source_url')).toBeNull()
    const file = form.get('file') as File
    expect(file.name).toBe('clip.mp3')
    expect(await file.text()).toBe('audio-bytes')

    expect(result).toMatchObject({
      languageCode: 'eng',
      languageProbability: 0.9912,
      durationSecs: 1.2,
      text: 'Hi, this is Jill.',
    })
    expect(result.tokens[0]).toEqual({
      text: 'Hi,',
      type: 'word',
      start: 0.12,
      end: 0.38,
      speakerId: 'speaker_0',
    })
    expect(buildSegments(result.tokens)).toEqual([
      { id: 1, start: 0.12, end: 1.1, text: 'Hi, this is Jill.', speaker: 'speaker_0' },
    ])
  })

  it('sends a URL instead of a file, and leaves optional fields out', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(API_RESPONSE))
    await transcribe({ apiKey: 'key', sourceUrl: 'https://x.test/a.mp4', diarize: false, noVerbatim: false })

    const form = await sentForm()
    expect(form.get('source_url')).toBe('https://x.test/a.mp4')
    expect(form.get('file')).toBeNull()
    expect(form.get('language_code')).toBeNull()
    expect(form.get('no_verbatim')).toBeNull()
    expect(form.get('diarize')).toBe('false')
  })

  it('reduces an API error to its readable message', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        { detail: { type: 'authentication_error', code: 'unauthorized', message: 'Invalid API key' } },
        401
      )
    )
    await expect(
      transcribe({ apiKey: 'bad', sourceUrl: 'https://x.test/a.mp4', diarize: false, noVerbatim: false })
    ).rejects.toThrow(/^ElevenLabs: Invalid API key$/)
  })

  it('does not retry, so a failed request cannot be billed twice', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ detail: 'overloaded' }, 503))
    await expect(
      transcribe({ apiKey: 'key', sourceUrl: 'https://x.test/a.mp4', diarize: false, noVerbatim: false })
    ).rejects.toThrow('overloaded')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
