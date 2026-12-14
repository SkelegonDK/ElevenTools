"use client"

import { useEffect, useRef, useState } from "react"
import { AudioLines, Languages, Loader2, RotateCcw, Square } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Panel } from "@/components/ui/panel"
import { Progress } from "@/components/ui/progress"
import { SectionHelp } from "@/components/ui/section-help"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ModelSelector } from "@/components/model-selector"
import { LanguagePicker } from "@/components/transcripts/language-picker"
import { ResultsView } from "@/components/transcripts/results-view"
import { DEFAULT_TRANSLATION_MODEL } from "@/lib/openrouter/defaults"
import type { AgentStage, LanguageResult, TranslateStreamEvent } from "@/lib/transcripts/agents"
import {
  getTargetLanguage,
  isSourceLanguage,
  SOURCE_LANGUAGE_OPTIONS,
  sourceLanguageName,
  TARGET_LANGUAGES,
} from "@/lib/transcripts/languages"
import type { TranscriptSegment } from "@/lib/transcripts/segments"
import { readNdjson } from "@/lib/transcripts/stream"

interface Transcript {
  languageCode: string
  languageProbability: number
  durationSecs: number | null
  segments: TranscriptSegment[]
}

type AgentState =
  | { status: "queued" }
  | { status: "running"; stage: AgentStage; batch: number; batches: number }
  | { status: "done"; result: LanguageResult }

const STAGE_LABEL: Record<AgentStage, string> = {
  translating: "Translating",
  reviewing: "Checking against original",
  revising: "Re-checking corrections",
}

function failedResult(code: string, error: string): LanguageResult {
  return {
    code,
    status: "failed",
    segments: [],
    counts: { passed: 0, corrected: 0, flagged: 0, unchecked: 0 },
    error,
  }
}

function formatDuration(secs: number): string {
  const whole = Math.round(secs)
  const minutes = Math.floor(whole / 60)
  return minutes ? `${minutes}m ${whole % 60}s` : `${whole}s`
}

function progressPercent(state: AgentState): number {
  if (state.status === "done") return 100
  if (state.status === "queued") return 0
  const stepsDone = state.batch - 1 + (state.stage === "translating" ? 0 : 0.5)
  return Math.round((stepsDone / state.batches) * 100)
}

export default function TranscribePage() {
  const [sourceMode, setSourceMode] = useState<"file" | "url">("file")
  const [file, setFile] = useState<File | null>(null)
  const [sourceUrl, setSourceUrl] = useState("")
  const [languageHint, setLanguageHint] = useState("auto")
  const [diarize, setDiarize] = useState(true)
  const [noVerbatim, setNoVerbatim] = useState(false)
  const [isTranscribing, setIsTranscribing] = useState(false)
  const [transcribeError, setTranscribeError] = useState<string | null>(null)
  const [transcript, setTranscript] = useState<Transcript | null>(null)
  const [baseName, setBaseName] = useState("transcript")

  const [targets, setTargets] = useState<Set<string>>(new Set())
  const [model, setModel] = useState(DEFAULT_TRANSLATION_MODEL)
  const hasPickedModel = useRef(false)
  const [showFreeOnly, setShowFreeOnly] = useState(false)
  const [notes, setNotes] = useState("")
  const [agents, setAgents] = useState<Record<string, AgentState>>({})
  const [isTranslating, setIsTranslating] = useState(false)
  const [translateError, setTranslateError] = useState<string | null>(null)

  const transcribeAbort = useRef<AbortController | null>(null)
  const translateAbort = useRef<AbortController | null>(null)

  useEffect(() => {
    fetch("/api/settings/defaults")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (data?.default_translation_model && !hasPickedModel.current) {
          setModel(data.default_translation_model)
        }
      })
      .catch((error) => console.error("Error loading default translation model:", error))
    return () => {
      transcribeAbort.current?.abort()
      translateAbort.current?.abort()
    }
  }, [])

  const canTranscribe =
    !isTranscribing && !isTranslating && (sourceMode === "file" ? !!file : !!sourceUrl.trim())

  const handleTranscribe = async () => {
    if (!canTranscribe) return
    const form = new FormData()
    if (sourceMode === "file" && file) form.append("file", file)
    else form.append("sourceUrl", sourceUrl.trim())
    form.append("languageCode", languageHint)
    form.append("diarize", String(diarize))
    form.append("noVerbatim", String(noVerbatim))

    const controller = new AbortController()
    transcribeAbort.current = controller
    setIsTranscribing(true)
    setTranscribeError(null)
    try {
      const response = await fetch("/api/elevenlabs/transcribe", {
        method: "POST",
        body: form,
        signal: controller.signal,
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "Transcription failed")
      if (!data.segments?.length) throw new Error("No speech was found in this audio.")

      setTranscript(data)
      setAgents({})
      setTranslateError(null)
      setBaseName(sourceMode === "file" && file ? file.name.replace(/\.[^.]+$/, "") : "transcript")
      // The spoken language can only be known now, so drop it from the targets.
      setTargets((current) => {
        const next = new Set(current)
        for (const language of TARGET_LANGUAGES) {
          if (isSourceLanguage(language, data.languageCode)) next.delete(language.code)
        }
        return next
      })
    } catch (error) {
      if (!controller.signal.aborted) {
        setTranscribeError(error instanceof Error ? error.message : "Transcription failed")
      }
    } finally {
      setIsTranscribing(false)
    }
  }

  const runAgents = async (codes: string[]) => {
    if (!transcript || !codes.length) return
    const controller = new AbortController()
    translateAbort.current = controller
    const finished = new Set<string>()

    setIsTranslating(true)
    setTranslateError(null)
    setAgents((current) => {
      const next = { ...current }
      for (const code of codes) next[code] = { status: "queued" }
      return next
    })

    const handleEvent = (event: TranslateStreamEvent) => {
      if (event.type === "progress") {
        const { code, stage, batch, batches } = event
        setAgents((current) => ({ ...current, [code]: { status: "running", stage, batch, batches } }))
      } else if (event.type === "language_done") {
        finished.add(event.result.code)
        setAgents((current) => ({
          ...current,
          [event.result.code]: { status: "done", result: event.result },
        }))
      } else if (event.type === "error") {
        setTranslateError(event.error)
      }
    }

    try {
      const response = await fetch("/api/transcripts/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          segments: transcript.segments,
          sourceLanguage: transcript.languageCode,
          targets: codes,
          model,
          notes,
        }),
        signal: controller.signal,
      })
      if (!response.ok) {
        const data = await response.json().catch(() => null)
        throw new Error(data?.error || "Translation failed")
      }
      await readNdjson<TranslateStreamEvent>(response, handleEvent)
    } catch (error) {
      if (!controller.signal.aborted) {
        setTranslateError(error instanceof Error ? error.message : "Translation failed")
      }
    } finally {
      // Anything that did not report a result must not sit "running" forever.
      const reason = controller.signal.aborted
        ? "Cancelled."
        : "The run ended before this language finished."
      setAgents((current) => {
        const next = { ...current }
        for (const code of codes) {
          if (!finished.has(code)) next[code] = { status: "done", result: failedResult(code, reason) }
        }
        return next
      })
      setIsTranslating(false)
    }
  }

  const agentEntries = Object.entries(agents)
  const results = agentEntries.flatMap(([, state]) => (state.status === "done" ? [state.result] : []))
  const failedCodes = results.filter((r) => r.status === "failed").map((r) => r.code)
  const canTranslate = !!transcript && targets.size > 0 && !!model && !isTranslating && !isTranscribing

  return (
    <div className="space-y-8">
      <header className="border-b border-foreground/20 pb-6">
        <div className="label-section mb-3">[ 06 ] // TRANSCRIPTION</div>
        <div className="flex items-end justify-between gap-6">
          <h1 className="heading-display text-[clamp(2.5rem,6vw,5rem)] text-foreground">
            TRANS<span className="text-primary">·</span>CRIBE
          </h1>
          <div className="hidden md:block">
            <div className="border border-foreground/25 px-4 py-3 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              <div>ENGINE</div>
              <div className="mt-1 font-bold text-foreground">SCRIBE V2 + OPENROUTER</div>
            </div>
          </div>
        </div>
        <p className="mt-4 max-w-2xl font-mono text-sm text-muted-foreground">
          Transcribe audio or video, then translate it into a range of languages at once. Each language
          gets its own agents, which check the translation against the original.
        </p>
      </header>

      <div className="grid items-start gap-8 lg:grid-cols-2">
        <Panel
          code="01"
          title="Source"
          hint={transcript ? "TRANSCRIBED" : "AUDIO · VIDEO"}
          action={
            <SectionHelp title="Source" description="Transcribe the audio or video you want to translate.">
              <p>Upload a file up to 1 GB, or paste a URL. Hosted files, YouTube and TikTok links all work.</p>
              <p>ElevenLabs bills transcription by audio length, so each new transcription is charged. Translating the same transcript again does not transcribe it again.</p>
              <p>Leave the language on auto-detect unless a short or mixed clip comes back in the wrong language.</p>
            </SectionHelp>
          }
        >
          <div className="space-y-4">
            <div className="flex gap-2" role="group" aria-label="Source type">
              {(["file", "url"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={sourceMode === mode}
                  onClick={() => setSourceMode(mode)}
                  className={`border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] ${
                    sourceMode === mode
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-foreground/30 text-foreground hover:border-primary"
                  }`}
                >
                  {mode === "file" ? "File" : "URL"}
                </button>
              ))}
            </div>

            {sourceMode === "file" ? (
              <div className="space-y-2">
                <Label htmlFor="source-file">Audio or video file</Label>
                <Input
                  id="source-file"
                  type="file"
                  accept="audio/*,video/*"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  className="h-auto py-2"
                />
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="source-url">URL</Label>
                <Input
                  id="source-url"
                  type="url"
                  value={sourceUrl}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://…"
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="language-hint">Spoken language</Label>
              <Select value={languageHint} onValueChange={setLanguageHint}>
                <SelectTrigger id="language-hint">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Auto-detect</SelectItem>
                  {SOURCE_LANGUAGE_OPTIONS.map((option) => (
                    <SelectItem key={option.code} value={option.code}>
                      {option.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" checked={diarize} onChange={(e) => setDiarize(e.target.checked)} />
              <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-foreground">
                Detect speakers
              </span>
            </label>
            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" checked={noVerbatim} onChange={(e) => setNoVerbatim(e.target.checked)} />
              <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-foreground">
                Remove filler words
              </span>
            </label>

            <div className="flex gap-2 pt-2">
              <Button onClick={handleTranscribe} disabled={!canTranscribe} size="lg" className="flex-1">
                {isTranscribing ? (
                  <>
                    <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                    TRANSCRIBING…
                  </>
                ) : (
                  <>
                    <AudioLines className="mr-2 h-3.5 w-3.5" />
                    TRANSCRIBE
                  </>
                )}
              </Button>
              {isTranscribing && (
                <Button variant="outline" size="lg" onClick={() => transcribeAbort.current?.abort()}>
                  <Square className="mr-2 h-3.5 w-3.5" />
                  CANCEL
                </Button>
              )}
            </div>

            {transcribeError && (
              <p role="alert" className="border-l-2 border-destructive pl-3 font-mono text-xs text-foreground">
                {transcribeError}
              </p>
            )}

            {transcript && (
              <dl className="grid grid-cols-3 gap-3 border-l-2 border-primary bg-background p-3 font-mono text-xs">
                <div>
                  <dt className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Language</dt>
                  <dd className="mt-1 text-foreground" data-testid="detected-language">
                    {sourceLanguageName(transcript.languageCode)} · {Math.round(transcript.languageProbability * 100)}%
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Length</dt>
                  <dd className="mt-1 text-foreground">
                    {transcript.durationSecs !== null ? formatDuration(transcript.durationSecs) : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Segments</dt>
                  <dd className="mt-1 text-foreground">{transcript.segments.length}</dd>
                </div>
              </dl>
            )}
          </div>
        </Panel>

        <Panel
          code="02"
          title="Target languages"
          hint={`${targets.size} SELECTED`}
          action={
            <SectionHelp title="Target languages" description="Choose the languages to translate into and how the agents should work.">
              <p>Each language gets a translator and a separate reviewer, both briefed on that language&apos;s conventions. Up to 8 languages run at the same time, and the rest start as others finish.</p>
              <p>The reviewer compares every segment with the original and corrects real errors. Corrected segments are checked once more. Anything still disputed after that is flagged for you instead of being marked as passed.</p>
              <p>A passed check is an AI review, not a human one, so have a person check anything high-stakes.</p>
              <p>Every language costs OpenRouter tokens for both translation and review, so model choice and transcript length drive the cost.</p>
            </SectionHelp>
          }
        >
          <div className="space-y-5">
            <LanguagePicker
              selected={targets}
              onChange={setTargets}
              sourceLanguage={transcript?.languageCode ?? null}
              disabled={isTranslating}
            />

            <div className="space-y-2">
              <Label htmlFor="agent-notes">Notes for the agents (optional)</Label>
              <Textarea
                id="agent-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={2000}
                placeholder="names and terms to keep, audience, tone…"
                className="min-h-[72px]"
              />
            </div>

            <ModelSelector
              title="Agent model"
              value={model}
              onChange={(id) => {
                hasPickedModel.current = true
                setModel(id)
              }}
              showFreeOnly={showFreeOnly}
              onShowFreeOnlyChange={setShowFreeOnly}
            />

            <div className="flex gap-2">
              <Button onClick={() => runAgents(Array.from(targets))} disabled={!canTranslate} size="lg" className="flex-1">
                {isTranslating ? (
                  <>
                    <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                    AGENTS WORKING…
                  </>
                ) : (
                  <>
                    <Languages className="mr-2 h-3.5 w-3.5" />
                    TRANSLATE {targets.size || ""} {targets.size === 1 ? "LANGUAGE" : "LANGUAGES"}
                  </>
                )}
              </Button>
              {isTranslating && (
                <Button variant="outline" size="lg" onClick={() => translateAbort.current?.abort()}>
                  <Square className="mr-2 h-3.5 w-3.5" />
                  CANCEL
                </Button>
              )}
            </div>
            {!transcript && (
              <p className="font-mono text-[10px] text-muted-foreground">Transcribe a source first.</p>
            )}
          </div>
        </Panel>
      </div>

      {agentEntries.length > 0 && (
        <Panel
          code="03"
          title="Agents"
          hint={`${results.length}/${agentEntries.length} DONE`}
          action={
            !isTranslating && failedCodes.length > 0 ? (
              <Button variant="outline" size="sm" onClick={() => runAgents(failedCodes)}>
                <RotateCcw className="mr-2 h-3 w-3" />
                RETRY FAILED ({failedCodes.length})
              </Button>
            ) : undefined
          }
        >
          {translateError && (
            <p role="alert" className="mb-4 border-l-2 border-destructive pl-3 font-mono text-xs text-foreground">
              {translateError}
            </p>
          )}
          <ul className="grid gap-x-8 gap-y-4 md:grid-cols-2">
            {agentEntries.map(([code, state]) => (
              <li key={code} data-testid={`agent-${code}`} className="space-y-1.5 font-mono text-xs">
                <div className="flex items-center justify-between gap-3">
                  <span className="truncate font-bold text-foreground">{getTargetLanguage(code)?.name ?? code}</span>
                  {state.status === "queued" && <Badge variant="outline">Queued</Badge>}
                  {state.status === "running" && (
                    <span className="truncate text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                      {STAGE_LABEL[state.stage]} {state.batch}/{state.batches}
                    </span>
                  )}
                  {state.status === "done" && state.result.status === "verified" && <Badge>Check passed</Badge>}
                  {state.status === "done" && state.result.status === "needs_attention" && (
                    <Badge variant="secondary">Needs attention</Badge>
                  )}
                  {state.status === "done" && state.result.status === "failed" && (
                    <Badge variant="destructive">Failed</Badge>
                  )}
                </div>
                <Progress value={progressPercent(state)} />
                {state.status === "done" && state.result.error && (
                  <p className="break-words text-[11px] text-muted-foreground">{state.result.error}</p>
                )}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel
        code={agentEntries.length ? "04" : "03"}
        title="Output"
        action={
          <SectionHelp title="Output" description="Read, copy or download the original and each translation.">
            <p>Output is plain text by default. Turn on Include timeline to add timestamps and download SRT or VTT subtitles. This uses the timing from the transcript, so it costs nothing extra.</p>
            <p>Under each translation, the review summary lists every segment that was corrected, flagged or not checked.</p>
            <p>Results are kept only while this page is open, so download anything you want to keep.</p>
          </SectionHelp>
        }
      >
        {transcript ? (
          <ResultsView
            sourceLanguage={transcript.languageCode}
            segments={transcript.segments}
            results={results}
            baseName={baseName}
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 py-16 text-center">
            <div className="font-display text-5xl text-foreground/15">▢</div>
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">
              AWAITING TRANSMISSION
            </p>
          </div>
        )}
      </Panel>
    </div>
  )
}
