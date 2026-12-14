import { describe, expect, it } from 'vitest'
import {
  LANGUAGE_PRESETS,
  SOURCE_LANGUAGE_OPTIONS,
  TARGET_LANGUAGES,
  getTargetLanguage,
  isSourceLanguage,
  sourceIsRtl,
  sourceLanguageName,
  sourceUsesNoSpaces,
} from '@/lib/transcripts/languages'
import { parseTranscribeForm, parseTranslateRequest } from '@/lib/transcripts/request'
import { readNdjson } from '@/lib/transcripts/stream'

function form(fields: Record<string, string | File>) {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.append(key, value)
  return data
}
const audio = new File(['bytes'], 'clip.mp3', { type: 'audio/mpeg' })

describe('parseTranscribeForm', () => {
  it('accepts a file with options, and treats auto as no language hint', () => {
    const parsed = parseTranscribeForm(form({ file: audio, languageCode: 'auto', diarize: 'true', noVerbatim: 'false' }))
    expect(parsed.ok && parsed.value).toMatchObject({ diarize: true, noVerbatim: false })
    expect(parsed.ok && 'languageCode' in parsed.value).toBe(false)
  })

  it('passes a language hint and a URL through', () => {
    const parsed = parseTranscribeForm(form({ sourceUrl: ' https://x.test/a.mp4 ', languageCode: 'dan' }))
    expect(parsed.ok && parsed.value).toMatchObject({ sourceUrl: 'https://x.test/a.mp4', languageCode: 'dan' })
  })

  it.each([
    ['neither source', {}, 'Provide an audio'],
    ['an empty file', { file: new File([], 'x.mp3') }, 'Provide an audio'],
    ['both sources', { file: audio, sourceUrl: 'https://x.test/a.mp4' }, 'not both'],
    ['a malformed URL', { sourceUrl: 'not a url' }, 'not valid'],
    ['a non-web URL', { sourceUrl: 'file:///etc/passwd' }, 'http or https'],
  ])('rejects %s', (_name, fields, message) => {
    const parsed = parseTranscribeForm(form(fields as Record<string, string | File>))
    expect(parsed.ok).toBe(false)
    expect(!parsed.ok && parsed.error).toContain(message)
  })

  it('rejects a file over the upload limit', () => {
    const huge = new File(['x'], 'big.mp4')
    Object.defineProperty(huge, 'size', { value: 2 * 1024 * 1024 * 1024 })
    // A stub, because a real FormData may copy the File and lose the faked size.
    const stub = { get: (key: string) => (key === 'file' ? huge : null) } as unknown as FormData
    const parsed = parseTranscribeForm(stub)
    expect(!parsed.ok && parsed.error).toContain('1 GB')
  })
})

describe('parseTranslateRequest', () => {
  const valid = {
    model: 'openai/gpt-6-luna',
    sourceLanguage: 'eng',
    targets: ['da', 'ja'],
    notes: ' keep names ',
    segments: [{ id: 1, start: 0, end: 1, text: 'Hello', speaker: 'speaker_0' }],
  }

  it('resolves target codes to languages and trims notes', () => {
    const parsed = parseTranslateRequest(valid)
    expect(parsed.ok && parsed.value.targets.map((t) => t.name)).toEqual(['Danish', 'Japanese'])
    expect(parsed.ok && parsed.value.notes).toBe('keep names')
  })

  it('removes duplicate targets', () => {
    const parsed = parseTranslateRequest({ ...valid, targets: ['da', 'da'] })
    expect(parsed.ok && parsed.value.targets).toHaveLength(1)
  })

  it.each([
    ['no body', null],
    ['no model', { ...valid, model: ' ' }],
    ['no source language', { ...valid, sourceLanguage: '' }],
    ['no segments', { ...valid, segments: [] }],
    ['a malformed segment', { ...valid, segments: [{ id: 1, text: 'x' }] }],
    ['a blank segment', { ...valid, segments: [{ id: 1, start: 0, end: 1, text: ' ' }] }],
    ['duplicate segment ids', { ...valid, segments: [valid.segments[0], valid.segments[0]] }],
    ['no targets', { ...valid, targets: [] }],
    ['an unknown target', { ...valid, targets: ['tlh'] }],
    ['overlong notes', { ...valid, notes: 'x'.repeat(2001) }],
  ])('rejects %s', (_name, body) => {
    expect(parseTranslateRequest(body).ok).toBe(false)
  })
})

describe('languages', () => {
  it('has unique codes and a brief for every language', () => {
    expect(new Set(TARGET_LANGUAGES.map((l) => l.code)).size).toBe(TARGET_LANGUAGES.length)
    for (const language of TARGET_LANGUAGES) expect(language.brief.length).toBeGreaterThan(20)
  })

  it('only offers presets made of real languages', () => {
    for (const preset of LANGUAGE_PRESETS) {
      for (const code of preset.codes) expect(getTargetLanguage(code), code).toBeDefined()
    }
  })

  it('matches both regional variants against the source language', () => {
    expect(isSourceLanguage(getTargetLanguage('es-ES')!, 'spa')).toBe(true)
    expect(isSourceLanguage(getTargetLanguage('es-419')!, 'SPA')).toBe(true)
    expect(isSourceLanguage(getTargetLanguage('zh-Hans')!, 'cmn')).toBe(true)
    expect(isSourceLanguage(getTargetLanguage('da')!, 'spa')).toBe(false)
    expect(isSourceLanguage(getTargetLanguage('da')!, null)).toBe(false)
  })

  it('names source languages, falling back to the raw code', () => {
    expect(sourceLanguageName('spa')).toBe('Spanish')
    expect(sourceLanguageName('xho')).toBe('xho')
  })

  it('lists each spoken language once', () => {
    const codes = SOURCE_LANGUAGE_OPTIONS.map((o) => o.code)
    expect(new Set(codes).size).toBe(codes.length)
    expect(SOURCE_LANGUAGE_OPTIONS.find((o) => o.code === 'por')?.name).toBe('Portuguese')
  })

  it('knows which source languages are written right to left', () => {
    expect(sourceIsRtl('ara')).toBe(true)
    expect(sourceIsRtl('urd')).toBe(true)
    expect(sourceIsRtl('eng')).toBe(false)
  })

  it('knows which source languages are written without spaces', () => {
    expect(sourceUsesNoSpaces('jpn')).toBe(true)
    expect(sourceUsesNoSpaces('yue')).toBe(true)
    expect(sourceUsesNoSpaces('eng')).toBe(false)
  })
})

describe('readNdjson', () => {
  it('reassembles events split across chunks and multi-byte characters', async () => {
    const bytes = new TextEncoder().encode('{"a":"日本語"}\n{"b":2}\n{"c":3}')
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 8))
        controller.enqueue(bytes.slice(8, 22))
        controller.enqueue(bytes.slice(22))
        controller.close()
      },
    })
    const events: unknown[] = []
    await readNdjson(new Response(stream), (e) => events.push(e))
    expect(events).toEqual([{ a: '日本語' }, { b: 2 }, { c: 3 }])
  })
})
