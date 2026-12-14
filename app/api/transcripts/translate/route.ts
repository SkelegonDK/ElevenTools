import { NextResponse } from 'next/server'
import { completeChat } from '@/lib/openrouter/chat'
import { runTranslationAgents, type TranslateStreamEvent } from '@/lib/transcripts/agents'
import { parseTranslateRequest } from '@/lib/transcripts/request'

/**
 * Streams agent progress as newline-delimited JSON, so languages can report
 * progress and results independently while the run continues.
 */
export async function POST(request: Request) {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim()
  if (!apiKey) {
    return NextResponse.json({ error: 'OPENROUTER_API_KEY not set in .env.local' }, { status: 400 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 })
  }
  const parsed = parseTranslateRequest(body)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const { model, ...run } = parsed.value

  const abort = new AbortController()
  request.signal.addEventListener('abort', () => abort.abort(), { once: true })
  const encoder = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: TranslateStreamEvent) => {
        if (!abort.signal.aborted) {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`))
        }
      }
      try {
        await runTranslationAgents(
          run,
          {
            complete: ({ system, user, temperature, schemaName, schema }) =>
              completeChat({
                apiKey,
                model,
                system,
                user,
                temperature,
                schema: { name: schemaName, schema },
                signal: abort.signal,
              }),
          },
          emit
        )
        emit({ type: 'done' })
      } catch (error) {
        console.error('Error translating transcript:', error)
        emit({ type: 'error', error: error instanceof Error ? error.message : 'Translation failed' })
      } finally {
        if (!abort.signal.aborted) controller.close()
      }
    },
    cancel() {
      abort.abort()
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
    },
  })
}
