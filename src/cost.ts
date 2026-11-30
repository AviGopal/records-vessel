// SPDX-License-Identifier: MIT
import { drainRefolds } from "./fold"
const lengthOf = (v: unknown): number => (JSON.stringify(v) ?? "").length, NAME_CHARS = 40
const name = (k: string): string => (k.length > NAME_CHARS ? `${k.slice(0, NAME_CHARS)}…` : k)
export const outline = (q: unknown): string => {
  if (typeof q !== "object" || q === null) return typeof q
  if (Array.isArray(q)) return "array"
  const fields = Object.entries(q as Record<string, unknown>).filter(([k]) => k !== "shape" && k !== "type").map(([k, v]) =>
    typeof v === "object" && v !== null && !Array.isArray(v) ? `${name(k)}{${Object.entries(v as Record<string, unknown>).map(([k2, v2]) => `${name(k2)}:${lengthOf(v2)}`).join(",")}}` : `${name(k)}:${lengthOf(v)}`)
  const shape = (q as { shape?: unknown }).shape
  return [typeof shape === "string" ? name(shape) : "-", ...fields].join(" ")
}
export type Cost = { ms: number; refolded: Array<{ fold: string; rows: number; ms: number }> }
export const costed = <T>(shape: string, query: unknown, run: () => T, log: (line: string) => void = console.log): T | (T & { cost: Cost }) => {
  drainRefolds(); const t0 = performance.now(), v = run(), folds = drainRefolds(), cost: Cost = { ms: Math.round(performance.now() - t0), refolded: folds }
  if (folds.length > 0) log(`[records] ${shape} took ${cost.ms} ms; refolded ${folds.map((f) => `${f.fold} ${f.ms} ms`).join(", ")} over ${folds[0]!.rows} rows; query ${outline(query)}`)
  return typeof v === "object" && v !== null && !Array.isArray(v) ? { ...(v as object), cost } as T & { cost: Cost } : v
}
