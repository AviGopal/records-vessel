// SPDX-License-Identifier: MIT
import { Refused } from "./dispatch"
import { liveOf } from "./fold"
import { DESCRIBED, DETECTOR, WALK } from "./shapes"
import type { Row } from "./store"

export const SUMMARY_INPUTS = {
  type: "object", required: ["shape", "summarize"], additionalProperties: false,
  "x-pure-read": true, "x-introspection": true,
  properties: {
    shape: { type: "string", minLength: 1, maxLength: 80, description: "The shape whose rows to count." },
    summarize: { type: "array", minItems: 1, maxItems: 8, items: { type: "string", minLength: 1, maxLength: 80 }, description: "The fields to count: dotted paths into a row (pointer.type); a list counts each element." },
    top: { type: "integer", minimum: 1, maximum: 20, description: "How many of the most common values to show per field." },
    selection_ref: { type: "string", description: "The walk's transport, ignored." },
    call_id: { type: "string", description: "The walk's transport, ignored." },
    input_refs: { type: "array", items: { type: "string" }, description: "The walk's transport, ignored." },
  },
} as const
export const SUMMARY_DESCRIPTION = "Counts what the rows of one shape hold, without returning any row: for each field in summarize (a dotted path such as pointer.type), how many distinct values it takes and its most common short values. Read it before changing code that keys on a field of rows, to see which values rows really carry. Summarize keys and types, not text: a value longer than 40 characters is counted as long, never shown."
export const SUMMARY_ANSWERS = "{shape, count, newest_seq, fields: {<path>: {distinct, missing, long, withheld, top: [[value, n], …]} | {refused}}, held?: false, served_by?: [vessel id, …]}: held false when records holds no row of the shape, with the vessels that serve it as a call"
export const READ_INPUTS = {
  type: "object", additionalProperties: false,
  "x-pure-read": true, "x-introspection": true,
  properties: {
    shape: { type: "string", minLength: 1, maxLength: 80, description: "Filter rows to this shape (e.g. selection, hop, failure, activity_template, gap)." },
    ids: { type: "array", items: { type: "string" }, description: "Fetch exact rows by id." },
    call_ids: { type: "array", items: { type: "string" }, description: "Fetch hop rows matching any of these call_id values." },
    refs_to: { type: "string", description: "Filter rows whose input_refs cite this row id." },
    where: { type: "object", additionalProperties: true, description: "Exact field equality filters on rows." },
    after_seq: { type: "integer", minimum: 0, description: "Return only rows with seq strictly greater than after_seq." },
    has: { type: "string", description: "Return only rows that carry this field." },
    latest_by: { type: "string", description: "Keep only the newest row for each distinct value of this field." },
    limit: { type: "integer", minimum: 1, maximum: 200, description: "Maximum number of newest rows to return." },
    stored: { type: "boolean", description: "When true, return raw stored rows without view enrichment." },
    head: { type: "boolean", description: "When true, return only { at_seq }." },
    selection_ref: { type: "string", description: "The walk's transport, ignored." },
    call_id: { type: "string", description: "The walk's transport, ignored." },
    input_refs: { type: "array", items: { type: "string" }, description: "The walk's transport, ignored." },
  },
} as const
export const READ_DESCRIPTION = "Reads shaped impulses from the WAL (records, traces, selections, hops, failures, activity_templates, schemas, gaps) narrowed by at least one of shape, ids, refs_to, where, or limit. Returns a recordReadResult impulse with the matching rows."
export const POSTERIOR_INPUTS = {
  type: "object", required: ["cells", "as_of_seq"], additionalProperties: false,
  "x-pure-read": true, "x-introspection": true,
  properties: {
    cells: { type: "array", minItems: 1, maxItems: 64, items: { type: "string", minLength: 1 }, description: "Selection, template, or context cells to fold posteriors for (e.g. run/<tplId>|..., produce/<shape>/<ch>|..., context|<target>|<shape>)." },
    as_of_seq: { type: "integer", minimum: 0, description: "Fold grades up to this sequence number." },
    psi: { type: "boolean", description: "When true, include successor representation psi maps." },
    selection_ref: { type: "string", description: "The walk's transport, ignored." },
    call_id: { type: "string", description: "The walk's transport, ignored." },
    input_refs: { type: "array", items: { type: "string" }, description: "The walk's transport, ignored." },
  },
} as const
export const POSTERIOR_DESCRIPTION = "Computes current Beta posteriors (alpha, beta, source level, optional psi) and grade tallies for the requested lattice cells as of as_of_seq."
const SHOWN_ROLES = new Set([WALK, DESCRIBED, DETECTOR]), NEVER = /^(writer|signature|by_key)$|key|token|secret|password|credential/i
const SUMMARY_KEYS = new Set(["type", ...Object.keys(SUMMARY_INPUTS.properties)]), TOP_MAX = SUMMARY_INPUTS.properties.top.maximum, FIELDS_MAX = SUMMARY_INPUTS.properties.summarize.maxItems
export const SHOWN_MAX = 40, SERVED_BY_MS = 1500
export type FieldSummary = { distinct: number; missing: number; long: number; withheld: number; top: Array<[string, number]> } | { refused: string }
export type Summary = { shape: string; count: number; newest_seq: number | null; fields: Record<string, FieldSummary>; held?: false; served_by?: string[] }
export const serveSummary = (rows: Row[], q: Record<string, unknown>): Summary => {
  const extra = Object.keys(q).filter((k) => !SUMMARY_KEYS.has(k))
  if (extra.length > 0) throw new Refused(`record_summary takes only shape, summarize and top: not ${extra.join(", ")}`)
  if (typeof q.shape !== "string" || !Array.isArray(q.summarize)) throw new Refused("record_summary needs shape and summarize")
  return summarize(rows, q.shape, q.summarize.map(String), q.top === undefined ? undefined : Number(q.top))
}
export const unheld = async <S extends Summary>(s: S, producers?: (shape: string) => Promise<string[] | undefined>, ms = SERVED_BY_MS): Promise<S> => {
  if (s.count > 0) return s
  const ids = producers === undefined ? undefined : await Promise.race([producers(s.shape).catch(() => undefined), Bun.sleep(ms).then(() => undefined)])
  return { ...s, held: false, ...(ids !== undefined ? { served_by: ids } : {}) }
}
const valuesAt = (row: unknown, path: string[]): unknown[] => {
  let at: unknown[] = [row]
  for (const key of path) at = at.flatMap((v) => (Array.isArray(v) ? v : [v])).flatMap((v) => (typeof v === "object" && v !== null && key in (v as object) ? [(v as Record<string, unknown>)[key]] : []))
  return at.flatMap((v) => (Array.isArray(v) ? v : [v]))
}
export const summarize = (rows: Row[], shape: string, fields: string[], top?: number): Summary => {
  const n = Math.min(Math.max(1, Math.floor(Number(top ?? TOP_MAX))), TOP_MAX), of = liveOf(rows).byShape.get(shape) ?? [], out: Record<string, FieldSummary> = Object.create(null) as Record<string, FieldSummary>
  for (const f of fields.slice(0, FIELDS_MAX).map(String)) {
    if (f.split(".").some((seg) => NEVER.test(seg))) { out[f] = { refused: "who wrote a row, or a key, is never summarized" }; continue }
    const counts = new Map<string, number>(); let missing = 0, long = 0, withheld = 0
    for (const r of of) {
      const vs = valuesAt(r, f.split(".")); if (vs.length === 0) { missing++; continue }
      if (!SHOWN_ROLES.has(String(r.role))) { withheld += vs.length; continue }
      for (const v of vs) { const shown = typeof v === "string" ? v : typeof v === "object" ? undefined : JSON.stringify(v); if (shown === undefined || shown.length > SHOWN_MAX) { long++; continue }; counts.set(shown, (counts.get(shown) ?? 0) + 1) }
    }
    out[f] = { distinct: counts.size, missing, long, withheld, top: [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n) }
  }
  return { shape, count: of.length, newest_seq: of.length > 0 ? of[of.length - 1]!.seq : null, fields: out }
}
