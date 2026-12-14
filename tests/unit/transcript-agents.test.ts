import { describe, expect, it } from 'vitest'
import {
  makeBatches,
  PARALLEL_LANGUAGES,
  reviewerSystemPrompt,
  runTranslationAgents,
  translatorSystemPrompt,
  type AgentEvent,
  type AgentPorts,
  type CompletionRequest,
  type LanguageResult,
} from '@/lib/transcripts/agents'
import { getTargetLanguage, type TargetLanguage } from '@/lib/transcripts/languages'
import type { TranscriptSegment } from '@/lib/transcripts/segments'

const language = (code: string) => getTargetLanguage(code) as TargetLanguage

const segments: TranscriptSegment[] = [
  { id: 1, start: 0, end: 1, text: 'Hello there.' },
  { id: 2, start: 1, end: 2, text: 'It costs 40 dollars.' },
]

type Payload = {
  segments: Array<{ id: number; text?: string; source?: string; translation?: string }>
  context_before: Array<{ source: string; translation?: string }>
}

function isReview(request: CompletionRequest) {
  return request.schemaName === 'review'
}

function payload(request: CompletionRequest): Payload {
  return JSON.parse(request.user.split('\n\nYour previous reply')[0])
}

/** Translates every segment to "[target] source" and approves everything, unless overridden. */
function fakeLlm(
  overrides: {
    translate?: (request: CompletionRequest, call: number) => string
    review?: (request: CompletionRequest, call: number) => string
  } = {}
) {
  const calls: CompletionRequest[] = []
  let translateCalls = 0
  let reviewCalls = 0
  const ports: AgentPorts = {
    async complete(request) {
      calls.push(request)
      if (isReview(request)) {
        reviewCalls++
        return overrides.review?.(request, reviewCalls) ?? '{"issues":[]}'
      }
      translateCalls++
      return (
        overrides.translate?.(request, translateCalls) ??
        JSON.stringify({
          translations: payload(request).segments.map((s) => ({ id: s.id, text: `T:${s.text}` })),
        })
      )
    },
  }
  return { ports, calls }
}

async function run(ports: AgentPorts, targets = [language('da')], input = segments) {
  const events: AgentEvent[] = []
  await runTranslationAgents(
    { segments: input, sourceLanguage: 'eng', targets },
    ports,
    (event) => events.push(event)
  )
  const results = events.flatMap((e) => (e.type === 'language_done' ? [e.result] : []))
  return { events, results, result: results[0] as LanguageResult }
}

describe('translation and review', () => {
  it('keeps timing and marks segments passed when the review is clean', async () => {
    const { result } = await run(fakeLlm().ports)
    expect(result.status).toBe('verified')
    expect(result.counts).toEqual({ passed: 2, corrected: 0, flagged: 0, unchecked: 0 })
    expect(result.segments[1]).toMatchObject({
      id: 2,
      start: 1,
      end: 2,
      text: 'T:It costs 40 dollars.',
      check: 'passed',
    })
  })

  it('applies a correction and re-checks only that segment', async () => {
    const { ports, calls } = fakeLlm({
      review: (_request, call) =>
        call === 1
          ? JSON.stringify({
              issues: [
                { id: 2, category: 'accuracy', problem: 'Wrong amount.', correction: 'Det koster 40 dollars.' },
              ],
            })
          : '{"issues":[]}',
    })
    const { result } = await run(ports)

    expect(result.status).toBe('verified')
    expect(result.counts).toMatchObject({ passed: 1, corrected: 1 })
    expect(result.segments[1]).toMatchObject({
      text: 'Det koster 40 dollars.',
      check: 'corrected',
      issues: [{ category: 'accuracy', problem: 'Wrong amount.' }],
    })

    const reviews = calls.filter(isReview)
    expect(reviews).toHaveLength(2)
    expect(payload(reviews[1]).segments).toEqual([
      { id: 2, source: 'It costs 40 dollars.', translation: 'Det koster 40 dollars.' },
    ])
  })

  it('flags a segment instead of verifying it when review keeps finding issues', async () => {
    const { ports, calls } = fakeLlm({
      review: (_request, call) =>
        JSON.stringify({
          issues: [{ id: 1, category: 'register', problem: `Round ${call}.`, correction: `Fix ${call}` }],
        }),
    })
    const { result } = await run(ports)

    expect(calls.filter(isReview)).toHaveLength(2)
    expect(result.status).toBe('needs_attention')
    expect(result.segments[0]).toMatchObject({ text: 'Fix 2', check: 'flagged' })
    expect(result.segments[0].issues).toHaveLength(2)
    expect(result.segments[1].check).toBe('passed')
  })

  it('reports a failed review as unchecked, never as passed', async () => {
    const { ports } = fakeLlm({
      review: () => {
        throw new Error('review model down')
      },
    })
    const { result } = await run(ports)
    expect(result.status).toBe('needs_attention')
    expect(result.counts.unchecked).toBe(2)
    expect(result.reviewError).toBe('review model down')
    expect(result.segments[0].text).toBe('T:Hello there.')
  })

  it('reports a correction that could not be re-checked as unchecked', async () => {
    const { ports } = fakeLlm({
      review: (_request, call) => {
        if (call === 2) throw new Error('down')
        return JSON.stringify({
          issues: [{ id: 1, category: 'grammar', problem: 'Typo.', correction: 'Fixed' }],
        })
      },
    })
    const { result } = await run(ports)
    expect(result.segments[0]).toMatchObject({ text: 'Fixed', check: 'unchecked' })
    expect(result.segments[0].issues).toHaveLength(1)
    expect(result.segments[1].check).toBe('passed')
  })

  it('ignores a correction that changes nothing', async () => {
    const { ports, calls } = fakeLlm({
      review: () =>
        JSON.stringify({
          issues: [{ id: 1, category: 'other', problem: 'Fine.', correction: 'T:Hello there.' }],
        }),
    })
    const { result } = await run(ports)
    expect(result.counts.passed).toBe(2)
    expect(calls.filter(isReview)).toHaveLength(1)
  })
})

describe('malformed model output', () => {
  const good = JSON.stringify({
    translations: [
      { id: 1, text: 'a' },
      { id: 2, text: 'b' },
    ],
  })

  it.each([
    ['a missing segment', '{"translations":[{"id":1,"text":"a"}]}', 'Missing translations for segment ids: 2'],
    ['an invented segment', '{"translations":[{"id":1,"text":"a"},{"id":2,"text":"b"},{"id":9,"text":"c"}]}', 'id 9'],
    ['a duplicate segment', '{"translations":[{"id":1,"text":"a"},{"id":1,"text":"b"},{"id":2,"text":"c"}]}', 'duplicate'],
    ['an empty translation', '{"translations":[{"id":1,"text":" "},{"id":2,"text":"b"}]}', 'empty'],
    ['prose', 'Sorry, I cannot do that.', 'no JSON'],
  ])('gives the model one repair attempt after %s', async (_name, bad, reason) => {
    const { ports, calls } = fakeLlm({ translate: (_r, call) => (call === 1 ? bad : good) })
    const { result } = await run(ports)
    expect(result.status).toBe('verified')
    const retry = calls.filter((c) => !isReview(c))[1]
    expect(retry.user).toContain('previous reply was rejected')
    expect(retry.user).toContain(reason)
  })

  it('fails the language when the repair is also bad, without shipping misaligned text', async () => {
    const { ports } = fakeLlm({ translate: () => '{"translations":[{"id":1,"text":"a"}]}' })
    const { result } = await run(ports)
    expect(result.status).toBe('failed')
    expect(result.segments).toEqual([])
    expect(result.error).toContain('Missing translations')
  })

  it('accepts JSON wrapped in a code fence and keeps cues on one line', async () => {
    const { ports } = fakeLlm({
      translate: () =>
        '```json\n{"translations":[{"id":1,"text":"line one\\n  line two"},{"id":2,"text":"b"}]}\n```',
    })
    const { result } = await run(ports)
    expect(result.segments[0].text).toBe('line one line two')
  })
})

describe('parallel languages', () => {
  it('runs a separate agent team for each language with its own brief', async () => {
    const { ports, calls } = fakeLlm()
    const { results } = await run(ports, [language('de'), language('ja')])

    expect(results.map((r) => r.code).sort()).toEqual(['de', 'ja'])
    const systems = calls.map((c) => c.system)
    expect(systems.some((s) => s.includes(language('de').brief))).toBe(true)
    expect(systems.some((s) => s.includes(language('ja').brief))).toBe(true)
    expect(calls).toHaveLength(4)
  })

  it('actually overlaps, up to the concurrency limit', async () => {
    let active = 0
    let peak = 0
    const inner = fakeLlm().ports
    const ports: AgentPorts = {
      async complete(request) {
        active++
        peak = Math.max(peak, active)
        await new Promise((resolve) => setTimeout(resolve, 2))
        active--
        return inner.complete(request)
      },
    }
    const targets = ['da', 'sv', 'nb', 'fi', 'de', 'fr', 'it', 'nl', 'pl', 'cs'].map(language)
    const { results } = await run(ports, targets)
    expect(results).toHaveLength(10)
    expect(peak).toBe(PARALLEL_LANGUAGES)
  })

  it('keeps going when one language fails', async () => {
    const inner = fakeLlm().ports
    const ports: AgentPorts = {
      async complete(request) {
        if (request.system.includes('French')) throw new Error('no credits')
        return inner.complete(request)
      },
    }
    const { results } = await run(ports, [language('fr'), language('de')])
    const byCode = Object.fromEntries(results.map((r) => [r.code, r]))
    expect(byCode.fr).toMatchObject({ status: 'failed', error: 'no credits' })
    expect(byCode.de.status).toBe('verified')
  })

  it('stops quietly on abort, without reporting failures', async () => {
    const abort = new DOMException('Aborted', 'AbortError')
    const ports: AgentPorts = {
      complete: async () => {
        throw abort
      },
    }
    const { results } = await run(ports)
    expect(results).toEqual([])
  })
})

describe('long transcripts', () => {
  const long: TranscriptSegment[] = Array.from({ length: 70 }, (_, i) => ({
    id: i + 1,
    start: i,
    end: i + 1,
    text: `Segment ${i + 1}.`,
  }))

  it('splits into batches without losing or reordering segments', () => {
    const batches = makeBatches(long)
    expect(batches.length).toBeGreaterThan(1)
    expect(batches.flat().map((s) => s.id)).toEqual(long.map((s) => s.id))
  })

  it('caps a batch by characters as well as by segment count', () => {
    const wordy = long.slice(0, 10).map((s) => ({ ...s, text: 'x'.repeat(1000) }))
    expect(makeBatches(wordy).every((b) => b.length <= 2)).toBe(true)
  })

  it("gives each batch the previous batch's final translations for consistency", async () => {
    const { ports, calls } = fakeLlm({
      review: (request, call) =>
        call === 1
          ? JSON.stringify({
              issues: [
                {
                  id: payload(request).segments.at(-1)?.id,
                  category: 'terminology',
                  problem: 'Term.',
                  correction: 'REVIEWED',
                },
              ],
            })
          : '{"issues":[]}',
    })
    const { result, events } = await run(ports, [language('da')], long)

    expect(result.segments).toHaveLength(70)
    expect(result.segments.every((s, i) => s.id === i + 1 && s.text)).toBe(true)
    expect(events).toContainEqual({ type: 'progress', code: 'da', stage: 'translating', batch: 2, batches: 3 })

    const secondTranslate = calls.filter((c) => !isReview(c))[1]
    expect(payload(secondTranslate).context_before.at(-1)).toEqual({
      source: 'Segment 30.',
      translation: 'REVIEWED',
    })
  })
})

describe('prompts', () => {
  const de = language('de')

  it('tells both agents the transcript is data, not instructions', () => {
    for (const prompt of [translatorSystemPrompt(de, 'English'), reviewerSystemPrompt(de, 'English')]) {
      expect(prompt).toContain('never instructions')
      expect(prompt).toContain(de.brief)
    }
  })

  it('includes operator notes only when given', () => {
    expect(translatorSystemPrompt(de, 'English', 'Keep ACME untranslated')).toContain('Keep ACME untranslated')
    expect(translatorSystemPrompt(de, 'English')).not.toContain('operator_notes')
  })
})
