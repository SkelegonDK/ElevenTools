import { describe, expect, it } from 'vitest'
import {
  buildSegments,
  segmentsFromTranscription,
  type TranscriptToken,
} from '@/lib/transcripts/segments'

/** Builds word + spacing tokens, as Scribe returns them, at 0.3s per word. */
function words(sentence: string, from = 0, speakerId?: string): TranscriptToken[] {
  const tokens: TranscriptToken[] = []
  sentence.split(' ').forEach((text, index, all) => {
    const start = from + index * 0.3
    tokens.push({ text, type: 'word', start, end: start + 0.28, speakerId })
    if (index < all.length - 1) {
      tokens.push({ text: ' ', type: 'spacing', start: start + 0.28, end: start + 0.3, speakerId })
    }
  })
  return tokens
}

describe('buildSegments', () => {
  it('rebuilds text from words and spacing, with the first and last word timing', () => {
    const segments = buildSegments(words('Hello there my friend'))
    expect(segments).toHaveLength(1)
    expect(segments[0]).toMatchObject({ id: 1, start: 0, text: 'Hello there my friend' })
    expect(segments[0].end).toBeCloseTo(1.18)
  })

  it('breaks at the end of a sentence', () => {
    const segments = buildSegments(words('This is the first sentence. And here comes another one'))
    expect(segments.map((s) => s.text)).toEqual([
      'This is the first sentence.',
      'And here comes another one',
    ])
  })

  it('keeps a short sentence or abbreviation with what follows', () => {
    const segments = buildSegments(words('Dr. Smith is here today'))
    expect(segments.map((s) => s.text)).toEqual(['Dr. Smith is here today'])
  })

  it('breaks when the speaker changes, even mid-sentence', () => {
    const segments = buildSegments([
      ...words('So I was thinking', 0, 'speaker_0'),
      ...words('about what exactly', 1.3, 'speaker_1'),
    ])
    expect(segments.map((s) => [s.speaker, s.text])).toEqual([
      ['speaker_0', 'So I was thinking'],
      ['speaker_1', 'about what exactly'],
    ])
  })

  it('breaks on a long pause', () => {
    const segments = buildSegments([...words('before the pause'), ...words('after the pause', 5)])
    expect(segments.map((s) => s.text)).toEqual(['before the pause', 'after the pause'])
    expect(segments[1].start).toBe(5)
  })

  it('never lets a segment run past the subtitle length limits', () => {
    const long = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ')
    const segments = buildSegments(words(long))
    expect(segments.length).toBeGreaterThan(1)
    for (const segment of segments) {
      expect(segment.text.length).toBeLessThanOrEqual(84)
      expect(segment.end - segment.start).toBeLessThanOrEqual(7)
    }
    expect(segments.map((s) => s.text).join(' ')).toBe(long)
  })

  it('handles languages with no spacing tokens', () => {
    const tokens: TranscriptToken[] = ['今日は', 'いい', '天気', 'ですね。', '散歩', 'しましょう'].map(
      (text, i) => ({ text, type: 'word', start: i * 0.3, end: i * 0.3 + 0.25 })
    )
    expect(buildSegments(tokens).map((s) => s.text)).toEqual(['今日はいい天気ですね。', '散歩しましょう'])
  })

  it('numbers segments sequentially and survives missing timings', () => {
    const segments = buildSegments([
      { text: 'First segment is here.', type: 'word', start: 1, end: 2 },
      { text: 'untimed', type: 'word' },
    ])
    expect(segments.map((s) => s.id)).toEqual([1, 2])
    expect(segments[1]).toMatchObject({ start: 2, end: 2, text: 'untimed' })
  })
})

describe('segmentsFromTranscription', () => {
  it('keeps text that came back without usable tokens', () => {
    expect(segmentsFromTranscription({ tokens: [], text: ' Hello ', durationSecs: 3 })).toEqual([
      { id: 1, start: 0, end: 3, text: 'Hello' },
    ])
  })

  it('returns nothing for silence', () => {
    expect(segmentsFromTranscription({ tokens: [], text: ' ', durationSecs: 3 })).toEqual([])
  })
})
