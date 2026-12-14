import { expect, test, type Page } from '@playwright/test'

const TRANSCRIPT = {
  languageCode: 'eng',
  languageProbability: 0.99,
  durationSecs: 5,
  segments: [
    { id: 1, start: 0.5, end: 2, text: 'Hello there.', speaker: 'speaker_0' },
    { id: 2, start: 2.1, end: 5, text: 'Good to see you.', speaker: 'speaker_1' },
  ],
}

function languageResult(code: string, text: string[]) {
  return {
    code,
    status: 'verified',
    counts: { passed: 2, corrected: 0, flagged: 0, unchecked: 0 },
    segments: TRANSCRIPT.segments.map((segment, index) => ({
      ...segment,
      text: text[index],
      check: 'passed',
      issues: [],
    })),
  }
}

const NEEDS_ATTENTION = {
  code: 'de',
  status: 'needs_attention',
  counts: { passed: 1, corrected: 0, flagged: 1, unchecked: 0 },
  segments: [
    { ...TRANSCRIPT.segments[0], text: 'Hallo.', check: 'passed', issues: [] },
    {
      ...TRANSCRIPT.segments[1],
      text: 'Schön, Sie zu sehen.',
      check: 'flagged',
      issues: [{ category: 'register', problem: 'Formal address does not fit this speaker.' }],
    },
  ],
}

async function stubApis(page: Page, translateBody: string) {
  const requests: Array<Record<string, unknown>> = []
  await page.route('**/api/openrouter/models', (route) =>
    route.fulfill({ json: { models: [{ id: 'test/model', name: 'Test Model' }] } })
  )
  await page.route('**/api/elevenlabs/transcribe', (route) => route.fulfill({ json: TRANSCRIPT }))
  await page.route('**/api/transcripts/translate', async (route) => {
    requests.push(route.request().postDataJSON())
    await route.fulfill({ contentType: 'application/x-ndjson', body: translateBody })
  })
  return requests
}

async function transcribe(page: Page) {
  await page.goto('/dashboard/transcribe')
  await page.getByLabel('Audio or video file').setInputFiles({
    name: 'interview.mp3',
    mimeType: 'audio/mpeg',
    buffer: Buffer.from('fake-audio'),
  })
  await page.getByRole('button', { name: 'TRANSCRIBE' }).click()
  await expect(page.getByTestId('detected-language')).toContainText('English')
}

test('transcribes, translates into a preset range and delivers text and timelines', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))

  const requests = await stubApis(
    page,
    [
      { type: 'progress', code: 'da', stage: 'translating', batch: 1, batches: 1 },
      { type: 'language_done', result: languageResult('da', ['Hej med dig.', 'Godt at se dig.']) },
      { type: 'language_done', result: NEEDS_ATTENTION },
      { type: 'language_done', result: { code: 'fi', status: 'failed', segments: [], counts: { passed: 0, corrected: 0, flagged: 0, unchecked: 0 }, error: 'OpenRouter returned 402: no credits' } },
      { type: 'done' },
    ]
      .map((event) => JSON.stringify(event))
      .join('\n') + '\n'
  )

  await transcribe(page)

  const output = page.getByTestId('transcript-output')
  await expect(output).toHaveText('Speaker 1: Hello there.\n\nSpeaker 2: Good to see you.')

  await page.getByRole('button', { name: '+ Nordics' }).click()
  await page.getByRole('checkbox', { name: /^Swedish/ }).uncheck()
  await page.getByRole('checkbox', { name: /^Norwegian/ }).uncheck()
  await page.getByRole('checkbox', { name: /^German/ }).check()
  await page.getByLabel('Notes for the agents').fill('Keep product names.')

  await page.getByRole('button', { name: 'TRANSLATE 3 LANGUAGES' }).click()

  await expect(page.getByTestId('agent-da')).toContainText('Check passed')
  await expect(page.getByTestId('agent-de')).toContainText('Needs attention')
  await expect(page.getByTestId('agent-fi')).toContainText('402')
  await expect(page.getByRole('button', { name: 'RETRY FAILED (1)' })).toBeVisible()

  expect(requests[0].targets).toEqual(['da', 'fi', 'de'])
  expect(requests[0].notes).toBe('Keep product names.')
  expect(requests[0].sourceLanguage).toBe('eng')

  // Plain text by default; subtitle downloads only once a timeline is asked for.
  await page.getByRole('button', { name: 'Danish', exact: true }).click()
  await expect(output).toHaveText('Speaker 1: Hej med dig.\n\nSpeaker 2: Godt at se dig.')
  await expect(page.getByRole('button', { name: 'SRT' })).toBeHidden()

  await page.getByLabel('Include timeline').check()
  await expect(output).toContainText('[00:00:00 → 00:00:02] Speaker 1: Hej med dig.')

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'SRT' }).click()
  expect((await download).suggestedFilename()).toBe('interview.da.srt')

  await page.getByLabel('Speaker labels').uncheck()
  await expect(output).toContainText('[00:00:02 → 00:00:05] Godt at se dig.')

  // A flagged segment is shown with the original and the reason.
  await page.getByRole('button', { name: /^German/ }).click()
  await expect(page.getByText('Still flagged')).toBeVisible()
  await expect(page.getByText('Formal address does not fit this speaker.')).toBeVisible()

  expect(errors).toEqual([])
})

test('does not offer the source language as a target', async ({ page }) => {
  await stubApis(page, '')
  await page.goto('/dashboard/transcribe')

  await page.getByRole('button', { name: '+ Americas' }).click()
  await page.getByLabel('Audio or video file').setInputFiles({
    name: 'a.mp3',
    mimeType: 'audio/mpeg',
    buffer: Buffer.from('x'),
  })
  await expect(page.getByRole('button', { name: 'TRANSLATE 4 LANGUAGES' })).toBeDisabled()

  await page.getByRole('button', { name: 'TRANSCRIBE' }).click()
  await expect(page.getByTestId('detected-language')).toContainText('English')

  // English was in the preset, but the audio turned out to be English.
  await expect(page.getByRole('checkbox', { name: /^English/ })).toBeDisabled()
  await expect(page.getByRole('checkbox', { name: /^English/ })).not.toBeChecked()
  await expect(page.getByRole('button', { name: 'TRANSLATE 3 LANGUAGES' })).toBeEnabled()
})

test('marks languages failed when the run ends early instead of spinning forever', async ({ page }) => {
  await stubApis(
    page,
    `${JSON.stringify({ type: 'progress', code: 'da', stage: 'reviewing', batch: 1, batches: 2 })}\n`
  )
  await transcribe(page)
  await page.getByRole('checkbox', { name: /^Danish/ }).check()
  await page.getByRole('button', { name: 'TRANSLATE 1 LANGUAGE' }).click()
  await expect(page.getByTestId('agent-da')).toContainText('Failed')
  await expect(page.getByTestId('agent-da')).toContainText('ended before this language finished')
})

test('shows a transcription error from the server', async ({ page }) => {
  await page.route('**/api/openrouter/models', (route) => route.fulfill({ json: { models: [] } }))
  await page.route('**/api/elevenlabs/transcribe', (route) =>
    route.fulfill({ status: 500, json: { error: 'Quota exceeded' } })
  )
  await page.goto('/dashboard/transcribe')
  await page.getByRole('button', { name: 'URL' }).click()
  await page.getByLabel('URL', { exact: true }).fill('https://example.com/a.mp4')
  await page.getByRole('button', { name: 'TRANSCRIBE' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'Quota exceeded' })).toBeVisible()
})
