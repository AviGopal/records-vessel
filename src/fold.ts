// SPDX-License-Identifier: MIT
import { ACTIVITY_TEMPLATE, ARM, CREDITS, DESCRIBED, DETECTOR, FAILURE, GAP, GAP_OBSERVATION, GIT_DIFF, HOLD_FACT, HOP, INFRA_WINDOW, LAND_VERDICT, OPERATOR, OUTCOME, OWNER, PERSON, PERSON_WAIT, PRIOR, SELECTION, SHAPE_SCHEMA, STABILITY, TREATED, WALK } from "./shapes"
import { deadlineAsks, declaredAsks, isAsk, isDeadline } from "./asks"
import type { Row } from "./store"
export type Post = { cell: string; alpha: number; beta: number }
export type PsiMap = Record<string, number>
export const LAPSE = "lapse"
export type Grade = { id: string; ok: boolean; r: number; judged: string; key: string; cells: Set<string>; weights: Map<string, number>; by: string; deadline: boolean; refused?: string; leafOnly?: boolean; episodeGapKey?: string; originId?: string }
export type Travel = { w_person: number; w_lapse: number; w_close: number; gamma: number; depth: number; w_check?: number; w_use_win?: number; promise_window?: number; prior_count?: number; surprise_threshold?: number; surprise_decay?: number; durability_window_s?: number }
export type Index = { byId: Map<string, Row>; sels: Map<string, Row>; made: Map<string, Row[]>; inputs: Map<string, Set<string>>; failed: Set<string>; childTemplates: Map<string, string[]> }
export type InfraWindow = { from: number; to: number; statuses: Set<number> }
export type Tally = { written: { answer: number; lapse: number; detector: number }; counted: { answer: number; lapse: number; detector: number }; refused: Record<string, number>; untargeted: number }
export type Refold = { fold: string; rows: number; ms: number }
const GIVEN = new Set([PERSON, OWNER, OPERATOR]), GRADERS = new Set([DESCRIBED, PERSON]), CROSSES = new Set([PERSON, DETECTOR])
const GRADE_SHAPES = new Set([OUTCOME, LAND_VERDICT]), NOT_THE_REQUEST = new Set([401, 403, 408, 429])
const DEFAULT_TEST_REASONS = ["named_tests_pass", "named_tests_absent", "suite_passes_again", "testgate_budget_recovered"]
const DEFAULT_TEST_CATEGORIES = ["failing_test", "typecheck_error"]
const BOUNDS: Record<"w_person" | "w_lapse" | "w_close" | "gamma" | "depth", [number, number]> = { w_person: [0, 10], w_lapse: [0, 10], w_close: [0, 10], gamma: [0, 1], depth: [0, 64] }
let said = ""
const shapeOf = (e: unknown): string => typeof e === "object" && e !== null ? String((e as { shape?: unknown }).shape) : String(e)
const refsOfRow = (r: Row | undefined): string[] => [r?.input_refs].flat().filter((x) => x !== undefined).map(String)
const headStr = (x: string, sep: string): string => { const i = x.indexOf(sep); return i < 0 ? x : x.slice(0, i) }
const move = (c: string): string => headStr(c, "|"), kindOf = (c: string): string => headStr(headStr(c, "|"), "/")
const asker = (c: string): string | undefined => c.split("|").slice(1).join("|").split(",").find((t) => t.startsWith("asker:"))
export const cellParts = (c: string): { move: string; asker: string | undefined } => ({ move: move(c), asker: asker(c) })
const boundIdsOf = (bound: unknown): string[] => bound == null ? [] : typeof bound === "string" ? [bound] : typeof bound !== "object" ? [] : (Array.isArray(bound) ? bound : typeof (bound as { id?: unknown }).id === "string" ? [bound] : Object.values(bound as Record<string, unknown>)).flatMap((v) => typeof v === "string" ? [v] : typeof (v as { id?: unknown } | null)?.id === "string" ? [String((v as { id: string }).id)] : [])
const gradeMeta = new WeakMap<Grade, { seq: number; t: string }>()
const pushTo = <K, V>(m: Map<K, V[]>, k: K, v: V): void => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]) }
const say = (line: string): void => { if (line !== said) console.log(`[records] ${line}`); said = line }
export const travelOf = (seen: Row[]): Travel | undefined => {
  const row = seen.filter((r) => r.shape === CREDITS && r.role === OWNER && String(r.target) === SELECTION).sort((a, b) => a.seq - b.seq).at(-1)
  if (row === undefined) { say("credits selection row absent: depth 0 only"); return undefined }
  const bad = (Object.keys(BOUNDS) as Array<keyof typeof BOUNDS>).find((k) => typeof row[k] !== "number" || !Number.isFinite(row[k]) || (row[k] as number) < BOUNDS[k][0] || (row[k] as number) > BOUNDS[k][1] || (k === "depth" && !Number.isInteger(row[k])))
  const id = String(row.id).replace(/[^A-Za-z0-9_.:-]/g, "?").slice(0, 64)
  if (bad !== undefined) { say(`credits selection row ${id} ignored: ${bad} missing or out of range; depth 0 only`); return undefined }
  const num = (v: unknown, lo: number, hi: number, int = false) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi && (!int || Number.isInteger(v))
  say(`credits selection row ${id} used`)
  return {
    w_person: Number(row.w_person), w_lapse: Number(row.w_lapse), w_close: Number(row.w_close), gamma: Number(row.gamma), depth: Number(row.depth),
    ...(num(row.w_check, 0, 10) ? { w_check: Number(row.w_check) } : {}), ...(num(row.promise_window, 1, 64, true) ? { promise_window: Number(row.promise_window) } : {}),
    ...(num(row.w_use_win, 0, 10) ? { w_use_win: Number(row.w_use_win) } : {}), ...(num(row.prior_count, 1e-9, 1000) ? { prior_count: Number(row.prior_count) } : {}),
    ...(num(row.surprise_threshold, 0, 20) ? { surprise_threshold: Number(row.surprise_threshold) } : {}), ...(num(row.surprise_decay, 0, 10) ? { surprise_decay: Number(row.surprise_decay) } : {}),
    ...(num(row.durability_window_s, 0, 1e9) ? { durability_window_s: Number(row.durability_window_s) } : {}),
  }
}
export const infraWindowsOf = (seen: Row[]): InfraWindow[] => {
  const latest = new Map<string, Row>(); for (const r of seen.filter((x) => x.shape === INFRA_WINDOW && x.role === OWNER).sort((a, b) => a.seq - b.seq)) latest.set(String(r.window_id ?? r.id), r)
  return [...latest.values()].filter((r) => r.retracted !== true).flatMap((r) => { const from = Number(r.from_seq), to = Math.min(Number(r.to_seq), r.seq), statuses = [r.statuses].flat().filter((x): x is number => typeof x === "number" && Number.isInteger(x)); return Number.isFinite(from) && Number.isFinite(to) && from <= to && statuses.length > 0 ? [{ from, to, statuses: new Set(statuses) }] : [] })
}
const inInfraWindow = (f: Row, windows: InfraWindow[]): boolean => windows.some((w) => f.seq >= w.from && f.seq <= w.to && w.statuses.has(Number(f.status)))
export const moveFailedIn = (windows: InfraWindow[]): ((r: Row) => boolean) => (r) => r.shape === FAILURE && r.role === WALK && r.kind !== "skip" && !inInfraWindow(r, windows)
const moveFailed = (seen: Row[]): ((r: Row) => boolean) => moveFailedIn(infraWindowsOf(seen))
const failedOf = (seen: Row[], sels: Map<string, Row>): Set<string> => new Set(seen.filter(moveFailed(seen)).filter((r) => sels.get(String(r.selection_ref))?.writer === r.writer).map((r) => String(r.selection_ref)))
// Non-equality extra maps kept outside Index so parityOf(kept, built) stays byte-equal.
const indexExtras = new WeakMap<Index, { hopBounds: Map<string, string[]>; toolRefs: Map<string, string[]> }>()
export const indexOf = (seen: Row[]): Index => {
  const byId = new Map(seen.map((r) => [r.id, r])), sels = new Map(seen.filter((r) => r.shape === SELECTION).map((r) => [r.id, r])), made = new Map<string, Row[]>(), toolRefs = new Map<string, string[]>(), hopBounds = new Map<string, string[]>()
  for (const r of seen) {
    if (typeof r.selection_ref === "string" && r.role === DESCRIBED && r.shape !== OUTCOME) pushTo(made, r.selection_ref, r)
    if (typeof r.selection_ref === "string" && r.role === WALK && r.shape !== SELECTION && r.shape !== FAILURE) { for (const ref of refsOfRow(r)) pushTo(toolRefs, r.selection_ref, ref); if (r.shape === HOP && r.bound !== undefined) for (const b of boundIdsOf(r.bound)) pushTo(hopBounds, r.selection_ref, b) }
  }
  const inputs = new Map<string, Set<string>>(); for (const s of seen.filter((r) => r.shape === SHAPE_SCHEMA && r.role === OWNER)) inputs.set(String(s.target), new Set([...(inputs.get(String(s.target)) ?? []), ...[s.inputs ?? []].flat().map(shapeOf)]))
  const childTemplates = new Map<string, string[]>()
  for (const h of seen.filter((x) => x.shape === HOP && x.role === WALK && x.phase === "ended" && typeof x.template_ref === "string").sort((a, b) => a.seq - b.seq)) { const sid = String(h.selection_ref), tid = h.template_ref as string, list = childTemplates.get(sid); if (list === undefined) childTemplates.set(sid, [tid]); else if (!list.includes(tid)) list.push(tid) }
  const idx: Index = { byId, sels, made, inputs, failed: failedOf(seen, sels), childTemplates }; indexExtras.set(idx, { hopBounds, toolRefs }); return idx
}
const indexes = new WeakMap<Row[], { n: number; at: Map<number, Index> }>()
const indexAt = (all: Row[], atSeq: number): Index => { let c = indexes.get(all); if (c === undefined || c.n !== all.length) { c = { n: all.length, at: new Map() }; indexes.set(all, c) }; return c.at.get(atSeq) ?? (() => { const i = indexOf(all.filter((r) => r.seq <= atSeq)); c.at.set(atSeq, i); return i })() }
const consumedOf = (index: Index): ((sel: Row) => string[]) => {
  const { byId, sels, made, inputs, failed, childTemplates } = index, extras = indexExtras.get(index)
  const okRun = (sid: unknown): Row | undefined => { const s = sels.get(String(sid)); return s !== undefined && String(s.a ?? "").startsWith("run/") && !failed.has(s.id) ? s : undefined }
  return (sel: Row): string[] => {
    const a = String(sel.a ?? ""), bounds = extras?.hopBounds.get(sel.id) ?? [], took = (sel.frontier as { id?: unknown } | undefined)?.id, tookId = took === undefined ? [] : [String(took)]
    if (a.startsWith("call/")) return [...new Set([...(typeof sel.from === "string" ? [sel.from] : tookId.length > 0 ? tookId : (extras?.toolRefs.get(sel.id) ?? [])), ...bounds])]
    if (a.startsWith("run/")) {
      const children = failed.has(sel.id) ? undefined : childTemplates.get(sel.id)
      return [...new Set([a.slice(4), ...(children ?? []), ...(typeof sel.from === "string" ? [sel.from] : tookId.length > 0 ? tookId : (extras?.toolRefs.get(sel.id) ?? [])), ...bounds])]
    }
    return (made.get(sel.id) ?? []).flatMap((p) => {
      const shown = new Set([p.input_refs].flat().map(String)), ins = inputs.get(String(p.shape)) ?? new Set<string>()
      const rows = [...[...shown].filter((id) => ins.has(String(byId.get(id)?.shape))), ...[p.uses ?? []].flat().map(String).filter((id) => shown.has(id))]
      return rows.filter((id) => byId.get(id)?.shape !== ACTIVITY_TEMPLATE || rows.some((x) => okRun(byId.get(x)?.selection_ref)?.a === `run/${id}`))
    })
  }
}
export const reached = (index: Index, start: string, t: Travel, origin: { by: string; r: number }, stopAt?: (row: Row) => boolean): Map<string, number> => {
  const crosses = origin.r === 0 || CROSSES.has(origin.by), { byId, sels, failed } = index, consumed = consumedOf(index), out = new Map<string, number>(), seenSel = new Set<string>([start])
  let level = [start]
  for (let k = 0; level.length > 0 && k <= t.depth; k++) {
    const next: string[] = []
    for (const id of level) {
      out.set(id, Math.pow(t.gamma, k))
      const sel = sels.get(id); if (sel === undefined) continue
      for (const x of consumed(sel)) {
        if (stopAt !== undefined && byId.get(x) !== undefined && stopAt(byId.get(x)!)) continue
        const p = byId.get(x)?.selection_ref
        if (typeof p === "string" && String(sels.get(p)?.a ?? "").startsWith("run/") && failed.has(p)) continue
        const from = sel.root, to = sels.get(String(p))?.root
        if (!crosses && typeof from === "string" && typeof to === "string" && from !== to) continue
        if (typeof p === "string" && sels.has(p) && !seenSel.has(p) && (sels.get(p)?.seq ?? Infinity) < sel.seq) { seenSel.add(p); next.push(p) }
      }
    }
    level = next
  }
  return out
}
export const personWait = (seen: Row[], byId: Map<string, Row>) => {
  const persons = seen.filter((p) => p.role === PERSON), waits = seen.filter((f) => f.shape === FAILURE && f.role === WALK && f.waits_for === "person")
  const about = (p: Row, root: string): boolean => refsOfRow(p).includes(root) || refsOfRow(p).some((id) => refsOfRow(byId.get(id)).includes(root))
  const waitingAt = (root: string, at: number): boolean => {
    const w = waits.filter((f) => f.seq < at && String(byId.get(String(f.selection_ref))?.root) === root).sort((x, y) => x.seq - y.seq).at(-1)
    return w !== undefined && !persons.some((p) => p.seq > w.seq && p.seq <= at && about(p, root))
  }
  return { persons, about, waitingAt }
}
export const openPersonWaits = (seen: Row[]): Row[] => {
  const byId = new Map(seen.map((r) => [r.id, r])), { waitingAt } = personWait(seen, byId), at = seen.reduce((m, r) => Math.max(m, r.seq), 0) + 1, latest = new Map<string, Row>()
  for (const f of seen.filter((r) => r.shape === FAILURE && r.role === WALK && r.waits_for === "person").sort((x, y) => x.seq - y.seq)) { const root = byId.get(String(f.selection_ref))?.root; if (typeof root === "string") latest.set(root, f) }
  return [...latest.entries()].filter(([root]) => waitingAt(root, at)).map(([root, f]) => ({ shape: PERSON_WAIT, id: `${PERSON_WAIT}:${f.id}`, writer: "records", role: "records", root, waits_for: "person", seq: f.seq, t: f.t, selection_ref: f.selection_ref, input_refs: [f.id], tree: typeof f.tree === "string" ? f.tree : null, repo: typeof f.repo === "string" ? f.repo : null }) as Row).sort((x, y) => x.seq - y.seq)
}
export const outcomeSchemaOf = (() => {
  const byList = new WeakMap<Row[], { n: number; schema: Row | undefined }>()
  return (all: Row[]): Row | undefined => { const c = byList.get(all); if (c !== undefined && c.n === all.length) return c.schema; const schema = all.filter((x) => x.shape === SHAPE_SCHEMA && x.role === OWNER && String(x.target) === OUTCOME && !x.variant).sort((a, b) => a.seq - b.seq).at(-1); byList.set(all, { n: all.length, schema }); return schema }
})()
export const promises = (all: Row[], r: Row | undefined): boolean => r !== undefined && [outcomeSchemaOf(all)?.evidence ?? []].flat().some((e) => typeof e === "object" && e !== null && (e as { shape?: unknown }).shape === r.shape && typeof (e as { deferred_by?: unknown }).deferred_by === "string" && r[(e as { deferred_by: string }).deferred_by] != null)
const latestOf = (gs: Grade[]): Grade[] => [...new Map(gs.filter((k) => k.ok).map((k) => [k.key, k])).values()]
const creditWeights = (index: Index, startId: string, t: Travel | undefined, origin: { by: string; r: number }, stopAt?: (r: Row) => boolean): Map<string, number> => {
  const weights = new Map<string, number>(), { byId, sels, failed } = index
  for (const [id, g] of t === undefined ? new Map([[startId, 1]]) : reached(index, startId, t, origin, stopAt)) { const x = byId.get(id); if (x !== undefined && x.shape === SELECTION && String(x.arm) === TREATED && !failed.has(id)) weights.set(String(sels.get(id)?.cell), Math.max(weights.get(String(sels.get(id)?.cell)) ?? 0, g)) }
  return weights
}
const gradesOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const seen = all.filter((r) => r.seq <= atSeq), byId = new Map(seen.map((r) => [r.id, r])), declared = declaredAsks(seen)
  const sels = new Map(seen.filter((r) => r.shape === SELECTION).map((r) => [r.id, r])), treated = (id: unknown) => String(sels.get(String(id))?.arm) === TREATED
  const entries: unknown[] | undefined = outcomeSchemaOf(seen) ? [outcomeSchemaOf(seen)!.context ?? []].flat() : undefined
  const matches = (r: Row, e: unknown): boolean => typeof e === "string" ? r.shape === e
    : typeof e === "object" && e !== null && r.shape === String((e as { shape?: unknown }).shape) &&
      Object.entries((e as { where?: Record<string, unknown> }).where ?? {}).every(([k, v]) => Array.isArray(v) ? v.includes(r[k]) : r[k] === v)
  const gradable = (r: Row) => entries === undefined || entries.some((e) => matches(r, e))
  const travel = travelOf(seen), given = (r: Row) => (entries ?? []).some((e) => typeof e === "object" && e !== null && "where" in e && matches(r, e))
  let index: Index | undefined; const idx = () => (index ??= indexAt(all, atSeq))
  const { persons, about, waitingAt } = personWait(seen, byId), graded = persons.filter((p) => typeof p.r === "number" && Number.isFinite(p.r))
  const overtaken = (req: string, at: number) => graded.some((p) => p.seq > at && about(p, req))
  let deadlines: Map<string, Row> | undefined
  const firstDeadline = (ask: string): number | undefined => {
    if (deadlines === undefined) {
      deadlines = new Map()
      for (const r of seen) if (r.role === DESCRIBED && typeof r.within_ms === "number" && typeof r.at === "number")
        for (const a of refsOfRow(r)) { const had = deadlines.get(a); if (had === undefined || r.seq < had.seq) deadlines.set(a, r) }
    }
    return deadlines.get(ask)?.at as number | undefined
  }
  const exempt = (o: Row, j: Row | undefined): boolean => {
    if (o.role === PERSON || j === undefined || !promises(seen, j)) return false
    const asks = refsOfRow(j).filter((id) => isAsk(byId.get(id), declared))
    return asks.length > 0 && asks.every((ask) => { const at = firstDeadline(ask); return at === undefined || at > Date.parse(String(o.t)) })
  }
  const real = seen.filter((r) => r.shape === OUTCOME && GRADERS.has(r.role) && r.seq <= asOf).map((o): Grade => {
    const saw = [o.input_refs].flat().map((id) => byId.get(String(id)))
    const answers = saw.filter((r) => r !== undefined && r.role === DESCRIBED && r.shape !== OUTCOME && gradable(r))
    const named = [o.evidence_refs].flat().filter((id) => id !== undefined).map(String)
    const judged = named.length > 0 ? answers.filter((a) => named.includes(String(a?.id))) : answers, j = judged[0], s = sels.get(String(j?.selection_ref))
    const ours = o.role === PERSON || [j?.input_refs].flat().some((id) => saw.some((r) => r !== undefined && r.id === String(id) && GIVEN.has(r.role)))
    const clean = saw.every((r) => r !== undefined && (GIVEN.has(r.role) || answers.includes(r) || given(r)))
    const r = Number(o.r), deadline = j !== undefined && typeof j.within_ms === "number" && typeof j.at === "number", timely = !deadline || (r === 0 && Date.parse(String(o.t)) >= Number(j?.at)), lapse = deadline && r === 0 && timely
    const refused = !(typeof o.r === "number" && Number.isFinite(r) && r >= 0 && r <= 1) ? "r" : judged.length !== 1 || !ours ? "judged"
      : s === undefined || !treated(s.id) || (o.role !== PERSON && !treated(o.selection_ref)) ? "untreated" : exempt(o, j) ? "exempt"
      : o.role !== PERSON && !(clean || lapse) ? "unclean" : !timely ? "untimely" : deadline && o.role !== PERSON ? "by_rule"
      : lapse && refsOfRow(j).some((req) => overtaken(req, o.seq)) ? "person_later" : lapse && refsOfRow(j).some((req) => waitingAt(req, o.seq)) ? "person_wait" : undefined
    const weights = refused === undefined && s !== undefined ? creditWeights(idx(), s.id, travel, { by: String(o.role), r }) : new Map<string, number>()
    return { id: o.id, ok: refused === undefined, r, judged: String(j?.id), key: `${o.writer}|${j?.id}`, cells: new Set(weights.keys()), weights, by: String(o.role), deadline, ...(refused ? { refused } : {}) }
  })
  const timeline = seen.filter((r) => r.seq <= asOf).sort((a, b) => a.seq - b.seq), times = timeline.map((r) => Date.parse(String(r.t))), now = times.at(-1) ?? NaN
  const firstAtOrAfter = (at: number): Row | undefined => { let lo = 0, hi = times.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid] >= at) hi = mid; else lo = mid + 1 }; return timeline[lo] }
  const counted = new Set(real.filter((g) => g.ok).map((g) => g.judged)), asksOf = (r: Row | undefined) => refsOfRow(r).filter((id) => isAsk(byId.get(id), declared))
  const reachedAsks = new Set(latestOf(real).filter((g) => (g.r === 1 && g.by === PERSON && !promises(seen, byId.get(g.judged))) || (g.r === 0 && g.deadline)).flatMap((g) => asksOf(byId.get(g.judged))))
  const lapsedAsks = new Set<string>(), derived: Grade[] = []
  for (const due of timeline) {
    const asks = deadlineAsks(due, (id) => byId.get(id), declared).filter((ask) => !reachedAsks.has(ask) && !lapsedAsks.has(ask))
    if (asks.length === 0 || !(Number(due.at) < now) || counted.has(due.id)) continue
    const at = firstAtOrAfter(Number(due.at)); if (at === undefined) continue
    const s = sels.get(String(due.selection_ref))
    const refused = s === undefined || !treated(s.id) ? "untreated" : asks.some((ask) => overtaken(ask, at.seq)) ? "person_later" : asks.some((ask) => waitingAt(ask, at.seq - 0.5)) ? "person_wait" : undefined
    const weights = refused === undefined && s !== undefined ? creditWeights(idx(), s.id, travel, { by: LAPSE, r: 0 }) : new Map<string, number>()
    const g: Grade = { id: `lapse:${due.id}`, ok: refused === undefined, r: 0, judged: due.id, key: `lapse|${due.id}`, cells: new Set(weights.keys()), weights, by: LAPSE, deadline: true, ...(refused ? { refused } : {}) }
    gradeMeta.set(g, { seq: at.seq, t: String(at.t ?? "") })
    derived.push(g)
    if (refused === undefined) for (const ask of asks) lapsedAsks.add(ask)
  }
  return [...real, ...derived]
}
export const closerRed = (r: Row): boolean => typeof ((r.meta ?? {}) as { closer_evidence?: { count?: unknown } }).closer_evidence?.count === "string" && /(^|, )0*[1-9][0-9]* fail(,|$)/.test(String((r.meta as { closer_evidence: { count: string } }).closer_evidence.count))
export const blames = (f: Record<string, unknown>): "request" | "callee" | "walk" => f.ends === "stall" ? "request" : f.kind !== undefined ? "walk" : (f.waits_for === "person" || (typeof f.unserved === "string" && f.unserved !== "")) ? "callee" : typeof f.status === "number" && (f.status === 200 || (f.status >= 400 && f.status < 500 && !NOT_THE_REQUEST.has(f.status))) ? "request" : "callee"
const blamed = (f: Row): string => typeof f.blames === "string" ? f.blames : (f.kind === undefined && typeof f.status === "number" && f.status !== 200 && blames(f) === "request" ? "request" : "callee")
const holdPrefixesOf = (seen: Row[]): string[] => {
  const latest = new Map<string, Row>()
  for (const r of seen.filter((x) => x.shape === HOLD_FACT && x.role === OWNER).sort((a, b) => a.seq - b.seq)) if (typeof r.reason_prefix === "string" && r.reason_prefix !== "") latest.set(r.reason_prefix, r)
  return [...latest.values()].filter((r) => r.retired !== true && typeof r.fact === "object" && r.fact !== null && !Array.isArray(r.fact)).map((r) => String(r.reason_prefix))
}
const isActionableGapRow = (g: Row, factPrefixes: string[]): boolean => {
  const m = (g.meta ?? {}) as { check_runnable?: unknown; operator_hold?: unknown; operator_hold_reason?: unknown }
  if (g.status !== "open" || g.walkable === false || g.check_runnable === false || m.check_runnable === false) return false
  return !(g.operator_hold === true || m.operator_hold === true) || factPrefixes.some((p) => String(g.operator_hold_reason ?? m.operator_hold_reason ?? "").startsWith(p))
}
const moveFailuresOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const seen = all.filter((r) => r.seq <= atSeq), windows = infraWindowsOf(seen), sels = new Map(seen.filter((r) => r.shape === SELECTION).map((r) => [r.id, r])), byId = new Map(seen.map((r) => [r.id, r])), failedIds = failedOf(seen, sels)
  const selsByRoot = new Map<string, Row[]>(), childTplsBySel = new Map<string, Set<string>>()
  for (const s of sels.values()) if (String(s.arm) === TREATED && typeof s.root === "string") pushTo(selsByRoot, s.root, s)
  for (const h of seen) if (h.shape === HOP && h.role === WALK && typeof h.template_ref === "string") { const sid = String(h.selection_ref), set = childTplsBySel.get(sid) ?? new Set<string>(); set.add(h.template_ref); childTplsBySel.set(sid, set) }
  const out = new Map<string, Grade>()
  for (const f of seen.filter((r) => r.shape === FAILURE && r.role === WALK && r.seq <= asOf)) {
    const s = sels.get(String(f.selection_ref)); if (s === undefined || String(s.arm) !== TREATED || s.writer !== f.writer || blamed(f) !== "request" || inInfraWindow(f, windows)) continue
    if (String(s.a ?? "").startsWith("produce/") && Array.isArray(f.context_gap) && f.context_gap.length > 0) continue
    const asked = s.from === undefined ? undefined : byId.get(String(s.from)), wrote = asked === undefined ? undefined : sels.get(String(asked.selection_ref))
    const chose = wrote !== undefined && String(wrote.arm) === TREATED && wrote.writer === f.writer ? wrote : s, a = String(s.a ?? "")
    const leafOnly = typeof s.root === "string" && (wrote !== undefined || a.startsWith("run/")) && (selsByRoot.get(s.root) ?? []).some((x) => x.writer === s.writer && x.seq > f.seq && x.seq <= asOf && x.a === s.a && !failedIds.has(x.id))
    const base = { id: f.id, ok: true, r: 0, by: WALK, deadline: false, ...(leafOnly ? { leafOnly: true } : {}) }
    out.set(s.id, { ...base, judged: chose.id, key: `fail|${s.id}`, cells: new Set([String(chose.cell)]), weights: new Map([[String(chose.cell), 1]]) })
    const mint = a.startsWith("run/") ? byId.get(a.slice(4)) : undefined, writer = mint?.shape === ACTIVITY_TEMPLATE ? sels.get(String(mint.selection_ref)) : undefined
    if (writer !== undefined && String(writer.arm) === TREATED) out.set(`mint|${s.id}`, { ...base, judged: writer.id, key: `mint|${s.id}`, cells: new Set([String(writer.cell)]), weights: new Map([[String(writer.cell), 1]]) })
    if (a.startsWith("run/")) for (const tid of childTplsBySel.get(s.id) ?? []) {
      const ct = byId.get(tid), cw = ct?.shape === ACTIVITY_TEMPLATE ? sels.get(String(ct.selection_ref)) : undefined
      if (cw !== undefined && String(cw.arm) === TREATED) out.set(`mint-child|${s.id}|${tid}`, { ...base, judged: cw.id, key: `mint-child|${s.id}|${tid}`, cells: new Set([String(cw.cell)]), weights: new Map([[String(cw.cell), 1]]) })
    }
  }
  const factPrefixes = holdPrefixesOf(seen), gapsById = new Map<string, Row[]>(), cwRows = seen.filter((x) => x.shape === "change_wanted" && x.role === DESCRIBED).sort((a, b) => a.seq - b.seq)
  for (const r of seen.filter((x) => x.shape === GAP && x.role === DETECTOR && x.gap_id !== undefined).sort((a, b) => a.seq - b.seq)) pushTo(gapsById, String(r.gap_id), r)
  for (const r of seen.filter((x) => x.shape === "request" && x.role === DESCRIBED && x.seq <= asOf)) {
    if (typeof r.none !== "string" || r.none === "" || r.pointer != null) continue
    const s = sels.get(String(r.selection_ref)); if (s === undefined || String(s.arm) !== TREATED || inInfraWindow(r, windows) || typeof s.root !== "string") continue
    const rootRow = byId.get(s.root); if (rootRow?.shape !== GAP || rootRow.role !== DETECTOR || rootRow.gap_id === undefined) continue
    const hist = (gapsById.get(String(rootRow.gap_id)) ?? []).filter((g) => g.seq < r.seq), latest = hist.at(-1); if (latest === undefined || !isActionableGapRow(latest, factPrefixes)) continue
    let prevClose = 0; for (const g of hist) if (g.status !== "open") prevClose = g.seq
    const epIds = new Set<string>([s.root, ...hist.filter((g) => g.seq > prevClose).map((g) => g.id)]); let latestCw: Row | undefined
    for (const cw of cwRows) { if (cw.seq >= r.seq) break; if (cw.seq > prevClose && ((typeof cw.root === "string" && epIds.has(cw.root)) || refsOfRow(cw).some((id) => epIds.has(id)))) latestCw = cw }
    if (latestCw?.wanted !== false) out.set(`none|${s.id}`, { id: r.id, ok: true, r: 0, judged: s.id, key: `none|${s.id}`, cells: new Set([String(s.cell)]), weights: new Map([[String(s.cell), 1]]), by: WALK, deadline: false })
  }
  for (const f of seen.filter((r) => r.shape === FAILURE && r.role === WALK && r.seq <= asOf && (r.kind === "skip" || r.kind === "unbound"))) {
    const s = sels.get(String(f.selection_ref)), t = byId.get(String(f.template_ref)), wrote = t?.shape === ACTIVITY_TEMPLATE ? sels.get(String(t.selection_ref)) : undefined
    if (s === undefined || s.writer !== f.writer || wrote === undefined || String(wrote.arm) !== TREATED) continue
    for (const h of [f.unbound].flat().filter((x): x is string => typeof x === "string" && x !== "")) {
      const key = `unbound|${String(s.root ?? s.id)}|${t!.id}|${h}`
      if (!out.has(key)) out.set(key, { id: f.id, ok: true, r: 0, judged: wrote.id, key, cells: new Set([String(wrote.cell)]), weights: new Map([[String(wrote.cell), 1]]), by: WALK, deadline: false })
    }
  }
  return [...out.values()]
}
const gapObservationsOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const seen = all.filter((r) => r.seq <= atSeq)
  const startedRecheck = new Map(seen.filter((r) => r.shape === HOP && r.role === WALK && r.phase === "started" && r.pointer_type === "gap_recheck").map((r) => [String(r.call_id), r]))
  const endedRecheck = seen.filter((r) => r.shape === HOP && r.role === WALK && r.phase === "ended" && r.seq <= asOf && startedRecheck.has(String(r.call_id))).sort((a, b) => a.seq - b.seq)
  const detOpObs = seen.filter((r) => r.shape === GAP_OBSERVATION && r.role === DETECTOR && r.operational_verified === true && r.seq <= asOf).sort((a, b) => a.seq - b.seq)
  if (endedRecheck.length === 0 && detOpObs.length === 0) return []
  const sels = new Map(seen.filter((r) => r.shape === SELECTION && String(r.arm) === TREATED).map((r) => [r.id, r])), failed = failedOf(seen, sels), t = travelOf(seen)
  const startedLand = new Map(seen.filter((r) => r.shape === HOP && r.role === WALK && r.phase === "started" && r.pointer_type === "git_land").map((r) => [String(r.call_id), r]))
  const endedLand = new Map(seen.filter((r) => r.shape === HOP && r.role === WALK && r.phase === "ended" && startedLand.has(String(r.call_id))).map((r) => [String(r.call_id), r]))
  const byGap = new Map<string, Row[]>(), epOf = (gRows: Row[], latestGap: Row) => {
    let since = 0, epSince = 0, epRows: Row[] = [], epOpen: string[] = []
    for (const gr of gRows) { if (gr.status === "open") { if (closerRed(gr)) since = gr.seq; epRows.push(gr); epOpen.push(gr.id); epSince = since } else { epRows.push(gr); epSince = since; if (gr.id !== latestGap.id) { since = gr.seq; epRows = []; epOpen = [] } } }
    return { epSince, epIds: new Set(epRows.map((r) => r.id)), epOpen, hasRepo: epRows.some((r) => typeof r.repo === "string" && r.repo !== "") }
  }
  for (const r of seen.filter((x) => x.shape === GAP && x.role === DETECTOR && x.gap_id !== undefined).sort((a, b) => a.seq - b.seq)) pushTo(byGap, String(r.gap_id), r)
  const landVerdicts = seen.filter((r) => r.shape === LAND_VERDICT && r.role === DESCRIBED), seenPair = new Map<string, number>(), idx = indexAt(all, atSeq)
  const stopAtGrader = (row: Row) => GRADE_SHAPES.has(String(row.shape)), out: Grade[] = []
  for (const eh of endedRecheck) {
    const st = startedRecheck.get(String(eh.call_id))!, s = sels.get(String(st.selection_ref)), obs = eh.output as Record<string, unknown> | undefined
    if (s === undefined || failed.has(s.id) || typeof obs !== "object" || obs === null || obs.shape !== GAP_OBSERVATION) continue
    const landCallId = String(obs.land_call_id ?? obs.call_id ?? ""), commit = String(obs.commit ?? ""), gapId = String(obs.gap_id ?? "")
    if (landCallId === "" || commit === "" || gapId === "") continue
    const allGapRows = byGap.get(gapId) ?? [], gRows = allGapRows.filter((r) => r.seq <= eh.seq), latestGap = gRows.at(-1); if (latestGap === undefined) continue
    const pairKey = `${landCallId}|${commit}`, prevGapSeq = seenPair.get(pairKey)
    if (prevGapSeq !== undefined && latestGap.seq <= prevGapSeq) { out.push({ id: eh.id, ok: true, r: 0, judged: s.id, key: `recheck-repeat|${eh.id}`, cells: new Set([String(s.cell)]), weights: new Map([[String(s.cell), 1]]), by: "recheck", deadline: false, leafOnly: true }); continue }
    const { epSince, epIds, epOpen } = epOf(gRows, latestGap), le = endedLand.get(landCallId), ls = startedLand.get(landCallId), landSel = ls === undefined ? undefined : sels.get(String(ls.selection_ref)), landOut = (le?.output ?? {}) as Record<string, unknown>
    const landInEp = landSel !== undefined && !failed.has(landSel.id) && landSel.seq > epSince && landSel.seq < eh.seq && (epIds.has(String(landSel.root)) || [landSel.pool_refs, landSel.input_refs].flat().map(String).some((id) => epIds.has(id))) && le !== undefined && le.seq <= eh.seq && String(landOut.head ?? "") === commit
    const landedTree = String(landOut.tree ?? ""), episodeGapKey = `${gapId}|${epOpen[0] ?? latestGap.id}`
    const calibrateVerdicts = (actualFixed: boolean) => { if (t?.w_check === undefined || t.w_check === 0 || landedTree === "") return; for (const lv of landVerdicts) { if (lv.seq > eh.seq || String(lv.tree ?? "") !== landedTree) continue; const lvSel = sels.get(String(lv.selection_ref)), lvR = Number(lv.r); if (lvSel === undefined || failed.has(lvSel.id) || !(lvR === 0 || lvR === 1) || (!actualFixed && lvR !== 1)) continue; out.push({ id: lv.id, ok: true, r: actualFixed ? (lvR === 1 ? 1 : 0) : 0, judged: lvSel.id, key: `verdictCal|${eh.id}|${lv.id}`, cells: new Set([String(lvSel.cell)]), weights: new Map([[String(lvSel.cell), t.w_check]]), by: "verdict_cal", deadline: false }) } }
    if (obs.on_branch === true && obs.range_is_walks === true && obs.check_files_untouched === true && obs.before === "failed" && obs.after === "passed" && landInEp) {
      seenPair.set(pairKey, latestGap.seq)
      const weights = creditWeights(idx, landSel!.id, t, { by: DETECTOR, r: 1 }, stopAtGrader); weights.set(String(s.cell), Math.max(weights.get(String(s.cell)) ?? 0, 1))
      out.push({ id: latestGap.id, originId: eh.id, ok: true, r: 1, judged: landSel!.id, key: `gapObs|${eh.id}`, cells: new Set(weights.keys()), weights, by: DETECTOR, deadline: false, episodeGapKey })
      calibrateVerdicts(true)
      const durWinS = t?.durability_window_s
      if (durWinS !== undefined && durWinS > 0) {
        const closedSeq = allGapRows.find((r) => r.seq >= eh.seq && r.seq <= asOf && r.status !== "open")?.seq, ehMs = Date.parse(String(eh.t ?? ""))
        const reopen = allGapRows.find((r) => r.seq > eh.seq && r.seq <= asOf && r.status === "open" && ((closedSeq !== undefined && r.seq > closedSeq) || closerRed(r)) &&
          ((Number.isFinite(ehMs) && Number.isFinite(Date.parse(String(r.t ?? "")))) ? (Date.parse(String(r.t)) - ehMs) <= durWinS * 1000 : true))
        if (reopen !== undefined) { const dw = creditWeights(idx, landSel!.id, t, { by: DETECTOR, r: 0 }, stopAtGrader); out.push({ id: reopen.id, ok: true, r: 0, judged: landSel!.id, key: `durability|${eh.id}|${reopen.id}`, cells: new Set(dw.keys()), weights: dw, by: DETECTOR, deadline: false, episodeGapKey }) }
      }
    } else if (obs.on_branch === true && obs.range_is_walks === true && (obs.check_files_untouched === false || (obs.before === "failed" && obs.after === "failed")) && landInEp) {
      seenPair.set(pairKey, latestGap.seq)
      const weights = creditWeights(idx, landSel!.id, t, { by: DETECTOR, r: 0 }, stopAtGrader)
      out.push({ id: latestGap.id, originId: eh.id, ok: true, r: 0, judged: landSel!.id, key: `gapObs|${eh.id}`, cells: new Set(weights.keys()), weights, by: DETECTOR, deadline: false, episodeGapKey })
      calibrateVerdicts(false)
    } else {
      const refused = obs.before === "not_reproduced" ? "not_reproduced" : (obs.before === "not_runnable" || obs.after === "not_runnable") ? "not_runnable" : "unclean"
      if (refused !== "not_runnable") seenPair.set(pairKey, latestGap.seq)
      out.push({ id: latestGap.id, ok: false, r: 1, judged: latestGap.id, key: `gapObs|${eh.id}`, cells: new Set(), weights: new Map(), by: DETECTOR, deadline: false, refused })
    }
  }
  for (const obs of detOpObs) {
    if (obs.before !== "failed" || obs.after !== "passed") continue
    const gapId = String(obs.gap_id ?? ""), opSelId = String(obs.verified_selection_ref ?? ""); if (gapId === "" || opSelId === "") continue
    const gRows = (byGap.get(gapId) ?? []).filter((r) => r.seq <= obs.seq), latestGap = gRows.at(-1); if (latestGap === undefined) continue
    const { epSince, epIds, epOpen, hasRepo } = epOf(gRows, latestGap), opKey = `op|${gapId}|${epOpen[0] ?? latestGap.id}`, opSel = sels.get(opSelId)
    if (hasRepo || seenPair.has(opKey) || opSel === undefined || failed.has(opSel.id) || !(opSel.seq > epSince && opSel.seq < obs.seq)) continue
    if (!(epIds.has(String(opSel.root)) || [opSel.pool_refs, opSel.input_refs].flat().map(String).some((id) => epIds.has(id)))) continue
    if (!seen.some((h) => h.shape === HOP && h.role === WALK && h.phase === "ended" && h.selection_ref === opSel.id && h.seq <= obs.seq)) continue
    seenPair.set(opKey, latestGap.seq)
    const weights = creditWeights(idx, opSel.id, t, { by: DETECTOR, r: 1 }, stopAtGrader)
    out.push({ id: latestGap.id, originId: obs.id, ok: true, r: 1, judged: opSel.id, key: `gapObs|${obs.id}`, cells: new Set(weights.keys()), weights, by: DETECTOR, deadline: false, episodeGapKey: `${gapId}|${epOpen[0] ?? latestGap.id}` })
  }
  return out
}
const landGradesOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const seen = all.filter((r) => r.seq <= atSeq), t = travelOf(seen); if (t === undefined) return []
  const byId = new Map(seen.map((r) => [r.id, r])), sels = new Map(seen.filter((r) => r.shape === SELECTION).map((r) => [r.id, r])), idx = indexAt(all, atSeq), out = new Map<string, Grade>()
  for (const v of seen.filter((r) => r.shape === LAND_VERDICT && r.role === PERSON && r.seq <= asOf).sort((a, b) => a.seq - b.seq)) {
    const r = Number(v.r); if (!(r === 0 || r === 1)) continue
    const diff = [v.input_refs].flat().map((id) => byId.get(String(id))).find((x) => x !== undefined && x.shape === GIT_DIFF && x.role === WALK)
    const made = diff === undefined ? undefined : sels.get(String(diff.selection_ref))
    if (made === undefined || String(made.arm) !== TREATED || (r === 1 && diff!.truncated === true) || String(v.tree) !== String(diff!.tree)) continue
    const weights = creditWeights(idx, made.id, t, { by: PERSON, r }, (row) => GRADE_SHAPES.has(String(row.shape))), key = `land|${String(diff!.tree ?? diff!.id)}`
    out.set(key, { id: v.id, ok: true, r, judged: made.id, key, cells: new Set(weights.keys()), weights, by: PERSON, deadline: false })
  }
  return [...out.values()]
}
const unconsumedSupersededOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const seen = all.filter((r) => r.seq <= atSeq), t = travelOf(seen); if (t?.w_check === undefined || t.w_check === 0) return []
  const index = indexAt(all, atSeq), consumed = consumedOf(index), { sels, failed } = index, consumedIds = new Set<string>()
  for (const s of sels.values()) if (s.seq <= asOf && !failed.has(s.id)) for (const id of consumed(s)) consumedIds.add(id)
  const latestByRootShape = new Map<string, number>(), produced: Array<{ d: Row; s: Row; rk: string }> = []
  for (const d of seen) {
    if (d.seq > asOf || d.role !== DESCRIBED || GRADE_SHAPES.has(String(d.shape)) || d.shape === "answer" || isDeadline(d)) continue
    const s = sels.get(String(d.selection_ref)); if (s === undefined || String(s.arm) !== TREATED || failed.has(s.id) || typeof s.root !== "string") continue
    const rk = `${s.root}\0${String(d.shape)}`; latestByRootShape.set(rk, Math.max(latestByRootShape.get(rk) ?? 0, d.seq)); produced.push({ d, s, rk })
  }
  return produced.filter(({ d, rk }) => (latestByRootShape.get(rk) ?? 0) > d.seq && !consumedIds.has(d.id)).map(({ d, s }) => ({ id: d.id, ok: true, r: 0, judged: s.id, key: `superseded|${d.id}`, cells: new Set([String(s.cell)]), weights: new Map([[String(s.cell), t.w_check!]]), by: "superseded", deadline: false, leafOnly: true }))
}
const consumedUseOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const seen = all.filter((r) => r.seq <= atSeq), t = travelOf(seen); if (t?.w_use_win === undefined || !(t.w_use_win > 0)) return []
  const index = indexAt(all, atSeq), consumed = consumedOf(index), { sels, failed } = index, consumersById = new Map<string, Row[]>()
  for (const s of [...sels.values()].sort((a, b) => a.seq - b.seq)) if (s.seq <= asOf && String(s.arm) === TREATED && !failed.has(s.id)) for (const id of consumed(s)) pushTo(consumersById, id, s)
  const out: Grade[] = []
  for (const d of seen) {
    if (d.seq > asOf || d.role !== DESCRIBED || GRADE_SHAPES.has(String(d.shape)) || isDeadline(d)) continue
    const s = sels.get(String(d.selection_ref)); if (s === undefined || String(s.arm) !== TREATED || failed.has(s.id)) continue
    const c = (consumersById.get(d.id) ?? []).find((x) => x.id !== s.id && x.seq > d.seq && (typeof x.root !== "string" || typeof s.root !== "string" || x.root === s.root))
    if (c !== undefined) out.push({ id: d.id, originId: c.id, ok: true, r: 1, judged: s.id, key: `consumed|${d.id}`, cells: new Set([String(s.cell)]), weights: new Map([[String(s.cell), t.w_use_win!]]), by: "consumed", deadline: false, leafOnly: true })
  }
  return out
}
const testVerdictOf = (rule: Row | undefined) => ({
  reasons: new Set(Array.isArray(rule?.test_reasons) ? rule.test_reasons.filter((x): x is string => typeof x === "string") : DEFAULT_TEST_REASONS),
  categories: new Set(Array.isArray(rule?.test_categories) ? rule.test_categories.filter((x): x is string => typeof x === "string") : DEFAULT_TEST_CATEGORIES),
})
const contextUseGradesOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const seen = all.filter((r) => r.seq <= atSeq), byId = new Map(seen.map((r) => [r.id, r])), sels = new Map(seen.filter((r) => r.shape === SELECTION).map((r) => [r.id, r]))
  const rootGrade = new Map<string, number>(), lapsedRoots = new Set<string>()
  const rootsFor = (id: string) => { const j = byId.get(id), r = sels.get(String(j?.selection_ref))?.root; return [...new Set([...refsOfRow(j), ...(typeof r === "string" ? [r] : [])])] }
  for (const k of standing(all, asOf, atSeq)) if ((k.deadline && k.r === 0) || (k.by === PERSON && k.r === 0)) for (const id of rootsFor(k.judged)) { if (k.deadline) lapsedRoots.add(id); rootGrade.set(id, 0) }
  for (const k of standing(all, asOf, atSeq)) if (k.by === PERSON && k.r === 1) for (const id of rootsFor(k.judged)) if (!lapsedRoots.has(id) && rootGrade.get(id) !== 0) rootGrade.set(id, 1)
  const gapRule = seen.filter((r) => r.shape === CREDITS && r.role === OWNER && String(r.target) === GAP).sort((a, b) => a.seq - b.seq).at(-1), { reasons: testReasons, categories: testCategories } = testVerdictOf(gapRule)
  const gapCall = typeof gapRule?.by_call === "string" && gapRule.by_call !== "" ? gapRule.by_call : undefined
  const byCallStarted = gapCall === undefined ? new Map<string, string>() : new Map(seen.filter((r) => r.shape === HOP && r.role === WALK && r.phase === "started" && r.pointer_type === gapCall).map((r) => [String(r.call_id), String(r.selection_ref)]))
  const byCallEnded = gapCall === undefined ? [] : seen.filter((r) => r.shape === HOP && r.role === WALK && r.phase === "ended" && byCallStarted.has(String(r.call_id)))
  const obsDet = gapObservations(all, asOf, atSeq).filter((k) => k.by === DETECTOR && k.ok)
  const obsLoseKeys = new Set(obsDet.filter((k) => k.r === 0).map((k) => k.episodeGapKey).filter((x): x is string => x !== undefined))
  const obsWinKeys = new Set(obsDet.filter((k) => k.r === 1).map((k) => k.episodeGapKey).filter((x): x is string => x !== undefined && !obsLoseKeys.has(x)))
  const byGap = new Map<string, Row[]>()
  for (const r of seen.filter((x) => x.shape === GAP && x.role === DETECTOR && x.gap_id !== undefined).sort((a, b) => a.seq - b.seq)) pushTo(byGap, String(r.gap_id), r)
  const episodeOfRow = new Map<string, string>()
  for (const gs of byGap.values()) {
    let open: Row[] = [], openIds = new Set<string>(), landedSinceSeq = 0
    for (const c of gs) {
      if (c.status === "open") {
        open.push(c); openIds.add(c.id); const epId = open[0]!.id; episodeOfRow.set(c.id, epId)
        if (obsWinKeys.has(`${String(c.gap_id)}|${epId}`) && c.seq <= asOf) rootGrade.set(epId, 1)
        if (closerRed(c) && c.seq <= asOf && ![c, ...open].some((r) => typeof r.category === "string" && testCategories.has(r.category))) {
          const hadLand = byCallEnded.some((e) => {
            if (e.seq <= landedSinceSeq || e.seq >= c.seq) return false
            const es = sels.get(byCallStarted.get(String(e.call_id)) ?? "")
            return es !== undefined && (openIds.has(String(es.root)) || [es.pool_refs, es.input_refs].flat().map(String).some((id) => openIds.has(id)))
          })
          if (hadLand) { rootGrade.set(epId, 0); landedSinceSeq = c.seq }
        }
        continue
      }
      if (open.length > 0) {
        const epId = open[0]!.id; episodeOfRow.set(c.id, epId)
        if (c.seq <= asOf) {
          if (obsWinKeys.has(`${String(c.gap_id)}|${epId}`)) rootGrade.set(epId, 1)
          else if ((typeof c.closed_reason === "string" && testReasons.has(c.closed_reason)) || [c, ...open].some((r) => typeof r.category === "string" && testCategories.has(r.category))) rootGrade.delete(epId)
        }
      }
      open = []; openIds = new Set(); landedSinceSeq = c.seq
    }
  }
  const epTargets = new Map<string, { epId: string; target: string; repId: string; r: number; shapes: Set<string> }>()
  for (const d of seen) {
    if (d.seq > asOf || d.role !== DESCRIBED || d.shape === OUTCOME) continue
    const s = sels.get(String(d.selection_ref)); if (s === undefined || String(s.arm) !== TREATED || typeof s.root !== "string") continue
    const epId = episodeOfRow.get(s.root) ?? s.root, rootR = rootGrade.get(epId); if (rootR === undefined) continue
    const target = String(d.shape), epKey = `${epId}\0${target}`
    const rec = epTargets.get(epKey) ?? (() => { const x = { epId, target, repId: d.id, r: rootR, shapes: new Set<string>() }; epTargets.set(epKey, x); return x })()
    for (const id of [d.uses ?? []].flat()) { const src = byId.get(String(id)); if (src !== undefined && typeof src.shape === "string" && src.shape !== "") rec.shapes.add(src.shape) }
  }
  return [...epTargets.values()].map((rec) => {
    const cells = new Set<string>([`context|${rec.target}|*`, ...[...rec.shapes].map((s) => `context|${rec.target}|${s}`)])
    return { id: rec.repId, ok: true, r: rec.r, judged: rec.repId, key: `ctx|${rec.epId}|${rec.target}`, cells, weights: new Map([...cells].map((c) => [c, 1])), by: "use", deadline: false }
  })
}
let refolds: Refold[] = []
export const drainRefolds = (): Refold[] => { const out = refolds; refolds = []; return out }
export const noteRefold = (r: Refold): void => { refolds.push(r) }
const memo = <T>(f: (all: Row[], asOf: number, atSeq: number) => T) => {
  const byList = new WeakMap<Row[], { n: number; at: Map<string, T> }>()
  return (all: Row[], asOf: number, atSeq: number): T => {
    let c = byList.get(all); if (c === undefined || c.n !== all.length) { c = { n: all.length, at: new Map() }; byList.set(all, c) }
    const k = `${asOf}|${atSeq}`, hit = c.at.get(k); if (hit !== undefined) return hit
    const t0 = performance.now(), v = f(all, asOf, atSeq)
    refolds.push({ fold: f.name, rows: all.length, ms: Math.round(performance.now() - t0) })
    if (c.at.size >= 8) c.at.delete(c.at.keys().next().value as string)
    c.at.set(k, v); return v
  }
}
export const grades = memo(gradesOf), moveFailures = memo(moveFailuresOf), landGrades = memo(landGradesOf), contextUseGrades = memo(contextUseGradesOf), gapObservations = memo(gapObservationsOf), unconsumedSuperseded = memo(unconsumedSupersededOf), consumedUse = memo(consumedUseOf)
export const standing = (all: Row[], asOf: number, atSeq: number): Grade[] => latestOf(grades(all, asOf, atSeq))
export const fresh = { grades: gradesOf, moveFailures: moveFailuresOf, gapObservations: gapObservationsOf, landGrades: landGradesOf }
const latestGradesOf = (all: Row[], asOf: number, atSeq: number, t: Travel | undefined): Grade[] => {
  const scale = (k: Grade, w: number): Grade => { const g = { ...k, weights: new Map([...k.weights].map(([c, v]) => [c, v * w])) }; const m = gradeMeta.get(k); if (m !== undefined) gradeMeta.set(g, m); return g }
  const by = (k: Grade, w: "w_person" | "w_lapse" | "w_close") => t === undefined ? k : scale(k, t[w])
  const originated = standing(all, asOf, atSeq).flatMap((k) => k.deadline && k.r === 0 ? [by(k, "w_lapse")] : k.by === PERSON ? [by(k, "w_person")] : [])
  const landed = landGrades(all, asOf, atSeq).map((k) => by(k, "w_person")), scaledObs = gapObservations(all, asOf, atSeq).flatMap((k) => k.by === DETECTOR ? (k.ok ? [by(k, "w_close")] : []) : [k])
  return [...new Map([...originated, ...moveFailures(all, asOf, atSeq), ...scaledObs, ...landed, ...unconsumedSuperseded(all, asOf, atSeq), ...consumedUse(all, asOf, atSeq)].map((k) => [k.key, k])).values()]
}
const reachOf = (all: Row[]) => { const x = (outcomeSchemaOf(all)?.schema as Record<string, unknown> | undefined)?.["x-reach"] as Record<string, unknown> | undefined; return typeof x?.from === "string" && typeof x?.field === "string" ? { from: x.from, field: x.field } : undefined }
const targetIndex = (() => {
  const byList = new WeakMap<Row[], { n: number; key: string; byId: Map<string, Row>; of: Map<string, Row[]> }>()
  return (all: Row[], src: { from: string; field: string }) => {
    const key = `${src.from}|${src.field}`, c = byList.get(all); if (c !== undefined && c.n === all.length && c.key === key) return c
    const of = new Map<string, Row[]>(); for (const r of all.filter((x) => x.shape === src.from)) for (const id of [r.input_refs].flat().map(String)) pushTo(of, id, r)
    const v = { n: all.length, key, byId: new Map(all.map((r) => [r.id, r])), of }; byList.set(all, v); return v
  }
})()
export const tally = (all: Row[], asOf: number, atSeq: number): Tally => {
  const t: Tally = { written: { answer: 0, lapse: 0, detector: 0 }, counted: { answer: 0, lapse: 0, detector: 0 }, refused: {}, untargeted: 0 }
  const src = reachOf(all), idx = src === undefined ? undefined : targetIndex(all, src)
  const obsDet = gapObservations(all, asOf, atSeq).filter((x) => x.by === DETECTOR && !x.key.startsWith("durability|"))
  for (const g of [...grades(all, asOf, atSeq).filter((x) => x.by === DESCRIBED), ...obsDet]) {
    const kind = g.by === DETECTOR ? "detector" : g.deadline ? "lapse" : "answer"; t.written[kind]++
    if (g.ok) t.counted[kind]++; else t.refused[g.refused ?? "other"] = (t.refused[g.refused ?? "other"] ?? 0) + 1
    if (src !== undefined && idx !== undefined && g.ok && kind === "answer" && g.r === 1) {
      const o = idx.byId.get(g.id), newest = (idx.of.get(String(o?.root ?? o?.event_ref ?? "")) ?? []).filter((r) => r.seq <= (o?.seq ?? Infinity)).sort((a, b) => b.seq - a.seq)[0]
      if (!Array.isArray(newest?.[src.field]) || (newest?.[src.field] as unknown[]).length === 0) t.untargeted++
    }
  }
  return t
}
const stabilityIndexCache = new WeakMap<Row[], { n: number; head: number; windowS: number | undefined; byId: Map<string, Row>; sels: Map<string, Row>; earliestCellTimes: string[]; templateTimes: string[] }>()
export const computeStability = (all: Row[], nowMs = Date.now()): Row | undefined => {
  let cached = stabilityIndexCache.get(all)
  if (cached === undefined || cached.n !== all.length) {
    const rule = all.filter((r) => r.shape === CREDITS && r.role === OWNER && String(r.target) === STABILITY).sort((a, b) => a.seq - b.seq).at(-1)
    const windowS = typeof rule?.window_s === "number" && Number.isFinite(rule.window_s) && rule.window_s > 0 ? rule.window_s : undefined
    const byId = new Map(all.map((r) => [r.id, r])), sels = new Map(all.filter((r) => r.shape === SELECTION).map((r) => [r.id, r])), earliestCell = new Map<string, string>()
    for (const s of [...sels.values()].sort((a, b) => a.seq - b.seq)) if (typeof s.cell === "string" && s.cell !== "" && !earliestCell.has(s.cell)) earliestCell.set(s.cell, String(s.t ?? ""))
    cached = { n: all.length, head: all.reduce((m, r) => Math.max(m, r.seq), 0), windowS, byId, sels, earliestCellTimes: [...earliestCell.values()], templateTimes: all.filter((r) => r.shape === ACTIVITY_TEMPLATE && (r.role === DESCRIBED || r.role === WALK)).map((r) => String(r.t ?? "")) }
    stabilityIndexCache.set(all, cached)
  }
  const { head, windowS, byId, sels, earliestCellTimes, templateTimes } = cached; if (windowS === undefined) return undefined
  const windowStart = nowMs - windowS * 1000, inWindow = (t: unknown) => { const ms = Date.parse(String(t ?? "")); return Number.isFinite(ms) && ms > windowStart && ms <= nowMs }
  const cells_new = earliestCellTimes.filter(inWindow).length, templates_new = templateTimes.filter(inWindow).length, reachedSet = new Set<string>()
  const obsGrades = gapObservations(all, head, head).filter((k) => k.by === DETECTOR && k.ok && k.r === 1)
  for (const k of [...standing(all, head, head).filter((x) => x.by === PERSON && x.ok && x.r === 1), ...landGrades(all, head, head).filter((x) => x.ok && x.r === 1), ...obsGrades]) {
    const srcRow = byId.get(k.originId ?? k.id); if (!srcRow || !inWindow(srcRow.t)) continue
    const judgedCell = (sels.get(k.judged) ?? sels.get(String(byId.get(k.judged)?.selection_ref ?? "")))?.cell, originCell = k.originId !== undefined ? sels.get(String(srcRow.selection_ref ?? ""))?.cell : undefined
    for (const [cell, g] of k.weights) if (g > 0 && cell !== judgedCell && cell !== originCell) reachedSet.add(cell)
  }
  const cells_reached = reachedSet.size, windowEndT = new Date(nowMs).toISOString()
  return { shape: STABILITY, id: `${STABILITY}:${head}`, writer: "records", role: "records", seq: head, t: windowEndT, input_refs: [], window_end_seq: head, window_end_t: windowEndT, cells_new, templates_new, cells_reached, mixing: cells_reached / windowS, growth: (cells_new + templates_new) / windowS, keeps_up: cells_reached >= (cells_new + templates_new) }
}
const allTemplateOwnStatsOf = (all: Row[], asOf: number, atSeq: number): Map<string, { n: number; alpha: number; beta: number; rate: number }> => {
  const acc = new Map<string, { n: number; wins: number; losses: number }>()
  for (const k of latestGradesOf(all, asOf, atSeq, travelOf(all.filter((r) => r.seq <= atSeq)))) {
    const byTpl = new Map<string, number>(); for (const [x, g] of k.weights) { const mv = move(x); if (mv.startsWith("run/") && g > 0) { const tid = mv.slice(4); if (g > (byTpl.get(tid) ?? 0)) byTpl.set(tid, g) } }
    for (const [tid, w] of byTpl) { const s = acc.get(tid) ?? { n: 0, wins: 0, losses: 0 }; s.n++; s.wins += k.r * w; s.losses += (1 - k.r) * w; acc.set(tid, s) }
  }
  return new Map([...acc].map(([tid, s]) => { const alpha = 1 + s.wins, beta = 1 + s.losses; return [tid, { n: s.n, alpha, beta, rate: alpha / (alpha + beta) }] }))
}
export const allTemplateOwnStats = memo(allTemplateOwnStatsOf), templateOwnStats = (all: Row[], tplId: string, asOf: number, atSeq: number) => allTemplateOwnStats(all, asOf, atSeq).get(tplId) ?? { n: 0, alpha: 1, beta: 1, rate: 0.5 }
const computePsiIndex = memo((all: Row[], asOf: number, atSeq: number) => {
  const idx = indexAt(all, atSeq), consumed = consumedOf(idx), { byId, sels, failed } = idx, t = travelOf(all.filter((r) => r.seq <= atSeq)), gamma = t?.gamma ?? 0.9, maxD = Math.min(t?.depth ?? 8, 8)
  const produced = new Map<string, Set<string>>(), fwd = new Map<string, string[]>()
  for (const r of all) {
    if (r.seq > atSeq || r.seq > asOf || typeof r.selection_ref !== "string") continue
    const s = sels.get(r.selection_ref); if (s === undefined || String(s.arm) !== TREATED || failed.has(s.id)) continue
    const shp = r.shape === HOP && r.phase === "ended" && typeof (r.output as { shape?: unknown } | undefined)?.shape === "string" ? String((r.output as { shape: string }).shape)
      : (r.shape !== HOP && r.shape !== SELECTION && r.shape !== FAILURE && !GRADE_SHAPES.has(String(r.shape))) ? String(r.shape) : ""
    if (shp !== "") { const set = produced.get(s.id) ?? new Set(); set.add(shp); produced.set(s.id, set) }
  }
  for (const c of sels.values()) {
    if (c.seq > asOf || String(c.arm) !== TREATED || failed.has(c.id)) continue
    for (const x of consumed(c)) {
      const pSel = sels.get(String(byId.get(x)?.selection_ref))
      if (pSel !== undefined && String(pSel.arm) === TREATED && !failed.has(pSel.id) && pSel.seq < c.seq && (typeof c.root !== "string" || typeof pSel.root !== "string" || c.root === pSel.root)) { const l = fwd.get(pSel.id) ?? []; if (!l.includes(c.id)) l.push(c.id); fwd.set(pSel.id, l) }
    }
  }
  const byCell = new Map<string, PsiMap[]>(), byAsker = new Map<string, Map<string, PsiMap[]>>(), byMove = new Map<string, PsiMap[]>(), byKind = new Map<string, PsiMap[]>()
  for (const s of sels.values()) {
    if (s.seq > asOf || String(s.arm) !== TREATED || failed.has(s.id) || typeof s.cell !== "string") continue
    const occ: PsiMap = {}, visited = new Set<string>([s.id]); let lvl = [s.id]
    for (let d = 0; lvl.length > 0 && d <= maxD; d++) { const next: string[] = [], w = Math.pow(gamma, d); for (const cur of lvl) { for (const shp of produced.get(cur) ?? []) if (w > (occ[shp] ?? 0)) occ[shp] = w; for (const n of fwd.get(cur) ?? []) if (!visited.has(n)) { visited.add(n); next.push(n) } }; lvl = next }
    if (Object.keys(occ).length === 0) continue
    const c = String(s.cell), mv = move(c), ak = asker(c); pushTo(byCell, c, occ); pushTo(byMove, mv, occ); pushTo(byKind, kindOf(c), occ)
    if (ak !== undefined) { const m = byAsker.get(mv) ?? new Map<string, PsiMap[]>(); byAsker.set(mv, m); pushTo(m, ak, occ) }
  }
  const avg = (l: PsiMap[] | undefined): PsiMap => { if (!l || l.length === 0) return {}; const s: PsiMap = {}; for (const o of l) for (const [k, v] of Object.entries(o)) s[k] = (s[k] ?? 0) + v; for (const k of Object.keys(s)) s[k] = Math.min(1, s[k]! / l.length); return s }
  return (cell: string): PsiMap => { const mv = move(cell), ak = asker(cell); return avg(byCell.get(cell) ?? (ak ? byAsker.get(mv)?.get(ak) : undefined) ?? byMove.get(mv) ?? byKind.get(kindOf(cell))) }
})
type Level = "cell" | "asker" | "move" | "kind" | "none"
export const foldFrom = (all: Row[], cells: string[], asOf: number, atSeq: number, opts?: { psi?: boolean }): Array<Post & { from: Level; psi?: PsiMap }> => {
  const seenAt = all.filter((r) => r.seq <= atSeq), byIdR = new Map(seenAt.map((r) => [r.id, r])), priors = seenAt.filter((r) => r.shape === PRIOR && r.role === OWNER), t = travelOf(seenAt), latest = latestGradesOf(all, asOf, atSeq, t)
  const psiLookup = opts?.psi === true ? computePsiIndex(all, asOf, atSeq) : undefined
  const isCtx = (c: unknown): c is `context|${string}` => typeof c === "string" && c.startsWith("context|")
  const isRoot = (c: unknown): c is `root:${string}` => typeof c === "string" && c.startsWith("root:")
  type StatSum = { wins: number; losses: number }
  const rootByEp = new Map<string, StatSum>(), rootByAsker = new Map<string, StatSum>(), rootByKind = new Map<string, StatSum>(), rootGapEpKey = new Map<string, string>(), decayedRoots = new Set<string>()
  if (cells.some(isRoot)) {
    const selsR = new Map(seenAt.filter((r) => r.shape === SELECTION).map((r) => [r.id, r]))
    const rc = seenAt.filter((r) => r.shape === CREDITS && r.role === OWNER && String(r.target) === "root").sort((a, b) => a.seq - b.seq).at(-1)
    const halfLifeMs = typeof rc?.half_life_s === "number" && rc.half_life_s > 0 ? rc.half_life_s * 1000 : undefined
    const unreachedMs = typeof rc?.unreached_after_s === "number" && rc.unreached_after_s > 0 ? rc.unreached_after_s * 1000 : undefined
    let refMs = NaN; for (const r of seenAt) { const ms = Date.parse(String(r.t ?? "")); if (Number.isFinite(ms) && !(ms <= refMs)) refMs = ms }
    for (const r of seenAt) if (r.shape === GAP && r.role === DETECTOR && r.gap_id !== undefined) rootGapEpKey.set(r.id, `gap:${String(r.role)}:${String(r.gap_id)}`)
    const addStat = (m: Map<string, StatSum>, k: string, win: number, loss: number) => { const s = m.get(k) ?? { wins: 0, losses: 0 }; s.wins += win; s.losses += loss; m.set(k, s) }
    for (const k of latest) {
      if (k.by === "consumed" || k.by === "superseded") continue
      const kRow = byIdR.get(k.id), jRow = byIdR.get(k.judged)
      const rr = (kRow?.shape === GAP && kRow.role === DETECTOR && kRow.gap_id !== undefined) ? kRow
        : (() => { const jSel = jRow && typeof jRow.selection_ref === "string" ? selsR.get(jRow.selection_ref) : undefined; const rid = selsR.get(k.judged)?.root ?? kRow?.root ?? jRow?.root ?? jSel?.root ?? (jRow ? [jRow.input_refs].flat().find((x) => x !== undefined) : undefined); return typeof rid === "string" ? byIdR.get(rid) : undefined })()
      if (rr === undefined) continue
      let wt = k.weights.size > 0 ? Math.max(0, ...k.weights.values()) : 1; if (wt <= 0) continue
      if (halfLifeMs !== undefined && Number.isFinite(refMs)) { const kMs = Date.parse(String(gradeMeta.get(k)?.t ?? (byIdR.get(k.originId ?? k.id) ?? kRow ?? jRow)?.t ?? "")); if (Number.isFinite(kMs)) wt *= Math.pow(2, -Math.max(0, refMs - kMs) / halfLifeMs) }
      const epKey = rootGapEpKey.get(rr.id) ?? `id:${rr.id}`
      addStat(rootByEp, epKey, k.r * wt, (1 - k.r) * wt); addStat(rootByAsker, `${String(rr.shape)}|asker:${String(rr.role)}`, k.r * wt, (1 - k.r) * wt); addStat(rootByKind, String(rr.shape), k.r * wt, (1 - k.r) * wt)
    }
    if (unreachedMs !== undefined && Number.isFinite(refMs)) {
      const firstSel = new Map<string, number>()
      for (const s of selsR.values()) { if (s.seq > asOf || typeof s.root !== "string") continue; const epKey = rootGapEpKey.get(s.root) ?? `id:${s.root}`, ms = Date.parse(String(s.t ?? "")); if (Number.isFinite(ms) && !(ms >= (firstSel.get(epKey) ?? Infinity))) firstSel.set(epKey, ms) }
      for (const [epKey, ms] of firstSel) if ((rootByEp.get(epKey)?.wins ?? 0) === 0 && refMs - ms >= unreachedMs) { addStat(rootByEp, epKey, 0, 1); decayedRoots.add(epKey) }
    }
  }
  const ctxByCell = new Map<string, Grade[]>()
  if (cells.some(isCtx)) for (const k of contextUseGrades(all, asOf, atSeq)) for (const x of k.cells) { const l = ctxByCell.get(x) ?? []; if (l[l.length - 1] !== k) l.push(k); ctxByCell.set(x, l) }
  const parts = new Map<string, { move: string; asker: string | undefined; kind: string }>()
  const part = (x: string) => parts.get(x) ?? (() => { const p = { ...cellParts(x), kind: kindOf(x) }; parts.set(x, p); return p })()
  const byCell = new Map<string, Grade[]>(), byMove = new Map<string, Grade[]>(), byKind = new Map<string, Grade[]>(), byAsker = new Map<string, Map<string, Grade[]>>()
  const pushU = <K>(m: Map<K, Grade[]>, key: K, k: Grade) => { const l = m.get(key) ?? []; if (l[l.length - 1] !== k) l.push(k); m.set(key, l) }
  for (const k of latest) {
    for (const x of k.weights.keys()) part(x)
    for (const x of k.cells) { const p = part(x); pushU(byCell, x, k); if (k.leafOnly) continue; pushU(byMove, p.move, k); pushU(byKind, p.kind, k); if (p.asker !== undefined) { const m = byAsker.get(p.move) ?? new Map<string, Grade[]>(); byAsker.set(p.move, m); pushU(m, p.asker, k) } }
  }
  const defaultPrior = priors.filter((r) => r.default === true && r.cell == null).at(-1), anyCell = latest.some((k) => k.cells.size > 0)
  if (anyCell) for (const c of cells) if (!isCtx(c) && !isRoot(c)) part(c)
  return cells.map((c) => {
    const own = priors.filter((r) => String(r.cell) === c), p0 = own.reduce((_, r) => ({ alpha: Number(r.alpha0), beta: Number(r.beta0) }), { alpha: 1, beta: 1 })
    const start = () => defaultPrior === undefined ? p0 : { alpha: Number(defaultPrior.alpha0), beta: Number(defaultPrior.beta0) }
    if (isCtx(c)) {
      const mine = ctxByCell.get(c) ?? [], wins = mine.reduce((s, k) => s + k.r * (k.weights.get(c) ?? 0), 0), losses = mine.reduce((s, k) => s + (1 - k.r) * (k.weights.get(c) ?? 0), 0)
      if (own.length > 0) return { cell: c, alpha: p0.alpha + wins, beta: p0.beta + losses, from: mine.length > 0 ? "cell" : "none" }
      const nS = wins + losses; if (nS <= 0) return { cell: c, ...start(), from: "none" }
      const allKey = `context|${c.split("|")[1] ?? ""}|*`; let wAll = 0, lAll = 0
      for (const k of ctxByCell.get(allKey) ?? []) { const wt = k.weights.get(allKey) ?? 0; wAll += k.r * wt; lAll += (1 - k.r) * wt }
      const m = 2, pBase = (wAll + 1) / (wAll + lAll + 2), pCf = (Math.max(0, wAll - wins) + m * pBase) / (Math.max(0, wAll + lAll - nS) + m), pUse = (wins + m * pCf) / (nS + m), score = 0.5 + 0.5 * (pUse - pCf), eff = nS + m
      return { cell: c, alpha: eff * score, beta: eff * (1 - score), from: "cell" }
    }
    if (isRoot(c)) {
      const rest = c.slice(5), bar = rest.indexOf("|"), rKind = bar < 0 ? rest : rest.slice(0, bar), tokens = (bar < 0 ? "" : rest.slice(bar + 1)).split(",").filter(Boolean)
      const rAsker = tokens.find((x) => x.startsWith("asker:")), rawId = tokens.find((x) => x.startsWith("id:"))?.slice(3), epKey = rawId !== undefined ? (rootGapEpKey.get(rawId) ?? `id:${rawId}`) : undefined
      const ownS = epKey !== undefined ? rootByEp.get(epKey) : undefined, wOwn = ownS?.wins ?? 0, lOwn = ownS?.losses ?? 0, nOwn = wOwn + lOwn
      if (own.length > 0) return { cell: c, alpha: p0.alpha + wOwn, beta: p0.beta + lOwn, from: nOwn > 0 ? "cell" : "none" }
      const askerS = rAsker !== undefined ? rootByAsker.get(`${rKind}|${rAsker}`) : undefined, kindS = rootByKind.get(rKind)
      const wKindEx = Math.max(0, (kindS?.wins ?? 0) - wOwn), nKindEx = wKindEx + Math.max(0, (kindS?.losses ?? 0) - lOwn)
      const wAskerEx = Math.max(0, (askerS?.wins ?? 0) - wOwn), nAskerEx = wAskerEx + Math.max(0, (askerS?.losses ?? 0) - lOwn), b = start()
      if (nKindEx <= 0 && nAskerEx <= 0 && nOwn <= 0) return { cell: c, ...b, from: "none" }
      const m = 2, pKind = nKindEx > 0 ? (wKindEx + m * (b.alpha / (b.alpha + b.beta))) / (nKindEx + m) : (b.alpha / (b.alpha + b.beta))
      const pAsker = nAskerEx > 0 ? (wAskerEx + m * pKind) / (nAskerEx + m) : pKind, hasCoarse = nAskerEx > 0 || nKindEx > 0
      const from: Level = (nOwn > 0 && !(epKey !== undefined && decayedRoots.has(epKey) && nOwn === 1 && wOwn === 0 && lOwn === 1)) ? "cell" : nAskerEx > 0 ? "asker" : nKindEx > 0 ? "kind" : nOwn > 0 ? "cell" : "none"
      return { cell: c, alpha: (hasCoarse ? m * pAsker : b.alpha) + wOwn, beta: (hasCoarse ? m * (1 - pAsker) : b.beta) + lOwn, from }
    }
    const pc = anyCell ? parts.get(c) : undefined
    const matchLevel = (l: Level, x: string) => l === "cell" ? x === c : l === "asker" ? parts.get(x)!.move === pc!.move && pc!.asker !== undefined && parts.get(x)!.asker === pc!.asker : l === "move" ? parts.get(x)!.move === pc!.move : parts.get(x)!.kind === pc!.kind
    const weightOf = (k: Grade, l: Level) => { let best = 0; for (const [x, g] of k.weights) if (matchLevel(l, x) && g > best) best = g; return best }
    const sum = (ks: Grade[], l: Level) => ({ wins: ks.reduce((s, k) => s + k.r * weightOf(k, l), 0), losses: ks.reduce((s, k) => s + (1 - k.r) * weightOf(k, l), 0) })
    const mine = byCell.get(c) ?? [], ownSet = new Set(mine), others = (ks: Grade[] | undefined) => (ks ?? []).filter((k) => !ownSet.has(k))
    const [coarse, inherited] = ([["asker", () => pc?.asker === undefined ? [] : others(byAsker.get(pc.move)?.get(pc.asker))], ["move", () => pc === undefined ? [] : others(byMove.get(pc.move))], ["kind", () => pc === undefined || mine.length > 0 ? [] : others(byKind.get(pc.kind))]] as Array<[Level, () => Grade[]]>).map(([l, f]): [Level, Grade[]] => [l, f()]).find(([, ks]) => ks.length > 0) ?? ["none" as Level, []]
    const got = sum(inherited, coarse), cap = t?.prior_count, scale = cap === undefined ? 1 : Math.min(1, cap / Math.max(got.wins + got.losses, 1e-9))
    const base = own.length > 0 ? p0 : coarse === "none" && mine.length === 0 ? start() : { alpha: p0.alpha + got.wins * scale, beta: p0.beta + got.losses * scale }
    let alpha = base.alpha, beta = base.beta
    if (t?.surprise_threshold !== undefined) {
      const s0 = t.surprise_threshold, eta = t.surprise_decay ?? 0.5
      const seqOf = (k: Grade): number => gradeMeta.get(k)?.seq ?? byIdR.get(k.originId ?? k.id)?.seq ?? byIdR.get(k.judged)?.seq ?? 0
      for (const k of [...mine].sort((a, b) => (seqOf(a) - seqOf(b)) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))) {
        const wk = weightOf(k, "cell"); if (wk <= 0) continue
        const pHat = alpha / (alpha + beta), s = -(k.r * Math.log(Math.max(pHat, 1e-9)) + (1 - k.r) * Math.log(Math.max(1 - pHat, 1e-9)))
        if (s > s0) { const rho = Math.exp(-eta * (s - s0)); alpha = 1 + rho * Math.max(0, alpha - 1); beta = 1 + rho * Math.max(0, beta - 1) }
        alpha += k.r * wk; beta += (1 - k.r) * wk
      }
    } else { const self = sum(mine, "cell"); alpha += self.wins; beta += self.losses }
    const psi = psiLookup !== undefined ? psiLookup(c) : undefined
    return { cell: c, alpha, beta, from: mine.length > 0 ? "cell" : coarse, ...(psi !== undefined ? { psi } : {}) }
  })
}
export const psiFrom = (all: Row[], cells: string[], asOf: number, atSeq: number): PsiMap[] => { const lookup = computePsiIndex(all, asOf, atSeq); return cells.map((c) => lookup(c)) }
export const fold = (all: Row[], cells: string[], asOf: number, atSeq: number): Post[] => foldFrom(all, cells, asOf, atSeq).map(({ cell, alpha, beta }) => ({ cell, alpha, beta }))
export type V1 = { checked: number; skipped: number; mismatches: Array<{ selection: string; cell: string; recorded: Post; refolded: Post }> }
export const verifySelections = (all: Row[], sample: Row[]): V1 => {
  const out: V1 = { checked: 0, skipped: 0, mismatches: [] }, arms = all.filter((r) => r.shape === ARM)
  for (const s of sample) {
    const cands = Array.isArray(s.cands) ? (s.cands as Array<{ id?: unknown; root?: unknown }>) : [], posts = Array.isArray(s.posts) ? (s.posts as Array<{ alpha?: unknown; beta?: unknown }>) : []
    const j = cands.findIndex((c) => c.id === s.a && (s.root === undefined || c.root === s.root)), arm = arms.filter((r) => r.seq < s.seq && r.vessel_id === s.writer).at(-1), at = Number(s.posts_seq)
    if (s.shape !== SELECTION || typeof s.cell !== "string" || j < 0 || posts[j] === undefined || arm === undefined || !Number.isFinite(at)) { out.skipped++; continue }
    const recorded = { cell: s.cell, alpha: Number(posts[j].alpha), beta: Number(posts[j].beta) }, [p] = foldFrom(all, [s.cell], Number(arm.as_of_seq), at), refolded = { cell: s.cell, alpha: p.alpha, beta: p.beta }
    out.checked++
    if (Math.abs(refolded.alpha - recorded.alpha) > 1e-9 || Math.abs(refolded.beta - recorded.beta) > 1e-9) out.mismatches.push({ selection: s.id, cell: s.cell, recorded, refolded })
  }
  return out
}
