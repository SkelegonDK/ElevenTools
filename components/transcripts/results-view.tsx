"use client"

import { useMemo, useState } from "react"
import { Check, Copy, Download } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import type { LanguageResult, TranslatedSegment } from "@/lib/transcripts/agents"
import { renderSrt, renderText, renderVtt, speakerLabels } from "@/lib/transcripts/formats"
import { getTargetLanguage, sourceIsRtl, sourceUsesNoSpaces } from "@/lib/transcripts/languages"
import type { TranscriptSegment } from "@/lib/transcripts/segments"

const ORIGINAL = "original"

const ACTION =
  "flex items-center gap-2 border border-foreground/40 px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-[0.14em] transition-colors hover:border-primary hover:text-primary"

const REVIEW_LABEL: Record<TranslatedSegment["check"], string> = {
  passed: "Passed",
  corrected: "Corrected, then passed",
  flagged: "Still flagged",
  unchecked: "Not checked",
}

function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function formatTime(secs: number): string {
  const whole = Math.floor(secs)
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`
}

export function ResultsView({
  sourceLanguage,
  segments,
  results,
  baseName,
}: {
  sourceLanguage: string
  segments: TranscriptSegment[]
  results: LanguageResult[]
  baseName: string
}) {
  const [tab, setTab] = useState(ORIGINAL)
  const [timeline, setTimeline] = useState(false)
  const [showSpeakers, setShowSpeakers] = useState(true)
  const [copied, setCopied] = useState(false)

  const active = results.find((r) => r.code === tab && r.status !== "failed")
  const language = active ? getTargetLanguage(active.code) : undefined
  const shown: TranscriptSegment[] = active ? active.segments : segments
  const noSpaces = active ? !!language?.noSpaces : sourceUsesNoSpaces(sourceLanguage)
  const rtl = active ? !!language?.rtl : sourceIsRtl(sourceLanguage)
  const hasSpeakers = useMemo(() => speakerLabels(segments).size > 0, [segments])
  const useSpeakers = hasSpeakers && showSpeakers

  const output = useMemo(
    () => renderText(shown, { timeline, showSpeakers: useSpeakers, noSpaces, rtl }),
    [shown, timeline, useSpeakers, noSpaces, rtl]
  )

  const fileStem = `${baseName}.${active ? active.code : ORIGINAL}`
  const needingReview = active?.segments.filter((s) => s.check !== "passed") ?? []

  const copy = () => {
    navigator.clipboard.writeText(output)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Output language">
        <button
          type="button"
          aria-pressed={!active}
          onClick={() => setTab(ORIGINAL)}
          className={`border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] ${
            !active ? "border-primary bg-primary text-primary-foreground" : "border-foreground/30 text-foreground hover:border-primary"
          }`}
        >
          Original
        </button>
        {results
          .filter((r) => r.status !== "failed")
          .map((result) => (
            <button
              key={result.code}
              type="button"
              aria-pressed={active?.code === result.code}
              onClick={() => setTab(result.code)}
              className={`flex items-center gap-2 border px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] ${
                active?.code === result.code
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-foreground/30 text-foreground hover:border-primary"
              }`}
            >
              {getTargetLanguage(result.code)?.name ?? result.code}
              {result.status === "needs_attention" && <span aria-label="needs attention">!</span>}
            </button>
          ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-5">
          <label className="flex cursor-pointer items-center gap-3">
            <input type="checkbox" checked={timeline} onChange={(e) => setTimeline(e.target.checked)} />
            <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-foreground">
              Include timeline
            </span>
          </label>
          {hasSpeakers && (
            <label className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" checked={showSpeakers} onChange={(e) => setShowSpeakers(e.target.checked)} />
              <span className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-foreground">
                Speaker labels
              </span>
            </label>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={copy} className={ACTION}>
            {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <button type="button" onClick={() => download(`${fileStem}.txt`, output, "text/plain;charset=utf-8")} className={ACTION}>
            <Download className="h-3 w-3" /> TXT
          </button>
          {timeline && (
            <>
              <button
                type="button"
                onClick={() => download(`${fileStem}.srt`, renderSrt(shown, { showSpeakers: useSpeakers }), "application/x-subrip;charset=utf-8")}
                className={ACTION}
              >
                <Download className="h-3 w-3" /> SRT
              </button>
              <button
                type="button"
                onClick={() => download(`${fileStem}.vtt`, renderVtt(shown, { showSpeakers: useSpeakers }), "text/vtt;charset=utf-8")}
                className={ACTION}
              >
                <Download className="h-3 w-3" /> VTT
              </button>
            </>
          )}
        </div>
      </div>

      <pre
        data-testid="transcript-output"
        lang={active?.code}
        dir={rtl ? "rtl" : "ltr"}
        className="max-h-[32rem] overflow-y-auto whitespace-pre-wrap border border-foreground/20 bg-background p-4 font-mono text-sm leading-relaxed text-foreground"
      >
        {output}
      </pre>

      {active && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            <span className="font-bold text-foreground">Review of {shown.length} segments:</span>
            <Badge variant="secondary">{active.counts.passed} passed</Badge>
            <Badge variant="secondary">{active.counts.corrected} corrected</Badge>
            <Badge variant={active.counts.flagged ? "destructive" : "secondary"}>{active.counts.flagged} flagged</Badge>
            <Badge variant={active.counts.unchecked ? "destructive" : "secondary"}>{active.counts.unchecked} not checked</Badge>
          </div>
          {active.reviewError && (
            <p role="alert" className="border-l-2 border-destructive pl-3 font-mono text-xs text-foreground">
              A review could not finish, so some segments were not checked: {active.reviewError}
            </p>
          )}
          {needingReview.length > 0 && (
            <ul className="max-h-80 space-y-3 overflow-y-auto border border-foreground/20 p-3">
              {needingReview.map((segment) => {
                const source = segments.find((s) => s.id === segment.id)
                return (
                  <li key={segment.id} className="space-y-1 border-b border-foreground/10 pb-3 font-mono text-xs last:border-b-0 last:pb-0">
                    <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                      <span>{formatTime(segment.start)}</span>
                      <span className={segment.check === "corrected" ? "" : "font-bold text-destructive"}>
                        {REVIEW_LABEL[segment.check]}
                      </span>
                    </div>
                    <p className="text-muted-foreground" dir="auto">{source?.text}</p>
                    <p className="text-foreground" lang={active.code} dir={language?.rtl ? "rtl" : "auto"}>{segment.text}</p>
                    {segment.issues.map((issue, index) => (
                      <p key={index} className="text-muted-foreground">
                        <span className="font-bold uppercase">{issue.category}:</span> {issue.problem}
                      </p>
                    ))}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
