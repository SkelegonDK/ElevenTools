import { NextResponse } from 'next/server'
import { transcribe } from '@/lib/elevenlabs/api'
import { MAX_UPLOAD_BYTES, parseTranscribeForm } from '@/lib/transcripts/request'
import { segmentsFromTranscription } from '@/lib/transcripts/segments'

/** Room for the multipart envelope around a file right at the limit. */
const MULTIPART_OVERHEAD_BYTES = 1024 * 1024

export async function POST(request: Request) {
  try {
    const apiKey = process.env.ELEVENLABS_API_KEY?.trim()
    if (!apiKey) {
      return NextResponse.json({ error: 'ELEVENLABS_API_KEY not set in .env.local' }, { status: 400 })
    }

    // Reject before formData() buffers the whole upload into memory.
    const contentLength = Number(request.headers.get('content-length') ?? 0)
    if (contentLength > MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES) {
      return NextResponse.json(
        { error: 'This file is over the 1 GB upload limit. Host it and transcribe it by URL instead.' },
        { status: 413 }
      )
    }

    const parsed = parseTranscribeForm(await request.formData())
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

    const result = await transcribe({ apiKey, ...parsed.value, signal: request.signal })
    return NextResponse.json({
      languageCode: result.languageCode,
      languageProbability: result.languageProbability,
      durationSecs: result.durationSecs,
      segments: segmentsFromTranscription(result),
    })
  } catch (error) {
    console.error('Error transcribing audio:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to transcribe audio' },
      { status: 500 }
    )
  }
}
