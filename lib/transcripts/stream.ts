/**
 * Reads a newline-delimited JSON response, calling `onEvent` per complete line.
 * Lines can arrive split across network chunks, so partial ones are held back.
 */
export async function readNdjson<T>(
  response: Response,
  onEvent: (event: T) => void
): Promise<void> {
  if (!response.body) return
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) {
      if (line.trim()) onEvent(JSON.parse(line) as T)
    }
  }

  buffer += decoder.decode()
  if (buffer.trim()) onEvent(JSON.parse(buffer) as T)
}
