/**
 * Validation at the HTTP boundary for the transcript routes. Everything past
 * here can trust its input.
 */

import type { AgentRunRequest } from './agents'
import { getTargetLanguage, type TargetLanguage } from './languages'
import type { TranscriptSegment } from './segments'

/** Uploads are buffered in memory by the route; larger files can go by URL. */
export const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024
const MAX_SEGMENTS = 20_000
const MAX_NOTES_CHARS = 2000

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })

export interface TranscribeRequest {
  file?: File
  sourceUrl?: string
  languageCode?: string
  diarize: boolean
  noVerbatim: boolean
}

export function parseTranscribeForm(form: FormData): Parsed<TranscribeRequest> {
  const fileField = form.get('file')
  const file = fileField instanceof File && fileField.size > 0 ? fileField : undefined
  const urlField = form.get('sourceUrl')
  const sourceUrl = typeof urlField === 'string' && urlField.trim() ? urlField.trim() : undefined

  if (!file && !sourceUrl) return fail('Provide an audio or video file, or a URL.')
  if (file && sourceUrl) return fail('Provide either a file or a URL, not both.')
  if (file && file.size > MAX_UPLOAD_BYTES) {
    return fail('This file is over the 1 GB upload limit. Host it and transcribe it by URL instead.')
  }
  if (sourceUrl) {
    let protocol: string
    try {
      protocol = new URL(sourceUrl).protocol
    } catch {
      return fail('That URL is not valid.')
    }
    if (protocol !== 'https:' && protocol !== 'http:') return fail('The URL must use http or https.')
  }

  const language = form.get('languageCode')
  return {
    ok: true,
    value: {
      ...(file ? { file } : {}),
      ...(sourceUrl ? { sourceUrl } : {}),
      ...(typeof language === 'string' && language && language !== 'auto'
        ? { languageCode: language }
        : {}),
      diarize: form.get('diarize') === 'true',
      noVerbatim: form.get('noVerbatim') === 'true',
    },
  }
}

function parseSegment(value: unknown): TranscriptSegment | null {
  const s = value as Partial<TranscriptSegment> | null
  if (
    !s ||
    !Number.isInteger(s.id) ||
    typeof s.start !== 'number' ||
    typeof s.end !== 'number' ||
    typeof s.text !== 'string' ||
    !s.text.trim() ||
    (s.speaker !== undefined && typeof s.speaker !== 'string')
  ) {
    return null
  }
  return {
    id: s.id as number,
    start: s.start,
    end: s.end,
    text: s.text,
    ...(s.speaker ? { speaker: s.speaker } : {}),
  }
}

export interface TranslateRequest extends AgentRunRequest {
  model: string
}

export function parseTranslateRequest(body: unknown): Parsed<TranslateRequest> {
  const b = body as Record<string, unknown> | null
  if (!b || typeof b !== 'object') return fail('Invalid request body.')

  if (typeof b.model !== 'string' || !b.model.trim()) return fail('Choose a model.')
  if (typeof b.sourceLanguage !== 'string' || !b.sourceLanguage.trim()) {
    return fail('Missing source language.')
  }

  if (!Array.isArray(b.segments) || !b.segments.length) return fail('The transcript has no segments.')
  if (b.segments.length > MAX_SEGMENTS) return fail('This transcript is too long to translate.')
  const segments: TranscriptSegment[] = []
  const seenIds = new Set<number>()
  for (const raw of b.segments) {
    const segment = parseSegment(raw)
    if (!segment) return fail('The transcript contains an invalid segment.')
    if (seenIds.has(segment.id)) return fail(`Duplicate segment id ${segment.id}.`)
    seenIds.add(segment.id)
    segments.push(segment)
  }

  if (!Array.isArray(b.targets) || !b.targets.length) return fail('Choose at least one language.')
  const targets: TargetLanguage[] = []
  for (const code of new Set(b.targets)) {
    const language = typeof code === 'string' ? getTargetLanguage(code) : undefined
    if (!language) return fail(`Unknown language: ${String(code)}.`)
    targets.push(language)
  }

  if (b.notes !== undefined && typeof b.notes !== 'string') return fail('Invalid notes.')
  const notes = typeof b.notes === 'string' ? b.notes.trim() : ''
  if (notes.length > MAX_NOTES_CHARS) {
    return fail(`Notes can be at most ${MAX_NOTES_CHARS} characters.`)
  }

  return {
    ok: true,
    value: {
      model: b.model.trim(),
      sourceLanguage: b.sourceLanguage.trim(),
      segments,
      targets,
      ...(notes ? { notes } : {}),
    },
  }
}
