// SPDX-License-Identifier: MIT
const COLLECT_EVERY = 256 * 1024 * 1024
export async function rowsIn<T>(chunks: AsyncIterable<Uint8Array>, collect: () => void = () => Bun.gc(true), every = COLLECT_EVERY): Promise<T[]> {
  const out: T[] = [], decoder = new TextDecoder(); let open: string[] = [], read = 0
  const take = (text: string) => {
    let from = 0
    for (let nl = text.indexOf("\n"); nl !== -1; nl = text.indexOf("\n", from)) {
      const line = open.length === 0 ? text.slice(from, nl) : [...open, text.slice(from, nl)].join("")
      open = []; if (line.length > 0) out.push(JSON.parse(line) as T); from = nl + 1
    }
    if (from < text.length) open.push(text.slice(from))
  }
  for await (const chunk of chunks) { take(decoder.decode(chunk, { stream: true })); read += chunk.length; if (read >= every) { read = 0; collect() } }
  take(decoder.decode() + "\n"); return out
}
