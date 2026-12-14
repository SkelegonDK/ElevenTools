import { describe, expect, it } from 'vitest'
import { renderSrt, renderText, renderVtt, speakerLabels } from '@/lib/transcripts/formats'

const segments = [
  { start: 0.5, end: 2.25, text: 'Hello there.', speaker: 'speaker_0' },
  { start: 2.3, end: 4, text: 'How are you?', speaker: 'speaker_0' },
  { start: 4.1, end: 3725.999, text: 'Fine & <well>.', speaker: 'speaker_1' },
]
const oneSpeaker = segments.map((s) => ({ ...s, speaker: 'speaker_0' }))

describe('renderText', () => {
  it('joins into paragraphs with no timestamps by default', () => {
    expect(renderText(segments, { timeline: false, showSpeakers: false })).toBe(
      'Hello there. How are you?\n\nFine & <well>.'
    )
  })

  it('starts a new paragraph after a long silence', () => {
    const text = renderText(
      [
        { start: 0, end: 1, text: 'One.' },
        { start: 3.5, end: 4, text: 'Two.' },
      ],
      { timeline: false, showSpeakers: false }
    )
    expect(text).toBe('One.\n\nTwo.')
  })

  it('joins without spaces for languages written without them', () => {
    const text = renderText(
      [
        { start: 0, end: 1, text: 'こんにちは。' },
        { start: 1, end: 2, text: '元気です。' },
      ],
      { timeline: false, showSpeakers: false, noSpaces: true }
    )
    expect(text).toBe('こんにちは。元気です。')
  })

  it('adds one timestamped line per segment when the timeline is on', () => {
    expect(renderText(segments, { timeline: true, showSpeakers: true }).split('\n')).toEqual([
      '[00:00:00 → 00:00:02] Speaker 1: Hello there.',
      '[00:00:02 → 00:00:04] Speaker 1: How are you?',
      '[00:00:04 → 01:02:05] Speaker 2: Fine & <well>.',
    ])
  })

  it('isolates timestamps in right-to-left text, so the times cannot display reversed', () => {
    const line = [{ start: 0, end: 1, text: 'مرحبا' }]
    expect(renderText(line, { timeline: true, showSpeakers: false, rtl: true })).toBe(
      '⁦[00:00:00 → 00:00:01]⁩ مرحبا'
    )
    expect(renderText(line, { timeline: true, showSpeakers: false })).toBe('[00:00:00 → 00:00:01] مرحبا')
  })

  it('labels speakers only when there is more than one', () => {
    expect(renderText(oneSpeaker, { timeline: false, showSpeakers: true })).not.toContain('Speaker')
    expect(renderText(segments, { timeline: false, showSpeakers: true })).toBe(
      'Speaker 1: Hello there. How are you?\n\nSpeaker 2: Fine & <well>.'
    )
  })
})

describe('speakerLabels', () => {
  it('numbers speakers by first appearance, whatever their ids', () => {
    const labels = speakerLabels([
      { start: 0, end: 1, text: 'a', speaker: 'speaker_7' },
      { start: 1, end: 2, text: 'b', speaker: 'speaker_2' },
    ])
    expect(labels.get('speaker_7')).toBe('Speaker 1')
    expect(labels.get('speaker_2')).toBe('Speaker 2')
  })
})

describe('renderSrt', () => {
  it('writes numbered cues with comma milliseconds', () => {
    expect(renderSrt(oneSpeaker.slice(0, 2), { showSpeakers: true })).toBe(
      '1\n00:00:00,500 --> 00:00:02,250\nHello there.\n\n2\n00:00:02,300 --> 00:00:04,000\nHow are you?\n'
    )
  })

  it('carries rounding up through the seconds', () => {
    const srt = renderSrt([{ start: 59.9996, end: 3599.9999, text: 'x' }], { showSpeakers: false })
    expect(srt).toContain('00:01:00,000 --> 01:00:00,000')
  })

  it('prefixes speakers when there are several', () => {
    expect(renderSrt(segments, { showSpeakers: true })).toContain('[Speaker 2] Fine & <well>.')
  })
})

describe('renderVtt', () => {
  it('writes the header and dot milliseconds, and escapes markup', () => {
    const vtt = renderVtt(segments, { showSpeakers: false })
    expect(vtt.startsWith('WEBVTT\n\n00:00:00.500 --> 00:00:02.250\nHello there.\n')).toBe(true)
    expect(vtt).toContain('Fine &amp; &lt;well&gt;.')
  })

  it('marks speakers with voice tags', () => {
    expect(renderVtt(segments, { showSpeakers: true })).toContain('<v Speaker 2>Fine')
  })
})
