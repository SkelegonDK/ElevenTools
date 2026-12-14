/**
 * Turns Scribe's word-level tokens into timed segments.
 *
 * The segment is the unit everything downstream shares: agents translate and
 * review segment by segment, and every output format renders segments. That is
 * what lets a translation keep the original's timing without a second
 * alignment step.
 */

export interface TranscriptToken {
  text: string
  type: 'word' | 'spacing' | 'audio_event'
  start?: number
  end?: number
  speakerId?: string
}

export interface TranscriptSegment {
  id: number
  /** Seconds from the start of the audio. */
  start: number
  end: number
  text: string
  speaker?: string
}

/** Roughly two 42-character subtitle lines, the common readability limit. */
const MAX_CHARS = 84
const MAX_DURATION_SECS = 7
const PAUSE_BREAK_SECS = 0.8
/** Past this length, a clause boundary is a good enough place to break. */
const CLAUSE_BREAK_CHARS = 42
/** Keeps "Dr." or "Yes." from becoming a segment on its own. */
const SENTENCE_BREAK_CHARS = 12

const CLOSERS = `["'”’»)\\]」』]*$`
/** "." can be an abbreviation, so it only ends a segment past SENTENCE_BREAK_CHARS. */
const AMBIGUOUS_SENTENCE_END = new RegExp(`[.!?…]${CLOSERS}`, 'u')
/** These only ever end a sentence, and a whole sentence can be under 12 CJK characters. */
const SENTENCE_END = new RegExp(`[。！？؟۔।]${CLOSERS}`, 'u')
const CLAUSE_END = new RegExp(`[,;:、，；：،؛]${CLOSERS}`, 'u')

interface OpenSegment {
  start: number
  end: number
  text: string
  speaker?: string
}

export function buildSegments(tokens: TranscriptToken[]): TranscriptSegment[] {
  const segments: TranscriptSegment[] = []
  let open: OpenSegment | null = null
  let pendingSpace = ''
  let lastEnd = 0

  const flush = () => {
    if (!open) return
    const text = open.text.trim()
    if (text) {
      segments.push({
        id: segments.length + 1,
        start: open.start,
        end: open.end,
        text,
        ...(open.speaker ? { speaker: open.speaker } : {}),
      })
    }
    open = null
    pendingSpace = ''
  }

  for (const token of tokens) {
    if (token.type === 'spacing') {
      if (open) pendingSpace = token.text
      continue
    }

    const start = token.start ?? lastEnd
    const end = Math.max(token.end ?? start, start)
    lastEnd = end

    if (open) {
      const current: OpenSegment = open
      const speakerChanged = token.speakerId !== current.speaker
      const paused = start - current.end >= PAUSE_BREAK_SECS
      const tooLong =
        current.text.length + pendingSpace.length + token.text.length > MAX_CHARS ||
        end - current.start > MAX_DURATION_SECS
      if (speakerChanged || paused || tooLong) flush()
    }

    if (open) {
      const current: OpenSegment = open
      current.text += pendingSpace + token.text
      current.end = end
    } else {
      open = { start, end, text: token.text, speaker: token.speakerId }
    }
    pendingSpace = ''

    const current: OpenSegment = open
    if (
      SENTENCE_END.test(token.text) ||
      (current.text.length >= SENTENCE_BREAK_CHARS && AMBIGUOUS_SENTENCE_END.test(token.text)) ||
      (current.text.length >= CLAUSE_BREAK_CHARS && CLAUSE_END.test(token.text))
    ) {
      flush()
    }
  }

  flush()
  return segments
}

export function segmentsFromTranscription(result: {
  tokens: TranscriptToken[]
  text: string
  durationSecs: number | null
}): TranscriptSegment[] {
  const segments = buildSegments(result.tokens)
  if (segments.length || !result.text.trim()) return segments
  // Text without usable tokens: keep it, as one segment spanning the whole file.
  return [{ id: 1, start: 0, end: result.durationSecs ?? 0, text: result.text.trim() }]
}
