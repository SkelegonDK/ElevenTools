/**
 * Renders segments as deliverable text. Works on any timed segments, so the
 * original transcript and every translation go through the same code.
 */

export interface TimedText {
  start: number
  end: number
  text: string
  speaker?: string
}

export interface TextOptions {
  timeline: boolean
  showSpeakers: boolean
  /** The language writes without spaces between words (Japanese, Chinese, Thai). */
  noSpaces?: boolean
  /** The language is written right to left (Arabic, Hebrew, Persian). */
  rtl?: boolean
}

/** A silence this long starts a new paragraph in the plain-text rendering. */
const PARAGRAPH_PAUSE_SECS = 2

/** "Speaker 1", "Speaker 2"… by first appearance. Empty unless there are at least two. */
export function speakerLabels(segments: TimedText[]): Map<string, string> {
  const labels = new Map<string, string>()
  for (const { speaker } of segments) {
    if (speaker && !labels.has(speaker)) labels.set(speaker, `Speaker ${labels.size + 1}`)
  }
  return labels.size > 1 ? labels : new Map()
}

function formatTimestamp(secs: number, msSeparator: string | null): string {
  const totalMs = Math.round(Math.max(secs, 0) * 1000)
  const pad = (value: number, width = 2) => String(value).padStart(width, '0')
  const clock = [
    pad(Math.floor(totalMs / 3_600_000)),
    pad(Math.floor(totalMs / 60_000) % 60),
    pad(Math.floor(totalMs / 1000) % 60),
  ].join(':')
  return msSeparator === null ? clock : `${clock}${msSeparator}${pad(totalMs % 1000, 3)}`
}

export function renderText(segments: TimedText[], options: TextOptions): string {
  const labels = options.showSpeakers ? speakerLabels(segments) : new Map<string, string>()
  const labelFor = (segment: TimedText) =>
    segment.speaker && labels.has(segment.speaker) ? `${labels.get(segment.speaker)}: ` : ''

  if (options.timeline) {
    // In right-to-left text the bidi algorithm would reorder the two times, so
    // "00:00:00 → 00:00:01" would display backwards. Unicode isolates (LRI…PDI)
    // keep the timestamp reading left to right, in any viewer, copied or saved.
    const [open, close] = options.rtl ? ['⁦', '⁩'] : ['', '']
    return segments
      .map(
        (s) =>
          `${open}[${formatTimestamp(s.start, null)} → ${formatTimestamp(s.end, null)}]${close} ${labelFor(s)}${s.text}`
      )
      .join('\n')
  }

  const separator = options.noSpaces ? '' : ' '
  const paragraphs: string[] = []
  let previous: TimedText | null = null
  for (const segment of segments) {
    const startsParagraph: boolean =
      !previous ||
      segment.speaker !== previous.speaker ||
      segment.start - previous.end >= PARAGRAPH_PAUSE_SECS
    if (startsParagraph) paragraphs.push(`${labelFor(segment)}${segment.text}`)
    else paragraphs[paragraphs.length - 1] += `${separator}${segment.text}`
    previous = segment
  }
  return paragraphs.join('\n\n')
}

export function renderSrt(segments: TimedText[], options: { showSpeakers: boolean }): string {
  const labels = options.showSpeakers ? speakerLabels(segments) : new Map<string, string>()
  const cues = segments.map((s, index) => {
    const label = s.speaker && labels.has(s.speaker) ? `[${labels.get(s.speaker)}] ` : ''
    return `${index + 1}\n${formatTimestamp(s.start, ',')} --> ${formatTimestamp(s.end, ',')}\n${label}${s.text}`
  })
  return `${cues.join('\n\n')}\n`
}

function escapeVtt(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function renderVtt(segments: TimedText[], options: { showSpeakers: boolean }): string {
  const labels = options.showSpeakers ? speakerLabels(segments) : new Map<string, string>()
  const cues = segments.map((s) => {
    const voice = s.speaker && labels.has(s.speaker) ? `<v ${labels.get(s.speaker)}>` : ''
    return `${formatTimestamp(s.start, '.')} --> ${formatTimestamp(s.end, '.')}\n${voice}${escapeVtt(s.text)}`
  })
  return `WEBVTT\n\n${cues.join('\n\n')}\n`
}
