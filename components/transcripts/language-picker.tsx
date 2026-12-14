"use client"

import { useMemo, useState } from "react"
import { Search } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  isSourceLanguage,
  LANGUAGE_PRESETS,
  TARGET_LANGUAGES,
} from "@/lib/transcripts/languages"

const CHIP =
  "border px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-40"

export function LanguagePicker({
  selected,
  onChange,
  sourceLanguage,
  disabled = false,
}: {
  selected: Set<string>
  onChange: (next: Set<string>) => void
  /** ISO-639-3 code of the transcript. That language cannot be a target. */
  sourceLanguage: string | null
  disabled?: boolean
}) {
  const [query, setQuery] = useState("")

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return TARGET_LANGUAGES
    return TARGET_LANGUAGES.filter((l) =>
      `${l.name} ${l.native} ${l.code}`.toLowerCase().includes(q)
    )
  }, [query])

  const addPreset = (codes: string[]) => {
    const next = new Set(selected)
    for (const language of TARGET_LANGUAGES) {
      if (codes.includes(language.code) && !isSourceLanguage(language, sourceLanguage)) {
        next.add(language.code)
      }
    }
    onChange(next)
  }

  const toggle = (code: string) => {
    const next = new Set(selected)
    if (next.has(code)) next.delete(code)
    else next.add(code)
    onChange(next)
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Add a range</Label>
        <div className="flex flex-wrap gap-2">
          {LANGUAGE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              onClick={() => addPreset(preset.codes)}
              className={`${CHIP} border-foreground/40 text-foreground hover:border-primary hover:text-primary`}
            >
              + {preset.label}
            </button>
          ))}
          <button
            type="button"
            disabled={disabled || selected.size === 0}
            onClick={() => onChange(new Set())}
            className={`${CHIP} border-transparent text-muted-foreground hover:text-foreground`}
          >
            Clear
          </button>
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="language-search">Languages</Label>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-foreground/40" />
          <Input
            id="language-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="search languages…"
            className="pl-9"
          />
        </div>
        <div className="grid max-h-64 grid-cols-1 overflow-y-auto border border-foreground/20 sm:grid-cols-2">
          {visible.map((language) => {
            const isSource = isSourceLanguage(language, sourceLanguage)
            return (
              <label
                key={language.code}
                className={`flex items-center gap-3 border-b border-foreground/10 px-3 py-2 font-mono text-xs ${
                  isSource || disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-foreground/5"
                }`}
              >
                <input
                  type="checkbox"
                  checked={selected.has(language.code)}
                  disabled={isSource || disabled}
                  onChange={() => toggle(language.code)}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-foreground">{language.name}</span>
                  <span className="block truncate text-left text-[10px] text-muted-foreground" dir="auto">
                    {language.native}
                  </span>
                </span>
                {isSource && (
                  <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                    Source
                  </span>
                )}
              </label>
            )
          })}
          {visible.length === 0 && (
            <p className="p-4 font-mono text-xs text-muted-foreground">No matching languages.</p>
          )}
        </div>
      </div>
    </div>
  )
}
