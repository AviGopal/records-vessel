// SPDX-License-Identifier: MIT
import { ACTIVITY_TEMPLATE, ARM, CHANNEL, CREDITS, DESCRIBED, DETECTOR, FAILURE, GAP, GAP_OBSERVATION, HOLD_FACT, HOP, INFRA_WINDOW, OPERATOR, OUTCOME, OWNER, PERSON, PERSON_WAIT, PRIOR, SELECTION, SHAPE_DESCRIPTION, SHAPE_SCHEMA, STABILITY, TREATED, WALK } from "./shapes"
import { deadlineAsks, declaredAsks, isAsk, isDeadline, isValidOpenSchema } from "./asks"
import type { Row } from "./store"
export type Post = { cell: string; alpha: number; beta: number }
export type PsiMap = Record<string, number>
export const LAPSE = "lapse"
export type Grade = { id: string; ok: boolean; r: number; judged: string; key: string; cells: Set<string>; weights: Map<string, number>; by: string; deadline: boolean; interrupted?: boolean; refused?: string; leafOnly?: boolean; episodeGapKey?: string; originId?: string }
export type Travel = { w_person: number; w_lapse: number; w_close: number; gamma: number; depth: number; w_check?: number; w_use_win?: number; promise_window?: number; prior_count?: number; surprise_threshold?: number; surprise_decay?: number; durability_window_s?: number }
export type Index = { byId: Map<string, Row>; sels: Map<string, Row>; made: Map<string, Row[]>; inputs: Map<string, Set<string>>; failed: Set<string>; childTemplates: Map<string, string[]> }
export type InfraWindow = { from: number; to: number; statuses: Set<number> }
export type Tally = { written: { answer: number; lapse: number; detector: number }; counted: { answer: number; lapse: number; detector: number }; refused: Record<string, number>; untargeted: number }
export type Refold = { fold: string; rows: number; ms: number }
type PsiBucket = { sum: Record<string, number>; n: number }
type PsiState = { gamma: number; maxD: number; len: number; produced: Map<string, Set<string>>; fwd: Map<string, string[]>; rev: Map<string, string[]>; occBySel: Map<string, PsiMap>; byCell: Map<string, PsiBucket>; byAsker: Map<string, Map<string, PsiBucket>>; byMove: Map<string, PsiBucket>; byKind: Map<string, PsiBucket>; stepIdx: Map<string, number>; rootCounts: Map<string, number> }
type MsBucket = { sum: number; n: number }
type MsState = { len: number; channelIds: Set<string>; dtBySel: Map<string, number>; byCell: Map<string, MsBucket>; byAsker: Map<string, Map<string, MsBucket>>; byMove: Map<string, MsBucket>; byChannel: Map<string, MsBucket> }
type UsdState = { len: number; channelIds: Set<string>; usdBySel: Map<string, number>; byCell: Map<string, MsBucket>; byAsker: Map<string, Map<string, MsBucket>>; byMove: Map<string, MsBucket>; byChannel: Map<string, MsBucket> }
type ConsState = { len: number; maxSeq: number; consumedIds: Set<string>; consumersById: Map<string, Row[]> }
type HeadCache = { len: number; maxSeq: number; val: unknown; nextDueAt?: number }
export type MineWriter = { sels: Row[]; selById: Map<string, Row>; selIdx: Map<string, number>; started: Row[]; startedByType: Map<string, Row[]>; unsettled: Map<string, Row>; ended: Map<string, Row>; endedFirst: Map<string, Row>; failed: Set<string>; failedFirst: Map<string, Row>; newestSel?: Row }
export type LiveIndex = { len: number; firstId: string; lastId: string; maxSeq: number; inSeqOrder: boolean; rowMs: number[]; msById: Map<string, number>; byId: Map<string, Row>; byConceptId: Map<string, Row>; byShape: Map<string, Row[]>; byRole: Map<string, Row[]>; byInputRef: Map<string, Row[]>; sels: Map<string, Row>; ownRefs: Map<string, string[]>; selsByPoolOrInput: Map<string, Row[]>; selsByRoot: Map<string, Row[]>; firstSelMsByRoot: Map<string, number>; rootGapEpKey: Map<string, string>; firstSelMsByGapEp: Map<string, number>; earliestCellMs: Map<string, number>; tplMs: number[]; made: Map<string, Row[]>; descByRoot: Map<string, Row[]>; descOutcomes: Map<string, Row[]>; candDescribed: Row[]; toolRefs: Map<string, string[]>; hopBounds: Map<string, string[]>; inputs: Map<string, Set<string>>; childTemplates: Map<string, string[]>; allChildTemplates: Map<string, Set<string>>; startedHops: Map<string, Row>; startedHopType: Map<string, string>; endedHops: Map<string, Row>; hopsBySel: Map<string, Row[]>; hopsByCallId: Map<string, Row[]>; hopsByType: Map<string, Row[]>; mineByWriter: Map<string, MineWriter>; failuresBySel: Map<string, Row[]>; rootlessWalkFailures: Row[]; walkFailures: Row[]; endedCallsBySel: Map<string, Array<{ seq: number; call_id: string; writer: string }>>; selsWithEndedHop: Set<string>; endedGapObsHops: Row[]; servedDetectors: Row[]; detVerdicts: Row[]; closeOutcomes: Row[]; personWaits: Row[]; personVerdicts: Row[]; personCitedIds: Set<string>; walkOutputs: Map<string, Row[]>; failedRootActs: Set<string>; consumedCache: Map<string, string[]>; coinedTargets: Set<string>; coinedDescribedIds: Set<string>; infraWin?: InfraWindow[]; failedHead?: Set<string>; psiState?: PsiState; msState?: MsState; usdState?: UsdState; consState?: ConsState; headCache: Map<string, HeadCache> }
const GIVEN = new Set([PERSON, OWNER, OPERATOR]), GRADERS = new Set([DESCRIBED, PERSON, DETECTOR]), CROSSES = new Set([PERSON, DETECTOR]), BOOKKEEPING = new Set([SELECTION, HOP, FAILURE]), NOT_THE_REQUEST = new Set([401, 403, 408, 429]), CONSTITUTIONAL_DESCRIBED = new Set(["request", "answer", "land_verdict", SHAPE_SCHEMA, ACTIVITY_TEMPLATE, OUTCOME, "due"]), EMPTY_GRADES: Grade[] = []
const META_KEYS = new Set(["shape", "id", "seq", "t", "writer", "role", "input_refs", "r", "user_id", "vessel_id", "reason", "note", "comment", "meta", "call_id", "selection_ref", "root", "pool_refs"])
const DEFAULT_TEST_REASONS = ["named_tests_pass", "named_tests_absent", "suite_passes_again", "testgate_budget_recovered"], DEFAULT_TEST_CATEGORIES = ["failing_test", "typecheck_error"]
const BOUNDS: Record<"w_person" | "w_lapse" | "w_close" | "gamma" | "depth", [number, number]> = { w_person: [0, 10], w_lapse: [0, 10], w_close: [0, 10], gamma: [0, 1], depth: [0, 64] }
let said = ""
const shapeOf = (e: unknown): string => typeof e === "object" && e !== null ? String((e as { shape?: unknown }).shape) : String(e)
const hasInputRefs = (r: Row | undefined): boolean => r !== undefined && (Array.isArray(r.input_refs) ? r.input_refs.some((x) => x !== undefined) : r.input_refs !== undefined)
const refsOfRow = (r: Row | undefined): string[] => r === undefined || r.input_refs === undefined ? [] : Array.isArray(r.input_refs) ? (r.input_refs.length === 0 ? [] : r.input_refs.filter((x) => x !== undefined).map(String)) : [String(r.input_refs)]
const headStr = (x: string, sep: string): string => { const i = x.indexOf(sep); return i < 0 ? x : x.slice(0, i) }
const move = (c: string): string => headStr(c, "|"), baseMove = (m: string): string => headStr(m, "@"), vesselOfMove = (m: string): string | undefined => { const i = m.indexOf("@"); return i < 0 ? undefined : m.slice(i + 1) }, kindOf = (c: string): string => headStr(baseMove(move(c)), "/")
const asker = (c: string): string | undefined => c.split("|").slice(1).join("|").split(",").find((t) => t.startsWith("asker:"))
export const cellParts = (c: string): { move: string; asker: string | undefined } => ({ move: move(c), asker: asker(c) })
const isGraderRow = (r: Row | undefined): boolean => r !== undefined && (r.shape === OUTCOME || ((r.role === PERSON || r.role === DESCRIBED) && (r.r === 0 || r.r === 1) && hasInputRefs(r)))
const boundIdsOf = (bound: unknown): string[] => bound == null ? [] : typeof bound === "string" ? [bound] : typeof bound !== "object" ? [] : (Array.isArray(bound) ? bound : typeof (bound as { id?: unknown }).id === "string" || typeof (bound as { from?: unknown }).from === "string" ? [bound] : Object.values(bound as Record<string, unknown>)).flatMap((v) => typeof v === "string" ? [v] : typeof (v as { id?: unknown } | null)?.id === "string" ? [String((v as { id: string }).id)] : typeof (v as { from?: unknown } | null)?.from === "string" ? [String((v as { from: string }).from)] : [])
const gradeMeta = new WeakMap<Grade, { seq?: number; t?: string; obs?: string }>(), pushTo = <K, V>(m: Map<K, V[]>, k: K, v: V): void => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]) }, say = (line: string): void => { if (line !== said) console.log(`[records] ${line}`); said = line }
const liveCache = new WeakMap<Row[], LiveIndex>()
const isIdleCell = (c: string): boolean => c.startsWith("wait-for|") || c.startsWith("wait_for|") || c.includes("|arm,") || c.endsWith("|idle")
const mineOf = (s: LiveIndex, w: string): MineWriter => { let m = s.mineByWriter.get(w); if (m === undefined) { m = { sels: [], selById: new Map(), selIdx: new Map(), started: [], startedByType: new Map(), unsettled: new Map(), ended: new Map(), endedFirst: new Map(), failed: new Set(), failedFirst: new Map() }; s.mineByWriter.set(w, m) }; return m }
const ingestRow = (s: LiveIndex, r: Row): void => {
  if (s.len > 0 && r.seq < s.maxSeq) s.inSeqOrder = false
  if (r.seq > s.maxSeq) s.maxSeq = r.seq
  const ms = Date.parse(String(r.t)); s.rowMs.push(ms); s.msById.set(r.id, ms)
  s.byId.set(r.id, r); if (r.shape === "conceptStored" && typeof r.concept_id === "string" && r.concept_id !== "") s.byConceptId.set(r.concept_id, r); pushTo(s.byShape, r.shape, r); pushTo(s.byRole, r.role, r); for (const id of new Set(refsOfRow(r))) pushTo(s.byInputRef, id, r)
  if (r.role === DESCRIBED) { const rt = typeof r.root === "string" && r.root !== "" ? r.root : s.sels.get(String(r.selection_ref))?.root; if (typeof rt === "string" && rt !== "") pushTo(s.descByRoot, String(rt), r) }
  if (r.role === DESCRIBED && !isGraderRow(r) && !isDeadline(r)) { s.candDescribed.push(r); if (s.coinedTargets.has(String(r.shape))) s.coinedDescribedIds.add(r.id) }
  if (r.shape === ACTIVITY_TEMPLATE && (r.role === DESCRIBED || r.role === WALK)) s.tplMs.push(ms)
  if (r.shape === GAP && r.role === DETECTOR && r.gap_id !== undefined) s.rootGapEpKey.set(r.id, `gap:${String(r.role)}:${String(r.gap_id)}`)
  if (r.shape === SELECTION) {
    s.sels.set(r.id, r); const mw = mineOf(s, r.writer); mw.selIdx.set(r.id, mw.sels.length); mw.sels.push(r); mw.selById.set(r.id, r); if (mw.newestSel === undefined || r.seq > mw.newestSel.seq) mw.newestSel = r
    if (typeof r.cell === "string" && r.cell !== "" && !isIdleCell(r.cell) && !s.earliestCellMs.has(r.cell)) s.earliestCellMs.set(r.cell, ms)
    if (typeof r.root === "string") { pushTo(s.selsByRoot, r.root, r); if (Number.isFinite(ms)) { if (!(ms >= (s.firstSelMsByRoot.get(r.root) ?? Infinity))) s.firstSelMsByRoot.set(r.root, ms); const gk = s.rootGapEpKey.get(r.root); if (gk !== undefined && !(ms >= (s.firstSelMsByGapEp.get(gk) ?? Infinity))) s.firstSelMsByGapEp.set(gk, ms) } }
    const ir = refsOfRow(r), seenRef = new Set<string>()
    if (Array.isArray(r.pool_refs)) for (const x of r.pool_refs) { const k = String(x); if (!seenRef.has(k)) { seenRef.add(k); pushTo(s.selsByPoolOrInput, k, r) } }
    if (ir.length > 0) {
      const own: string[] = []
      for (const k of ir) { if (!seenRef.has(k)) { seenRef.add(k); pushTo(s.selsByPoolOrInput, k, r); own.push(k) } else if (r.pool_refs === undefined) own.push(k) }
      if (own.length > 0) s.ownRefs.set(r.id, own)
    }
  }
  if (typeof r.selection_ref === "string") {
    s.consumedCache.delete(r.selection_ref)
    if (r.role === DESCRIBED) pushTo(r.shape === OUTCOME ? s.descOutcomes : s.made, r.selection_ref, r)
    if (r.role === WALK && r.shape !== SELECTION && r.shape !== FAILURE) { for (const ref of refsOfRow(r)) pushTo(s.toolRefs, r.selection_ref, ref); if (r.shape === HOP && r.bound !== undefined) for (const b of boundIdsOf(r.bound)) pushTo(s.hopBounds, r.selection_ref, b); if (r.shape !== HOP) pushTo(s.walkOutputs, r.selection_ref, r) }
    if (r.shape === HOP) pushTo(s.hopsBySel, r.selection_ref, r)
    else if (r.shape === FAILURE) pushTo(s.failuresBySel, r.selection_ref, r)
  } else if (r.shape === FAILURE && r.role === WALK) s.rootlessWalkFailures.push(r)
  if (r.shape === SHAPE_SCHEMA && (r.role === OWNER || r.role === DESCRIBED) && r.retired !== true) { s.consumedCache.clear(); const tgt = String(r.target).trim(), prev = s.inputs.get(String(r.target)) ?? new Set<string>(); for (const inp of [r.inputs ?? []].flat().map(shapeOf)) prev.add(inp); s.inputs.set(String(r.target), prev); if (r.role === DESCRIBED && isValidOpenSchema(r)) s.coinedTargets.add(tgt) }
  if (r.shape === INFRA_WINDOW && r.role === OWNER) { s.infraWin = undefined; s.failedHead = undefined; s.consumedCache.clear() }
  if (r.shape === FAILURE) { const mw = mineOf(s, r.writer), cid = String(r.call_id); mw.failed.add(cid); if (!mw.failedFirst.has(cid)) mw.failedFirst.set(cid, r); mw.unsettled.delete(cid) }
  if (r.shape === FAILURE && r.role === WALK) {
    if (r.waits_for === "person") s.personWaits.push(r); if (r.kind !== "skip" || r.unbound !== undefined) s.walkFailures.push(r)
    const fsel = s.sels.get(String(r.selection_ref))
    if (fsel !== undefined && typeof fsel.root === "string") s.failedRootActs.add(`${fsel.root}\0${fsel.writer}\0${String(fsel.a ?? "")}`)
    if (s.failedHead !== undefined && s.infraWin !== undefined && r.kind !== "skip" && !inInfraWindow(r, s.infraWin) && fsel?.writer === r.writer) s.failedHead.add(String(r.selection_ref))
  }
  if (r.shape === HOP) {
    const cid = String(r.call_id), sid = String(r.selection_ref), mw = mineOf(s, r.writer)
    pushTo(s.hopsByCallId, cid, r); if (r.pointer_type !== undefined) pushTo(s.hopsByType, String(r.pointer_type), r)
    if (r.phase === "started") { s.startedHopType.set(`${r.writer}\0${cid}`, String(r.pointer_type)); mw.started.push(r); pushTo(mw.startedByType, String(r.pointer_type), r); if (!mw.ended.has(cid) && !mw.failed.has(cid)) mw.unsettled.set(cid, r) }
    else if (r.phase === "ended") { mw.ended.set(cid, r); if (!mw.endedFirst.has(cid)) mw.endedFirst.set(cid, r); mw.unsettled.delete(cid); if (r.kind === "call" || r.kind === "run") pushTo(s.endedCallsBySel, sid, { seq: r.seq, call_id: cid, writer: r.writer }) }
    if (r.role === WALK) {
      if (typeof r.template_ref === "string") { let set = s.allChildTemplates.get(sid); if (set === undefined) { set = new Set(); s.allChildTemplates.set(sid, set) }; set.add(r.template_ref) }
      if (r.phase === "started") s.startedHops.set(cid, r)
      else if (r.phase === "ended") { s.endedHops.set(cid, r); s.selsWithEndedHop.add(sid); if (typeof r.template_ref === "string") { const list = s.childTemplates.get(sid); if (list === undefined) s.childTemplates.set(sid, [r.template_ref]); else if (!list.includes(r.template_ref)) list.push(r.template_ref) }; if (typeof r.output === "object" && r.output !== null && (r.output as { shape?: unknown }).shape === GAP_OBSERVATION) s.endedGapObsHops.push(r) }
    }
  }
  if (r.role === PERSON) for (const id of refsOfRow(r)) s.personCitedIds.add(id)
  if ((r.role === PERSON || (r.role === DETECTOR && r.shape !== GAP && r.shape !== GAP_OBSERVATION)) && r.shape !== OUTCOME && (r.r === 0 || r.r === 1) && hasInputRefs(r)) s.personVerdicts.push(r)
  if (r.shape === OUTCOME && ((r.role === PERSON && Number(r.r) === 0) || (r.role === DETECTOR && (Number(r.r) === 0 || Number(r.r) === 1)))) s.closeOutcomes.push(r)
  if (r.role === DETECTOR && r.r === 1 && hasInputRefs(r)) s.detVerdicts.push(r)
  if (r.role === DETECTOR && typeof r.served === "string" && r.served !== "") s.servedDetectors.push(r)
}
export const liveOf = (all: Row[]): LiveIndex => {
  let s = liveCache.get(all)
  if (s === undefined || s.len > all.length || (s.len > 0 && (all[0]?.id !== s.firstId || all[s.len - 1]?.id !== s.lastId))) { s = { len: 0, firstId: "", lastId: "", maxSeq: -Infinity, inSeqOrder: true, rowMs: [], msById: new Map(), byId: new Map(), byConceptId: new Map(), byShape: new Map(), byRole: new Map(), byInputRef: new Map(), sels: new Map(), ownRefs: new Map(), selsByPoolOrInput: new Map(), selsByRoot: new Map(), firstSelMsByRoot: new Map(), rootGapEpKey: new Map(), firstSelMsByGapEp: new Map(), earliestCellMs: new Map(), tplMs: [], made: new Map(), descByRoot: new Map(), descOutcomes: new Map(), candDescribed: [], toolRefs: new Map(), hopBounds: new Map(), inputs: new Map(), childTemplates: new Map(), allChildTemplates: new Map(), startedHops: new Map(), startedHopType: new Map(), endedHops: new Map(), hopsBySel: new Map(), hopsByCallId: new Map(), hopsByType: new Map(), mineByWriter: new Map(), failuresBySel: new Map(), rootlessWalkFailures: [], walkFailures: [], endedCallsBySel: new Map(), selsWithEndedHop: new Set(), endedGapObsHops: [], servedDetectors: [], detVerdicts: [], closeOutcomes: [], personWaits: [], personVerdicts: [], personCitedIds: new Set(), walkOutputs: new Map(), failedRootActs: new Set(), consumedCache: new Map(), coinedTargets: new Set(), coinedDescribedIds: new Set(), headCache: new Map() }; liveCache.set(all, s) }
  for (let i = s.len; i < all.length; i++) { ingestRow(s, all[i]!); s.len = i + 1 }
  s.firstId = all.length > 0 ? all[0]!.id : ""; s.lastId = all.length > 0 ? all[all.length - 1]!.id : ""; return s
}
const upTo = (rs: Row[] | undefined, atSeq: number, maxSeq: number): Row[] => rs === undefined ? [] : atSeq >= maxSeq ? rs : rs.filter((r) => r.seq <= atSeq)
export const travelOf = (seen: Row[]): Travel | undefined => {
  const row = (liveOf(seen).byShape.get(CREDITS) ?? []).filter((r) => r.role === OWNER && String(r.target) === SELECTION).sort((a, b) => a.seq - b.seq).at(-1)
  if (row === undefined) { say("credits selection row absent: depth 0 only"); return undefined }
  const bad = (Object.keys(BOUNDS) as Array<keyof typeof BOUNDS>).find((k) => typeof row[k] !== "number" || !Number.isFinite(row[k]) || (row[k] as number) < BOUNDS[k][0] || (row[k] as number) > BOUNDS[k][1] || (k === "depth" && !Number.isInteger(row[k])))
  const id = String(row.id).replace(/[^A-Za-z0-9_.:-]/g, "?").slice(0, 64)
  if (bad !== undefined) { say(`credits selection row ${id} ignored: ${bad} missing or out of range; depth 0 only`); return undefined }
  const num = (v: unknown, lo: number, hi: number, int = false) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi && (!int || Number.isInteger(v))
  say(`credits selection row ${id} used`)
  return { w_person: Number(row.w_person), w_lapse: Number(row.w_lapse), w_close: Number(row.w_close), gamma: Number(row.gamma), depth: Number(row.depth), ...(num(row.w_check, 0, 10) ? { w_check: Number(row.w_check) } : {}), ...(num(row.promise_window, 1, 64, true) ? { promise_window: Number(row.promise_window) } : {}), ...(num(row.w_use_win, 0, 10) ? { w_use_win: Number(row.w_use_win) } : {}), ...(num(row.prior_count, 1e-9, 1000) ? { prior_count: Number(row.prior_count) } : {}), ...(num(row.surprise_threshold, 0, 20) ? { surprise_threshold: Number(row.surprise_threshold) } : {}), ...(num(row.surprise_decay, 0, 10) ? { surprise_decay: Number(row.surprise_decay) } : {}), ...(num(row.durability_window_s, 0, 1e9) ? { durability_window_s: Number(row.durability_window_s) } : {}) }
}
const travelAt = (all: Row[], atSeq: number): Travel | undefined => { const lv = liveOf(all), rows = upTo(lv.byShape.get(CREDITS), atSeq, lv.maxSeq); return rows.length === 0 ? (say("credits selection row absent: depth 0 only"), undefined) : travelOf(rows) }
export const infraWindowsOf = (seen: Row[], atSeq = Infinity): InfraWindow[] => {
  const lv = liveOf(seen), latest = new Map<string, Row>()
  for (const r of upTo(lv.byShape.get(INFRA_WINDOW), atSeq, lv.maxSeq).filter((x) => x.role === OWNER).sort((a, b) => a.seq - b.seq)) latest.set(String(r.window_id ?? r.id), r)
  return [...latest.values()].filter((r) => r.retracted !== true).flatMap((r) => { const from = Number(r.from_seq), to = Math.min(Number(r.to_seq), r.seq), statuses = [r.statuses].flat().filter((x): x is number => typeof x === "number" && Number.isInteger(x)); return Number.isFinite(from) && Number.isFinite(to) && from <= to && statuses.length > 0 ? [{ from, to, statuses: new Set(statuses) }] : [] })
}
const inInfraWindow = (f: Row, windows: InfraWindow[]): boolean => windows.some((w) => f.seq >= w.from && f.seq <= w.to && w.statuses.has(Number(f.status)))
export const moveFailedIn = (windows: InfraWindow[]): ((r: Row) => boolean) => (r) => r.shape === FAILURE && r.role === WALK && r.kind !== "skip" && !inInfraWindow(r, windows)
const failedHeadOf = (seen: Row[], lv: LiveIndex): Set<string> => {
  if (lv.failedHead === undefined) {
    lv.infraWin = infraWindowsOf(seen, Infinity); const fn = moveFailedIn(lv.infraWin), out = new Set<string>()
    for (const r of lv.byShape.get(FAILURE) ?? []) if (fn(r) && lv.sels.get(String(r.selection_ref))?.writer === r.writer) out.add(String(r.selection_ref))
    lv.failedHead = out
  }
  return lv.failedHead
}
const indexExtras = new WeakMap<Index, { hopBounds: Map<string, string[]>; toolRefs: Map<string, string[]>; ownRefs: Map<string, string[]>; cache: Map<string, string[]>; consAt: Map<number, { consumedIds: Set<string>; consumersById: Map<string, Row[]> }>; chByModel: Map<string, string>; byConceptId: Map<string, Row> }>()
export const indexOf = (seen: Row[]): Index => {
  const lv = liveOf(seen), idx: Index = { byId: lv.byId, sels: lv.sels, made: lv.made, inputs: lv.inputs, failed: failedHeadOf(seen, lv), childTemplates: lv.childTemplates }
  const chByModel = new Map<string, string>()
  for (const c of lv.byShape.get(CHANNEL) ?? []) {
    if (c.role !== OWNER) continue
    const m = typeof c.model === "string" && c.model !== "" ? c.model : (Array.isArray(c.calls) && typeof c.calls[0] === "object" && c.calls[0] !== null ? String(((c.calls[0] as { pointer?: { model?: unknown } }).pointer?.model) ?? "") : "")
    if (m !== "") { if (c.retired === true) chByModel.delete(m); else chByModel.set(m, c.id) }
  }
  indexExtras.set(idx, { hopBounds: lv.hopBounds, toolRefs: lv.toolRefs, ownRefs: lv.ownRefs, cache: lv.consumedCache, consAt: new Map(), chByModel, byConceptId: lv.byConceptId }); return idx
}
const indexes = new WeakMap<Row[], { n: number; at: Map<number, Index> }>()
const indexAt = (all: Row[], atSeq: number): Index => { const lv = liveOf(all), k = atSeq >= lv.maxSeq ? lv.maxSeq : atSeq; let c = indexes.get(all); if (c === undefined || c.n !== all.length) { c = { n: all.length, at: new Map() }; indexes.set(all, c) }; return c.at.get(k) ?? (() => { const i = indexOf(k === lv.maxSeq ? all : all.filter((r) => r.seq <= atSeq)); c.at.set(k, i); return i })() }
const consumedOf = (index: Index): ((sel: Row) => string[]) => {
  const { byId, sels, made, inputs, failed, childTemplates } = index, extras = indexExtras.get(index), cache = extras?.cache, byConceptId = extras?.byConceptId
  const okRun = (sid: unknown): Row | undefined => { const s = sels.get(String(sid)); return s !== undefined && String(s.a ?? "").startsWith("run/") && !failed.has(s.id) ? s : undefined }
  return (sel: Row): string[] => {
    const hit = cache?.get(sel.id); if (hit !== undefined) return hit
    const a = String(sel.a ?? "")
    let res: string[]
    if (a.startsWith("call/") || a.startsWith("run/")) {
      const took = (sel.frontier as { id?: unknown } | undefined)?.id
      const ownRefs = extras !== undefined ? (extras.ownRefs.get(sel.id) ?? []) : (sel.pool_refs === undefined ? refsOfRow(sel) : (() => { const ps = new Set([sel.pool_refs].flat().map(String)); return refsOfRow(sel).filter((id) => !ps.has(id)) })())
      const selRefs = [...ownRefs, ...(typeof sel.from === "string" ? [sel.from] : []), ...(took === undefined ? [] : [String(took)]), ...(extras?.toolRefs.get(sel.id) ?? []), ...(extras?.hopBounds.get(sel.id) ?? [])]
      res = a.startsWith("call/") ? [...new Set(selRefs)] : [...new Set([a.slice(4), ...((failed.has(sel.id) ? undefined : childTemplates.get(sel.id)) ?? []), ...selRefs])]
    } else {
      res = (made.get(sel.id) ?? []).flatMap((p) => { const shown = new Set(refsOfRow(p)), ins = inputs.get(String(p.shape)) ?? new Set<string>(), usedResolved = [p.uses ?? []].flat().map(String).filter((id) => shown.has(id)).map((id) => byId.has(id) ? id : (byConceptId?.get(id)?.id ?? id)), rows = [...[...shown].filter((id) => ins.has(String(byId.get(id)?.shape))), ...usedResolved]; return rows.filter((id) => byId.get(id)?.shape !== ACTIVITY_TEMPLATE || rows.some((x) => okRun(byId.get(x)?.selection_ref)?.a === `run/${id}`)) })
    }
    cache?.set(sel.id, res); return res
  }
}
export const reached = (index: Index, start: string, t: Travel, origin: { by: string; r: number }, stopAt?: (row: Row) => boolean): Map<string, number> => {
  const crosses = origin.r === 0 || CROSSES.has(origin.by), { byId, sels, failed } = index, consumed = consumedOf(index), out = new Map<string, number>(), seenSel = new Set<string>([start]); let level = [start]
  for (let k = 0; level.length > 0 && k <= t.depth; k++) {
    const next: string[] = []
    for (const id of level) {
      out.set(id, Math.pow(t.gamma, k)); const sel = sels.get(id); if (sel === undefined) continue
      for (const x of consumed(sel)) {
        if (stopAt !== undefined && byId.get(x) !== undefined && stopAt(byId.get(x)!)) continue
        const p = byId.get(x)?.selection_ref; if (typeof p === "string" && String(sels.get(p)?.a ?? "").startsWith("run/") && failed.has(p)) continue
        const from = sel.root, to = sels.get(String(p))?.root; if (!crosses && typeof from === "string" && typeof to === "string" && from !== to) continue
        if (typeof p === "string" && sels.has(p) && !seenSel.has(p) && (sels.get(p)?.seq ?? Infinity) < sel.seq) { seenSel.add(p); next.push(p) }
      }
    }
    level = next
  }
  return out
}
export const personWait = (seen: Row[], byId: Map<string, Row>, atSeq = Infinity) => {
  const lv = liveOf(seen), persons = upTo(lv.byRole.get(PERSON), atSeq, lv.maxSeq), waits = upTo(lv.personWaits, atSeq, lv.maxSeq)
  const about = (p: Row, root: string): boolean => refsOfRow(p).includes(root) || refsOfRow(p).some((id) => refsOfRow(byId.get(id)).includes(root))
  const waitsByRoot = new Map<string, Row[]>()
  for (const f of waits) { const root = byId.get(String(f.selection_ref))?.root; if (typeof root === "string") pushTo(waitsByRoot, root, f) }
  const waitingAt = (root: string, at: number): boolean => { const list = waitsByRoot.get(root); if (list === undefined) return false; let w: Row | undefined; for (const f of list) if (f.seq < at && (w === undefined || f.seq > w.seq)) w = f; return w !== undefined && !persons.some((p) => p.seq > w!.seq && p.seq <= at && about(p, root)) }
  return { persons, about, waitingAt }
}
export const openPersonWaits = (seen: Row[]): Row[] => {
  const lv = liveOf(seen), { waitingAt } = personWait(seen, lv.byId), at = (lv.maxSeq === -Infinity ? 0 : lv.maxSeq) + 1, latest = new Map<string, Row>()
  for (const f of [...lv.personWaits].sort((x, y) => x.seq - y.seq)) { const root = lv.byId.get(String(f.selection_ref))?.root; if (typeof root === "string") latest.set(root, f) }
  return [...latest.entries()].filter(([root]) => waitingAt(root, at)).map(([root, f]) => ({ shape: PERSON_WAIT, id: `${PERSON_WAIT}:${f.id}`, writer: "records", role: "records", root, waits_for: "person", seq: f.seq, t: f.t, selection_ref: f.selection_ref, input_refs: [f.id], tree: typeof f.tree === "string" ? f.tree : null, repo: typeof f.repo === "string" ? f.repo : null }) as Row).sort((x, y) => x.seq - y.seq)
}
export const outcomeSchemaOf = (all: Row[], atSeq = Infinity): Row | undefined => { const lv = liveOf(all), r = upTo(lv.byShape.get(SHAPE_SCHEMA), atSeq, lv.maxSeq).filter((x) => x.role === OWNER && String(x.target) === OUTCOME && !x.variant).sort((a, b) => a.seq - b.seq).at(-1); return r?.retired === true ? undefined : r }
export const promises = (all: Row[], r: Row | undefined, atSeq = Infinity): boolean => r !== undefined && [outcomeSchemaOf(all, atSeq)?.evidence ?? []].flat().some((e) => typeof e === "object" && e !== null && (e as { shape?: unknown }).shape === r.shape && typeof (e as { deferred_by?: unknown }).deferred_by === "string" && r[(e as { deferred_by: string }).deferred_by] != null)
const latestOf = (gs: Grade[]): Grade[] => [...new Map(gs.filter((k) => k.ok).map((k) => [k.key, k])).values()]
const coinedTargetsAt = (lv: LiveIndex, atSeq: number): Set<string> => {
  if (atSeq >= lv.maxSeq) return lv.coinedTargets
  const out = new Set<string>()
  for (const r of upTo(lv.byShape.get(SHAPE_SCHEMA), atSeq, lv.maxSeq)) if (r.role === DESCRIBED && isValidOpenSchema(r)) out.add(String(r.target).trim())
  return out
}
type ChildTemplateHop = { callId: string; selectionRef: string; templateRef: string; startSeq: number; endSeq?: number; ended: boolean }
const childTemplateHopsAt = (lv: LiveIndex, atSeq: number): Map<string, ChildTemplateHop[]> => {
  const byCall = new Map<string, ChildTemplateHop>()
  for (const h of upTo(lv.byShape.get(HOP), atSeq, lv.maxSeq)) {
    if (h.role !== WALK || typeof h.template_ref !== "string" || h.template_ref === "") continue
    const cid = String(h.call_id ?? ""), sid = String(h.selection_ref ?? ""); if (cid === "" || sid === "") continue
    const cur = byCall.get(cid) ?? { callId: cid, selectionRef: sid, templateRef: h.template_ref, startSeq: h.seq, ended: false }
    if (h.phase === "started") cur.startSeq = Math.min(cur.startSeq, h.seq)
    if (h.phase === "ended") { cur.ended = true; cur.endSeq = h.seq }
    byCall.set(cid, cur)
  }
  const bySel = new Map<string, ChildTemplateHop[]>(); for (const hop of byCall.values()) pushTo(bySel, hop.selectionRef, hop); return bySel
}

const creditWeights = (
  index: Index,
  startId: string,
  t: Travel | undefined,
  origin: { by: string; r: number },
  stopAt?: (r: Row) => boolean,
  extra?: { coinedTargets?: Set<string>; consumedIds?: Set<string>; dist?: Map<string, number> },
): Map<string, number> => {
  const weights = new Map<string, number>()
  const { byId, sels, made, failed, childTemplates } = index
  const chByModel = indexExtras.get(index)?.chByModel
  const cellOf = (id: string): string | undefined => {
    const cell = String(sels.get(id)?.cell)
    if (!cell.startsWith("produce/") || chByModel === undefined || chByModel.size === 0) return cell
    const m = (made.get(id) ?? []).find((r) => typeof (r.spend as { fallback_from?: unknown } | undefined)?.fallback_from === "string")
    if (m === undefined) return cell
    const sp = m.spend as { model?: unknown } | undefined
    const served = typeof sp?.model === "string" && sp.model !== "" ? sp.model : typeof m.producer === "string" ? m.producer : ""
    const ch2 = chByModel.get(served)
    if (ch2 === undefined) return undefined
    const bar = cell.indexOf("|")
    const head = bar < 0 ? cell : cell.slice(0, bar)
    const rest = bar < 0 ? "" : cell.slice(bar)
    const at = head.indexOf("@")
    const mv = at < 0 ? head : head.slice(0, at)
    const vfx = at < 0 ? "" : head.slice(at)
    const parts = mv.split("/")
    if (parts.length < 3 || parts[parts.length - 1] === ch2) return cell
    parts[parts.length - 1] = ch2
    return `${parts.join("/")}${vfx}${rest}`
  }
  const bump = (cell: string, g: number): void => {
    weights.set(cell, Math.max(weights.get(cell) ?? 0, g))
  }
  const dist = extra?.dist ?? (t === undefined ? new Map([[startId, 1]]) : reached(index, startId, t, origin, stopAt))
  for (const [id, g] of dist) {
    const x = byId.get(id)
    if (x === undefined || x.shape !== SELECTION || String(x.arm) !== TREATED || failed.has(id)) continue
    const c = cellOf(id)
    if (c !== undefined && !isIdleCell(c)) bump(c, g)
    if (String(x.a ?? "").startsWith("run/")) for (const childTid of childTemplates.get(id) ?? []) bump(`run/${childTid}`, g)
    if (extra?.coinedTargets && extra.coinedTargets.size > 0) for (const d of made.get(id) ?? []) {
      const sh = String(d.shape ?? "")
      if (extra.coinedTargets.has(sh) && (origin.r === 0 || extra.consumedIds === undefined || extra.consumedIds.has(d.id))) bump(`schema/${sh}`, g)
    }
  }
  return weights
}
const observerKeyOf = (r: Row): string => `observer:${String(r.shape)}|${String(r.user_id ?? r.writer)}@${String(r.vessel_id ?? r.writer)}`
const rootsOfStandingJudged = (j: Row | undefined, sels: Map<string, Row>): string[] => {
  if (j === undefined) return []
  if (j.shape === SELECTION) return typeof j.root === "string" && j.root !== "" ? [j.root] : []
  const r = sels.get(String(j.selection_ref))?.root
  return [...new Set([...refsOfRow(j), ...(typeof r === "string" && r !== "" ? [r] : [])])]
}
const gradesOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const lv = liveOf(all), idx = indexAt(all, atSeq), { byId, sels } = idx, declared = declaredAsks(upTo(lv.byShape.get(SHAPE_SCHEMA), atSeq, lv.maxSeq)), treated = (id: unknown) => String(sels.get(String(id))?.arm) === TREATED
  const oSchema = outcomeSchemaOf(all, atSeq), entries: unknown[] | undefined = oSchema ? [oSchema.context ?? []].flat() : undefined
  const matches = (r: Row, e: unknown): boolean => typeof e === "string" ? r.shape === e : typeof e === "object" && e !== null && r.shape === String((e as { shape?: unknown }).shape) && Object.entries((e as { where?: Record<string, unknown> }).where ?? {}).every(([k, v]) => Array.isArray(v) ? v.includes(r[k]) : r[k] === v)
  const gradable = (r: Row) => entries === undefined || entries.some((e) => matches(r, e)), travel = travelAt(all, atSeq), given = (r: Row) => (entries ?? []).some((e) => typeof e === "object" && e !== null && "where" in e && matches(r, e))
  const ansEntries = oSchema !== undefined && oSchema.context !== undefined ? [oSchema.context].flat() : undefined
  const isAnswerRow = (d: Row): boolean => d.role === DESCRIBED && d.shape !== OUTCOME && !isDeadline(d) && (ansEntries !== undefined ? ansEntries.some((e) => matches(d, e)) : d.shape === "answer")
  const { persons, waitingAt } = personWait(all, byId, atSeq), maxPersonByRef = new Map<string, number>()
  const ownAsks = (t: Row | undefined, multi = false): string[] => { if (t === undefined || isAsk(t, declared)) return []; const rt = !multi ? sels.get(String(t.selection_ref))?.root : undefined; return typeof rt === "string" && rt !== "" ? [rt] : refsOfRow(t).filter((k) => isAsk(byId.get(k), declared)) }
  for (const p of persons) if (typeof p.r === "number" && Number.isFinite(p.r)) for (const id of refsOfRow(p)) for (const k of [id, ...ownAsks(byId.get(id))]) if (p.seq > (maxPersonByRef.get(k) ?? -Infinity)) maxPersonByRef.set(k, p.seq)
  const overtaken = (req: string, at: number) => (maxPersonByRef.get(req) ?? -Infinity) > at
  const descRows = upTo(lv.byRole.get(DESCRIBED), atSeq, lv.maxSeq); let deadlines: Map<string, Row> | undefined
  const firstDeadline = (ask: string): number | undefined => { if (deadlines === undefined) { deadlines = new Map(); for (const r of descRows) if (typeof r.within_ms === "number" && typeof r.at === "number") for (const a of refsOfRow(r)) { const had = deadlines.get(a); if (had === undefined || r.seq < had.seq) deadlines.set(a, r) } }; return deadlines.get(ask)?.at as number | undefined }
  const exempt = (o: Row, j: Row | undefined): boolean => { if (o.role === PERSON || j === undefined || !promises(all, j, atSeq)) return false; const asks = refsOfRow(j).filter((id) => isAsk(byId.get(id), declared)); return asks.length > 0 && asks.every((ask) => { const at = firstDeadline(ask); return at === undefined || at > Date.parse(String(o.t)) }) }
  const coinedTargets = coinedTargetsAt(lv, atSeq)
  const consForGrades = coinedTargets.size > 0 ? consumptionAt(all, lv, idx, asOf, atSeq).consumedIds : undefined
  const consumed = consumedOf(idx)
  const real = upTo(lv.byShape.get(OUTCOME), Math.min(asOf, atSeq), lv.maxSeq).filter((r) => GRADERS.has(r.role)).map((o): Grade => {
    const extGrader = o.role === PERSON || o.role === DETECTOR
    const saw = [o.input_refs].flat().map((id) => byId.get(String(id))), answers = saw.filter((r) => r !== undefined && r.role === DESCRIBED && r.shape !== OUTCOME && gradable(r)), named = [o.evidence_refs].flat().filter((id) => id !== undefined).map(String)
    const walkCands = extGrader && answers.length === 0 ? saw.filter((r): r is Row => r !== undefined && r.role === WALK && !BOOKKEEPING.has(r.shape) && typeof r.selection_ref === "string") : []
    const effAnswers = answers.length > 0 ? answers : walkCands
    if (o.role === DETECTOR && typeof o.r === "number" && Number(o.r) === 0 && effAnswers.length === 0 && named.length === 0) {
      const askIds = [...new Set([o.root, ...refsOfRow(o)].filter((x): x is string => typeof x === "string" && x !== ""))]
      const detAsks = askIds.map((id) => byId.get(id)).filter((ref): ref is Row => ref !== undefined && ref.role === DETECTOR && isAsk(ref, declared))
      if (detAsks.length === 1) {
        const askRow = detAsks[0]!
        const isPriorAns = (d: Row): boolean => d.seq < o.seq && isAnswerRow(d)
        const hadAns = (lv.byInputRef.get(askRow.id) ?? []).some(isPriorAns) || (lv.selsByRoot.get(askRow.id) ?? []).some((x) => x.seq < o.seq && (idx.made.get(x.id) ?? []).some(isPriorAns))
        if (!hadAns) {
          const rootSels = (lv.selsByRoot.get(askRow.id) ?? []).filter((x) => x.seq < o.seq && String(x.arm) === TREATED && !idx.failed.has(x.id) && typeof x.cell === "string" && x.cell !== "" && !isIdleCell(x.cell)).sort((a, b) => a.seq - b.seq)
          const lastSel = rootSels[rootSels.length - 1]
          const refused = o.abstain === true ? "abstain" : lastSel === undefined ? "untreated" : overtaken(askRow.id, o.seq) ? "person_later" : waitingAt(askRow.id, o.seq) ? "person_wait" : undefined
          const isSupersededInterruption = o.why === "superseded_novelty_ask"
          const weights = new Map<string, number>()
          if (refused === undefined && lastSel !== undefined) {
            const m = rootSels.length, denom = isSupersededInterruption ? Math.max(m, 6) : m
            const subTravel = isSupersededInterruption ? undefined : travel
            for (const rs of rootSels) {
              const sw = creditWeights(idx, rs.id, subTravel, { by: DETECTOR, r: 0 }, undefined, { coinedTargets, consumedIds: consForGrades })
              for (const [c, gVal] of sw) weights.set(c, Math.min(1, (weights.get(c) ?? 0) + gVal / denom))
            }
          }
          return { id: o.id, ok: refused === undefined, r: 0, judged: lastSel?.id ?? askRow.id, key: `${o.writer}|${askRow.id}`, cells: new Set(weights.keys()), weights, by: DETECTOR, deadline: false, ...(isSupersededInterruption ? { interrupted: true } : {}), ...(refused ? { refused } : {}) }
        }
      }
    }
    const judged = answers.length > 0
      ? (named.length > 0 ? answers.filter((a) => named.includes(String(a?.id))) : answers)
      : (typeof o.expectation_ref === "string" && o.expectation_ref !== "" ? walkCands.filter((w) => w.id === o.expectation_ref)
        : typeof o.event_ref === "string" && o.event_ref !== "" && walkCands.some((w) => w.id === o.event_ref) ? walkCands.filter((w) => w.id === o.event_ref)
        : named.length > 0 ? walkCands.filter((w) => named.includes(w.id)).slice(-1) : walkCands)
    const j = judged[0], s = sels.get(String(j?.selection_ref))
    const ours = extGrader || [j?.input_refs].flat().some((id) => saw.some((r) => r !== undefined && r.id === String(id) && GIVEN.has(r.role))), clean = saw.every((r) => r !== undefined && (GIVEN.has(r.role) || effAnswers.includes(r) || given(r)))
    const r = Number(o.r), deadline = j !== undefined && typeof j.within_ms === "number" && typeof j.at === "number", timely = !deadline || (r === 0 && Date.parse(String(o.t)) >= Number(j?.at)), lapse = deadline && r === 0 && timely
    const refused = (o.role === DETECTOR && o.abstain === true) ? "abstain" : !(typeof o.r === "number" && Number.isFinite(r) && r >= 0 && r <= 1) ? "r" : judged.length !== 1 || !ours ? "judged" : s === undefined || !treated(s.id) || (!extGrader && !treated(o.selection_ref)) ? "untreated" : exempt(o, j) ? "exempt" : !extGrader && !(clean || lapse) ? "unclean" : !timely ? "untimely" : deadline && !extGrader ? "by_rule" : (lapse || o.role === DETECTOR) && j !== undefined && (overtaken(j.id, o.seq) || ownAsks(j, lapse).some((req) => overtaken(req, o.seq))) ? "person_later" : lapse && ownAsks(j, true).some((req) => waitingAt(req, o.seq)) ? "person_wait" : undefined
    let weights = new Map<string, number>()
    if (refused === undefined && s !== undefined) {
      const origin = { by: String(o.role), r }
      if (!(r > 0 && travel !== undefined)) {
        weights = creditWeights(idx, s.id, travel, origin, undefined, { coinedTargets, consumedIds: consForGrades })
      } else {
        const dist = reached(idx, s.id, travel, origin)
        const crosses = CROSSES.has(origin.by)
        const directExec: string[] = [], directOther: string[] = [], seenDirect = new Set<string>([s.id])
        if (travel.depth >= 1 && travel.gamma > 0) {
          for (const x of consumed(s)) {
            const p = byId.get(x)?.selection_ref
            if (typeof p !== "string" || seenDirect.has(p)) continue
            const pSel = sels.get(p)
            if (pSel === undefined || pSel.seq >= s.seq) continue
            const pa = String(pSel.a ?? "")
            if (pa.startsWith("run/") && idx.failed.has(p)) continue
            if (!crosses && typeof s.root === "string" && typeof pSel.root === "string" && s.root !== pSel.root) continue
            seenDirect.add(p)
            if ((pa.startsWith("call/") || pa.startsWith("run/")) && String(pSel.arm) === TREATED && !idx.failed.has(p)) directExec.push(p)
            else directOther.push(p)
          }
        }
        let execTips = directExec
        if (directExec.length >= 2) {
          const subT = { ...travel, depth: Math.max(0, travel.depth - 1) }
          const subReach = new Map(directExec.map((p) => [p, reached(idx, p, subT, origin)]))
          execTips = directExec.filter((p) => !directExec.some((q) => q !== p && (subReach.get(q)?.has(p) ?? false)))
        }
        let uncited = 0
        if (typeof s.root === "string" && s.root !== "") {
          const rSels = lv.selsByRoot.get(s.root) ?? []
          let prevJudgedSeq = -Infinity
          for (const x of rSels) {
            if (x.seq < s.seq && (idx.made.get(x.id) ?? []).some(isAnswerRow) && x.seq > prevJudgedSeq) prevJudgedSeq = x.seq
          }
          for (const x of rSels) {
            if (x.seq <= prevJudgedSeq || x.seq >= s.seq) continue
            if (String(x.arm) !== TREATED || idx.failed.has(x.id)) continue
            const xc = String(x.cell ?? "")
            if (xc === "" || isIdleCell(xc) || dist.has(x.id)) continue
            if ((idx.made.get(x.id) ?? []).some((m) => isDeadline(m) || isGraderRow(m))) continue
            uncited++
          }
        }
        const excess = Math.max(0, uncited - 1) + Math.max(0, execTips.length - 1)
        if (excess === 0) {
          weights = creditWeights(idx, s.id, travel, origin, undefined, { coinedTargets, consumedIds: consForGrades, dist })
        } else {
          const epScale = 1 / (1 + 0.25 * excess)
          if (execTips.length <= 1) {
            const base = creditWeights(idx, s.id, travel, origin, undefined, { coinedTargets, consumedIds: consForGrades, dist })
            weights = new Map([...base].map(([c, v]) => [c, v * epScale]))
          } else {
            const put = (m: Map<string, number>, sc: number) => { for (const [c, v] of m) weights.set(c, Math.max(weights.get(c) ?? 0, v * sc)) }
            const subT = { ...travel, depth: Math.max(0, travel.depth - 1) }
            const ex = { coinedTargets, consumedIds: consForGrades }
            put(creditWeights(idx, s.id, undefined, origin, undefined, ex), epScale)
            for (const np of directOther) put(creditWeights(idx, np, subT, origin, undefined, ex), travel.gamma * epScale)
            const branchScale = (travel.gamma / execTips.length) * epScale
            for (const p of execTips) put(creditWeights(idx, p, subT, origin, undefined, ex), branchScale)
          }
        }
      }
    }
    const g: Grade = { id: o.id, ok: refused === undefined, r, judged: String(j?.id), key: `${o.writer}|${j?.id}`, cells: new Set(weights.keys()), weights, by: String(o.role), deadline, ...(refused ? { refused } : {}) }
    if (o.role === PERSON) gradeMeta.set(g, { obs: observerKeyOf(o) })
    return g
  })
  const dueRows = descRows.filter((r) => r.seq <= asOf && isDeadline(r)); if (dueRows.length === 0) return real
  const useFast = Math.min(asOf, atSeq) >= lv.maxSeq && lv.inSeqOrder
  const timeline = useFast ? all : Math.min(asOf, atSeq) >= lv.maxSeq ? all : all.filter((r) => r.seq <= Math.min(asOf, atSeq))
  const ordered = useFast || timeline.every((r, i) => i === 0 || r.seq >= timeline[i - 1]!.seq) ? timeline : [...timeline].sort((a, b) => a.seq - b.seq)
  const times = useFast ? lv.rowMs : ordered.map((r) => Date.parse(String(r.t))), now = times.at(-1) ?? NaN, firstAtOrAfter = (at: number): Row | undefined => { let lo = 0, hi = times.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (times[mid]! >= at) hi = mid; else lo = mid + 1 }; return ordered[lo] }
  const counted = new Set(real.filter((g) => g.ok).map((g) => g.judged)), asksOf = (r: Row | undefined) => refsOfRow(r).filter((id) => isAsk(byId.get(id), declared))
  const reachedAsks = new Set(latestOf(real).filter((g) => (g.r === 1 && g.by === PERSON && !promises(all, byId.get(g.judged), atSeq)) || (g.r === 0 && g.deadline)).flatMap((g) => asksOf(byId.get(g.judged)))), lapsedAsks = new Set<string>(), derived: Grade[] = []
  for (const due of [...dueRows].sort((a, b) => a.seq - b.seq)) {
    const asks = deadlineAsks(due, (id) => byId.get(id), declared).filter((ask) => !reachedAsks.has(ask) && !lapsedAsks.has(ask)); if (asks.length === 0 || !(Number(due.at) < now) || counted.has(due.id)) continue
    const at = firstAtOrAfter(Number(due.at)); if (at === undefined) continue; const s = sels.get(String(due.selection_ref))
    const refused = s === undefined || !treated(s.id) ? "untreated" : asks.some((ask) => overtaken(ask, at.seq)) ? "person_later" : asks.some((ask) => waitingAt(ask, at.seq - 0.5)) ? "person_wait" : undefined
    const weights = refused === undefined && s !== undefined ? creditWeights(idx, s.id, travel, { by: LAPSE, r: 0 }) : new Map<string, number>()
    const g: Grade = { id: `lapse:${due.id}`, ok: refused === undefined, r: 0, judged: due.id, key: `lapse|${due.id}`, cells: new Set(weights.keys()), weights, by: LAPSE, deadline: true, ...(refused ? { refused } : {}) }
    gradeMeta.set(g, { seq: at.seq, t: String(at.t ?? "") }); derived.push(g); if (refused === undefined) for (const ask of asks) lapsedAsks.add(ask)
  }
  return [...real, ...derived]
}
export const closerRed = (r: Row): boolean => typeof ((r.meta ?? {}) as { closer_evidence?: { count?: unknown } }).closer_evidence?.count === "string" && /(^|, )0*[1-9][0-9]* fail(,|$)/.test(String((r.meta as { closer_evidence: { count: string } }).closer_evidence.count))
export const blames = (f: Record<string, unknown>): "request" | "callee" | "walk" => f.ends === "stall" ? "request" : f.kind !== undefined ? "walk" : (f.waits_for === "person" || (typeof f.unserved === "string" && f.unserved !== "")) ? "callee" : typeof f.status === "number" && (f.status === 200 || (f.status >= 400 && f.status < 500 && !NOT_THE_REQUEST.has(f.status))) ? "request" : "callee"
const blamed = (f: Row): string => typeof f.blames === "string" ? f.blames : (f.kind === undefined && typeof f.status === "number" && f.status !== 200 && blames(f) === "request" ? "request" : "callee")
const moveFailuresOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const lv = liveOf(all), windows = infraWindowsOf(all, atSeq), idx = indexAt(all, atSeq), { byId, sels, failed: failedIds } = idx, out = new Map<string, Grade>()
  const childHopsBySel = childTemplateHopsAt(lv, atSeq)
  const coinedTargets = coinedTargetsAt(lv, atSeq)
  const extras = indexExtras.get(idx)
  const failures = upTo(lv.walkFailures, Math.min(asOf, atSeq), lv.maxSeq)
  for (const f of failures) {
    if (f.role !== WALK) continue
    const s = sels.get(String(f.selection_ref)); if (s === undefined || String(s.arm) !== TREATED || s.writer !== f.writer || inInfraWindow(f, windows)) continue
    const deadRemoteTarget = typeof s.vessel_id === "string" && s.vessel_id.includes("@") && typeof f.unserved === "string" && f.unserved !== "" && f.status === 404
    if (blamed(f) !== "request" && !deadRemoteTarget) continue
    if (String(s.a ?? "").startsWith("produce/") && Array.isArray(f.context_gap) && f.context_gap.length > 0) continue
    const asked = s.from === undefined ? undefined : byId.get(String(s.from)), wrote = asked === undefined ? undefined : sels.get(String(asked.selection_ref)), chose = wrote !== undefined && String(wrote.arm) === TREATED && wrote.writer === f.writer ? wrote : s, a = String(s.a ?? "")
    const leafOnly = typeof s.root === "string" && (wrote !== undefined || a.startsWith("run/")) && (lv.selsByRoot.get(s.root) ?? []).some((x) => x.seq > f.seq && x.seq <= asOf && x.seq <= atSeq && String(x.arm) === TREATED && !failedIds.has(x.id) && x.writer === s.writer && String(x.a ?? "") === a)
    const base = { id: f.id, ok: true, r: 0, by: WALK, deadline: false, ...(leafOnly ? { leafOnly: true } : {}) }
    out.set(s.id, { ...base, judged: chose.id, key: `fail|${s.id}`, cells: new Set([String(chose.cell)]), weights: new Map([[String(chose.cell), 1]]) })
    const mint = a.startsWith("run/") ? byId.get(a.slice(4)) : undefined, writer = mint?.shape === ACTIVITY_TEMPLATE ? sels.get(String(mint.selection_ref)) : undefined
    if (writer !== undefined && String(writer.arm) === TREATED) out.set(`mint|${s.id}`, { ...base, judged: writer.id, key: `mint|${s.id}`, cells: new Set([String(writer.cell)]), weights: new Map([[String(writer.cell), 1]]) })
    if (a.startsWith("run/")) {
      const blamedChildTids = new Set<string>()
      for (const h of childHopsBySel.get(s.id) ?? []) {
        const explicitlyBlamed = typeof f.template_ref === "string" && f.template_ref === h.templateRef
        const cleanlyEndedBeforeFail = h.ended && h.endSeq !== undefined && h.endSeq < f.seq
        const inFlightAtFail = h.startSeq <= f.seq && !cleanlyEndedBeforeFail
        if (explicitlyBlamed || inFlightAtFail) blamedChildTids.add(h.templateRef)
      }
      for (const tid of blamedChildTids) {
        out.set(`fail-child|${s.id}|${tid}`, { ...base, judged: s.id, key: `fail-child|${s.id}|${tid}`, cells: new Set([`run/${tid}`]), weights: new Map([[`run/${tid}`, 1]]), leafOnly: true })
        const ct = byId.get(tid), cw = ct?.shape === ACTIVITY_TEMPLATE ? sels.get(String(ct.selection_ref)) : undefined
        if (cw !== undefined && String(cw.arm) === TREATED) out.set(`mint-child|${s.id}|${tid}`, { ...base, judged: cw.id, key: `mint-child|${s.id}|${tid}`, cells: new Set([String(cw.cell)]), weights: new Map([[String(cw.cell), 1]]) })
      }
    }
    if ((a.startsWith("run/") || a.startsWith("call/")) && coinedTargets.size > 0) {
      const boundIds = [...refsOfRow(s), ...(extras?.hopBounds.get(s.id) ?? [])]
      for (const refId of new Set(boundIds)) {
        const row = byId.get(refId)
        if (row !== undefined && row.role === DESCRIBED && coinedTargets.has(String(row.shape))) {
          const sc = `schema/${String(row.shape)}`
          out.set(`fail-schema|${s.id}|${row.id}`, { ...base, judged: s.id, key: `fail-schema|${s.id}|${row.id}`, cells: new Set([sc]), weights: new Map([[sc, 1]]), leafOnly: true })
        }
      }
    }
  }
  // Debit the selected primary channel when a described row had to fail over (spend.fallback_from).
  for (const d of upTo(lv.byRole.get(DESCRIBED), Math.min(asOf, atSeq), lv.maxSeq)) {
    const fb = (d.spend as { fallback_from?: unknown } | undefined)?.fallback_from
    if (typeof fb !== "string" || fb === "") continue
    const s = sels.get(String(d.selection_ref))
    if (s === undefined || String(s.arm) !== TREATED || typeof s.cell !== "string" || inInfraWindow(d, windows)) continue
    out.set(`fallback|${s.id}`, { id: `fallback:${d.id}`, ok: true, r: 0, by: WALK, deadline: false, judged: s.id, key: `fallback|${s.id}`, cells: new Set([String(s.cell)]), weights: new Map([[String(s.cell), 0.5]]) })
  }
  for (const f of failures) {
    if (f.role !== WALK || (f.kind !== "skip" && f.kind !== "unbound")) continue
    const s = sels.get(String(f.selection_ref)), t = byId.get(String(f.template_ref)), wrote = t?.shape === ACTIVITY_TEMPLATE ? sels.get(String(t.selection_ref)) : undefined
    if (s === undefined || s.writer !== f.writer || wrote === undefined || String(wrote.arm) !== TREATED) continue
    for (const h of [f.unbound].flat().filter((x): x is string => typeof x === "string" && x !== "")) { const key = `unbound|${String(s.root ?? s.id)}|${t!.id}|${h}`; if (!out.has(key)) out.set(key, { id: f.id, ok: true, r: 0, judged: wrote.id, key, cells: new Set([String(wrote.cell)]), weights: new Map([[String(wrote.cell), 1]]), by: WALK, deadline: false }) }
  }
  return [...out.values()]
}
const installIndexAt = (lv: LiveIndex, lim: number): { byCommit: Map<string, number>; byRepo: Map<string, number[]> } => {
  const byCommit = new Map<string, number>(), byRepo = new Map<string, number[]>()
  for (const r of upTo(lv.byShape.get(INFRA_WINDOW), lim, lv.maxSeq).filter((x) => x.role === OWNER && x.retracted !== true && x.retired !== true).sort((a, b) => a.seq - b.seq)) {
    const seenRepos = new Set<string>()
    for (const entry of [r.installed ?? []].flat()) {
      if (typeof entry !== "object" || entry === null) continue
      const obj = entry as { repo?: unknown; commit?: unknown; head?: unknown; sha?: unknown }
      for (const k of [obj.commit, obj.head, obj.sha]) if (typeof k === "string" && k !== "" && !byCommit.has(k)) byCommit.set(k, r.seq)
      if (typeof obj.repo === "string" && obj.repo !== "") seenRepos.add(obj.repo)
    }
    for (const rp of [r.repos ?? []].flat()) if (typeof rp === "string" && rp !== "") seenRepos.add(rp)
    for (const rp of seenRepos) pushTo(byRepo, rp, r.seq)
  }
  return { byCommit, byRepo }
}
const targetCallIdOf = (obs: Record<string, unknown>): string => { for (const [k, v] of Object.entries(obs)) if (k.endsWith("_call_id") && typeof v === "string" && v !== "") return v; return typeof obs.call_id === "string" ? obs.call_id : "" }
const gapObservationsOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const lv = liveOf(all), lim = Math.min(asOf, atSeq), endedHopObs = upTo(lv.endedGapObsHops, lim, lv.maxSeq)
  const seenWalkObsCalls = new Set(endedHopObs.map((h) => String(h.call_id ?? "")).filter(Boolean))
  const walkRowObs = upTo(lv.byShape.get(GAP_OBSERVATION), lim, lv.maxSeq)
    .filter((r) => r.role === WALK && !(typeof r.call_id === "string" && r.call_id !== "" && seenWalkObsCalls.has(r.call_id)))
    .map((r) => ({ ...r, output: r } as Row))
  const endedObs = [...endedHopObs, ...walkRowObs].sort((a, b) => a.seq - b.seq)
  const detOpObs = upTo(lv.byShape.get(GAP_OBSERVATION), lim, lv.maxSeq).filter((r) => r.role === DETECTOR && typeof r.verified_selection_ref === "string" && r.verified_selection_ref !== "").sort((a, b) => a.seq - b.seq)
  if (endedObs.length === 0 && detOpObs.length === 0) return []
  const idx = indexAt(all, atSeq), { sels: allSels, failed } = idx, t = travelAt(all, atSeq), sels = new Map([...allSels].filter(([, r]) => String(r.arm) === TREATED))
  const hopsAt = atSeq >= lv.maxSeq ? { started: lv.startedHops, ended: lv.endedHops } : (() => { const started = new Map<string, Row>(), ended = new Map<string, Row>(); for (const r of upTo(lv.byShape.get(HOP), atSeq, lv.maxSeq)) if (r.role === WALK) { if (r.phase === "started") started.set(String(r.call_id), r); else if (r.phase === "ended") ended.set(String(r.call_id), r) }; return { started, ended } })()
  const byGap = new Map<string, Row[]>(), epOf = (gRows: Row[], latestGap: Row) => { let since = 0, epSince = 0, epRows: Row[] = [], epOpen: string[] = []; for (const gr of gRows) { if (gr.status === "open") { if (closerRed(gr)) since = gr.seq; epRows.push(gr); epOpen.push(gr.id); epSince = since } else { epRows.push(gr); epSince = since; if (gr.id !== latestGap.id) { since = gr.seq; epRows = []; epOpen = [] } } }; return { epSince, epIds: new Set(epRows.map((r) => r.id)), epOpen, hasRepo: epRows.some((r) => typeof r.repo === "string" && r.repo !== "") } }
  for (const r of upTo(lv.byShape.get(GAP), atSeq, lv.maxSeq).filter((x) => x.role === DETECTOR && x.gap_id !== undefined).sort((a, b) => a.seq - b.seq)) pushTo(byGap, String(r.gap_id), r)
  const { byCommit: installSeqByCommit, byRepo: installSeqsByRepo } = installIndexAt(lv, lim)
  const descVerdicts = upTo(lv.byRole.get(DESCRIBED), atSeq, lv.maxSeq).filter((r) => (r.r === 0 || r.r === 1) && typeof r.tree === "string" && r.tree !== ""), seenPair = new Map<string, number>(), out: Grade[] = []
  for (const eh of endedObs) {
    const st = hopsAt.started.get(String(eh.call_id)), s = st !== undefined ? sels.get(String(st.selection_ref)) : sels.get(String(eh.selection_ref)), obs = eh.output as Record<string, unknown> | undefined
    if (s === undefined || failed.has(s.id) || typeof obs !== "object" || obs === null || obs.shape !== GAP_OBSERVATION) continue
    const targetCallId = targetCallIdOf(obs), commit = String(obs.commit ?? ""), gapId = String(obs.gap_id ?? ""); if (targetCallId === "" || commit === "" || gapId === "") continue
    const allGapRows = byGap.get(gapId) ?? [], gRows = allGapRows.filter((r) => r.seq <= eh.seq), latestGap = gRows.at(-1); if (latestGap === undefined) continue
    const pairKey = `${targetCallId}|${commit}`, prevGapSeq = seenPair.get(pairKey)
    if (prevGapSeq !== undefined && latestGap.seq <= prevGapSeq) { out.push({ id: eh.id, ok: true, r: 0, judged: s.id, key: `recheck-repeat|${eh.id}`, cells: new Set([String(s.cell)]), weights: new Map([[String(s.cell), 1]]), by: "recheck", deadline: false, leafOnly: true }); continue }
    const { epSince, epIds, epOpen } = epOf(gRows, latestGap), le = hopsAt.ended.get(targetCallId), ls = hopsAt.started.get(targetCallId), landSel = ls === undefined ? undefined : sels.get(String(ls.selection_ref)), landOut = (le?.output ?? {}) as Record<string, unknown>
    const landInEp = landSel !== undefined && !failed.has(landSel.id) && landSel.seq > epSince && landSel.seq < eh.seq && (epIds.has(String(landSel.root)) || [landSel.pool_refs, landSel.input_refs].flat().map(String).some((id) => epIds.has(id))) && le !== undefined && le.seq <= eh.seq && String(landOut.head ?? "") === commit
    const landedTree = String(landOut.tree ?? ""), episodeGapKey = `${gapId}|${epOpen[0] ?? latestGap.id}`
    const calibrateVerdicts = (actualFixed: boolean) => { if (t?.w_check === undefined || t.w_check === 0 || landedTree === "") return; for (const lvRow of descVerdicts) { if (lvRow.seq > eh.seq || String(lvRow.tree ?? "") !== landedTree) continue; const lvSel = sels.get(String(lvRow.selection_ref)), lvR = Number(lvRow.r); if (lvSel === undefined || failed.has(lvSel.id) || !(lvR === 0 || lvR === 1) || (!actualFixed && lvR !== 1)) continue; out.push({ id: lvRow.id, ok: true, r: actualFixed ? (lvR === 1 ? 1 : 0) : 0, judged: lvSel.id, key: `verdictCal|${eh.id}|${lvRow.id}`, cells: new Set([String(lvSel.cell)]), weights: new Map([[String(lvSel.cell), t.w_check]]), by: "verdict_cal", deadline: false }) } }
    const bools = Object.values(obs).filter((v): v is boolean => typeof v === "boolean"), allTrue = bools.every(Boolean), runnable = obs.before !== "not_reproduced" && obs.before !== "not_runnable" && obs.after !== "not_runnable"
    if (allTrue && obs.before === "failed" && obs.after === "passed" && landInEp) {
      seenPair.set(pairKey, latestGap.seq); const weights = creditWeights(idx, landSel!.id, t, { by: DETECTOR, r: 1 }, isGraderRow); weights.set(String(s.cell), Math.max(weights.get(String(s.cell)) ?? 0, 1))
      out.push({ id: latestGap.id, originId: eh.id, ok: true, r: 1, judged: landSel!.id, key: `gapObs|${eh.id}`, cells: new Set(weights.keys()), weights, by: DETECTOR, deadline: false, episodeGapKey }); calibrateVerdicts(true)
      const landedRepo = String(landOut.repo ?? latestGap.repo ?? "")
      const installSeq = installSeqByCommit.get(commit)
        ?? (landedRepo !== "" ? (installSeqsByRepo.get(landedRepo) ?? []).find((sq) => sq >= le!.seq) : undefined)
      const durWinS = t?.durability_window_s
      const closedSeq = allGapRows.find((r) => r.seq >= eh.seq && r.seq <= asOf && r.status !== "open")?.seq, ehMs = Date.parse(String(eh.t ?? ""))
      const reopen = allGapRows.find((r) => {
        if (!(r.seq > eh.seq && r.seq <= asOf && r.status === "open")) return false
        const rMs = Date.parse(String(r.t ?? ""))
        const inDurWin = durWinS !== undefined && durWinS > 0 && ((Number.isFinite(ehMs) && Number.isFinite(rMs)) ? (rMs - ehMs) <= durWinS * 1000 : true)
        const classicReopen = inDurWin && (((closedSeq !== undefined && r.seq > closedSeq && (installSeq === undefined || r.seq > installSeq)) || closerRed(r)))
        const postDeployReopen =
          (r.post_deploy_falsified === true && (durWinS === undefined || durWinS > 0) && r.seq > (installSeq ?? eh.seq)) ||
          (inDurWin && installSeq !== undefined && r.seq > installSeq && typeof r.last_seq === "number" && r.last_seq > installSeq)
        return classicReopen || postDeployReopen
      })
      if (reopen !== undefined) { const dw = creditWeights(idx, landSel!.id, t, { by: DETECTOR, r: 0 }, isGraderRow); out.push({ id: reopen.id, ok: true, r: 0, judged: landSel!.id, key: `durability|${eh.id}|${reopen.id}`, cells: new Set(dw.keys()), weights: dw, by: DETECTOR, deadline: false, episodeGapKey }) }
    } else if (runnable && landInEp && obs.before === "failed" && (obs.after === "failed" || !allTrue)) {
      seenPair.set(pairKey, latestGap.seq); const weights = creditWeights(idx, landSel!.id, t, { by: DETECTOR, r: 0 }, isGraderRow)
      out.push({ id: latestGap.id, originId: eh.id, ok: true, r: 0, judged: landSel!.id, key: `gapObs|${eh.id}`, cells: new Set(weights.keys()), weights, by: DETECTOR, deadline: false, episodeGapKey }); calibrateVerdicts(false)
    } else {
      const refused = obs.before === "not_reproduced" ? "not_reproduced" : (obs.before === "not_runnable" || obs.after === "not_runnable") ? "not_runnable" : "unclean"
      if (refused !== "not_runnable") seenPair.set(pairKey, latestGap.seq); out.push({ id: latestGap.id, ok: false, r: 1, judged: latestGap.id, key: `gapObs|${eh.id}`, cells: new Set(), weights: new Map(), by: DETECTOR, deadline: false, refused })
    }
  }
  const hasEndedHop = (sid: string, limSeq: number): boolean => (lv.hopsBySel.get(sid) ?? []).some((h) => h.role === WALK && h.phase === "ended" && h.seq <= limSeq && h.seq <= atSeq)
  for (const obs of detOpObs) {
    if (obs.before !== "failed" || obs.after !== "passed") continue; const gapId = String(obs.gap_id ?? ""), opSelId = String(obs.verified_selection_ref ?? ""); if (gapId === "" || opSelId === "") continue
    const gRows = (byGap.get(gapId) ?? []).filter((r) => r.seq <= obs.seq), latestGap = gRows.at(-1); if (latestGap === undefined) continue
    const { epSince, epIds, epOpen, hasRepo } = epOf(gRows, latestGap), opKey = `op|${gapId}|${epOpen[0] ?? latestGap.id}`, opSel = sels.get(opSelId)
    if (hasRepo || seenPair.has(opKey) || opSel === undefined || failed.has(opSel.id) || !(opSel.seq > epSince && opSel.seq < obs.seq) || !(epIds.has(String(opSel.root)) || [opSel.pool_refs, opSel.input_refs].flat().map(String).some((id) => epIds.has(id))) || !hasEndedHop(opSel.id, obs.seq)) continue
    seenPair.set(opKey, latestGap.seq); const weights = creditWeights(idx, opSel.id, t, { by: DETECTOR, r: 1 }, isGraderRow)
    out.push({ id: latestGap.id, originId: obs.id, ok: true, r: 1, judged: opSel.id, key: `gapObs|${obs.id}`, cells: new Set(weights.keys()), weights, by: DETECTOR, deadline: false, episodeGapKey: `${gapId}|${epOpen[0] ?? latestGap.id}` })
  }
  return out
}
const sharedKeysMatch = (v: Row, art: Row): boolean => Object.keys(v).every((k) => META_KEYS.has(k) || v[k] === undefined || !Object.hasOwn(art, k) || typeof art[k] === "object" || String(v[k]) === String(art[k]))
const landGradesOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const lv = liveOf(all), t = travelAt(all, atSeq); if (t === undefined) return []
  const idx = indexAt(all, atSeq), { byId, sels } = idx, out = new Map<string, Grade>(), obsCal = observerStats(all, asOf, atSeq)
  const descVerdicts = (t.w_check !== undefined && t.w_check > 0)
    ? upTo(lv.byRole.get(DESCRIBED), atSeq, lv.maxSeq).filter((r) => (r.r === 0 || r.r === 1) && typeof r.tree === "string" && r.tree !== "")
    : []
  const relOf = (k: string | undefined): { p: number; n: number } => { const s = k ? obsCal.get(k) : undefined, n = (s?.wins ?? 0) + (s?.losses ?? 0); return { p: (1 + (s?.wins ?? 0)) / (2 + n), n } }
  for (const v of upTo(lv.personVerdicts, Math.min(asOf, atSeq), lv.maxSeq).sort((a, b) => a.seq - b.seq)) {
    const r = Number(v.r); if (!(r === 0 || r === 1)) continue
    const art = refsOfRow(v).map((id) => byId.get(id)).find((x) => x !== undefined && x.role === WALK && !BOOKKEEPING.has(x.shape) && typeof x.selection_ref === "string"), made = art === undefined ? undefined : sels.get(String(art.selection_ref))
    if (made === undefined || String(made.arm) !== TREATED || (r === 1 && art!.truncated === true) || !sharedKeysMatch(v, art!)) continue
    const weights = creditWeights(idx, made.id, t, { by: String(v.role), r }, isGraderRow), key = `land|${String(art!.tree ?? art!.id)}`, obsKey = v.role === PERSON ? observerKeyOf(v) : undefined, prev = out.get(key)
    if (prev !== undefined) { const curRel = v.role === DETECTOR ? { p: 1, n: 100 } : relOf(obsKey), prevRel = prev.by === DETECTOR ? { p: 1, n: 100 } : relOf(gradeMeta.get(prev)?.obs); if ((curRel.n >= 2 || prevRel.n >= 2) && curRel.p < prevRel.p - 0.2) continue }
    const g: Grade = { id: v.id, ok: true, r, judged: made.id, key, cells: new Set(weights.keys()), weights, by: String(v.role), deadline: false }
    if (obsKey !== undefined) gradeMeta.set(g, { obs: obsKey }); out.set(key, g)
    const landedTree = typeof art!.tree === "string" ? art!.tree : ""
    if (t.w_check !== undefined && t.w_check > 0 && landedTree !== "") {
      const actualFixed = r === 1
      for (const lvRow of descVerdicts) {
        if (lvRow.seq > v.seq || String(lvRow.tree ?? "") !== landedTree) continue
        const lvSel = sels.get(String(lvRow.selection_ref)), lvR = Number(lvRow.r)
        if (lvSel === undefined || String(lvSel.arm) !== TREATED || idx.failed.has(lvSel.id) || !(lvR === 0 || lvR === 1) || (!actualFixed && lvR !== 1)) continue
        const calKey = `verdictCal|${v.id}|${lvRow.id}`
        out.set(calKey, { id: lvRow.id, ok: true, r: actualFixed ? (lvR === 1 ? 1 : 0) : 0, judged: lvSel.id, key: calKey, cells: new Set([String(lvSel.cell)]), weights: new Map([[String(lvSel.cell), t.w_check]]), by: "verdict_cal", deadline: false })
      }
    }
  }
  return [...out.values()]
}
const observerStatsOf = (all: Row[], asOf: number, atSeq: number): Map<string, { wins: number; losses: number }> => {
  const lv = liveOf(all), lim = Math.min(asOf, atSeq), stats = new Map<string, { wins: number; losses: number }>(), detObs = gapObservations(all, asOf, atSeq).filter((g) => g.by === DETECTOR && g.ok)
  const detVerdicts = upTo(lv.byRole.get(DETECTOR), lim, lv.maxSeq).filter((r) => (r.r === 0 || r.r === 1) && refsOfRow(r).length > 0); if (detObs.length === 0 && detVerdicts.length === 0) return stats
  const truthByTarget = new Map<string, number>(); for (const d of detVerdicts) for (const ref of refsOfRow(d)) truthByTarget.set(ref, Number(d.r))
  for (const g of detObs) { const src = lv.byId.get(g.originId ?? g.id), landOut = (lv.endedHops.get(targetCallIdOf((src?.output ?? {}) as Record<string, unknown>))?.output ?? {}) as Record<string, unknown>; if (typeof landOut.tree === "string" && landOut.tree !== "") truthByTarget.set(`tree:${landOut.tree}`, g.r); truthByTarget.set(g.id, g.r) }
  for (const p of upTo(lv.byRole.get(PERSON), lim, lv.maxSeq)) {
    if (!(p.r === 0 || p.r === 1) || refsOfRow(p).length === 0) continue
    let gt = typeof p.tree === "string" ? truthByTarget.get(`tree:${p.tree}`) : undefined
    if (gt === undefined) for (const ref of refsOfRow(p)) if (truthByTarget.has(ref)) { gt = truthByTarget.get(ref); break }
    if (gt === undefined) continue; const k = observerKeyOf(p), s = stats.get(k) ?? { wins: 0, losses: 0 }; if (Number(p.r) === gt) s.wins++; else s.losses++; stats.set(k, s)
  }
  return stats
}
const consumptionAt = (all: Row[], lv: LiveIndex, index: Index, asOf: number, atSeq: number) => {
  const isHead = asOf >= lv.maxSeq && atSeq >= lv.maxSeq && lv.inSeqOrder
  if (isHead && lv.consState !== undefined && lv.consState.len <= all.length) {
    const st = lv.consState, touched = new Set<string>(); let reset = false
    for (let i = st.len; i < all.length; i++) { const r = all[i]!; if (((r.shape === SHAPE_SCHEMA && (r.role === OWNER || r.role === DESCRIBED)) || (r.shape === INFRA_WINDOW && r.role === OWNER)) || (r.shape === FAILURE && r.role === WALK && r.kind !== "skip" && (index.sels.get(String(r.selection_ref))?.seq ?? Infinity) <= st.maxSeq)) { reset = true; break }; if (r.shape === SELECTION) touched.add(r.id); else if (typeof r.selection_ref === "string" && (r.role === DESCRIBED || r.role === WALK)) touched.add(r.selection_ref) }
    if (!reset) {
      const consumed = consumedOf(index), { sels, failed } = index
      for (const sid of touched) { const s = sels.get(sid); if (s === undefined || failed.has(sid)) continue; const tr = String(s.arm) === TREATED; for (const id of consumed(s)) { st.consumedIds.add(id); if (tr) { const l = st.consumersById.get(id); if (l === undefined) st.consumersById.set(id, [s]); else if (!l.includes(s)) l.push(s) } } }
      st.len = all.length; st.maxSeq = lv.maxSeq; return st
    }
  }
  const extras = indexExtras.get(index), hit = extras?.consAt.get(asOf); if (hit !== undefined) return hit
  const consumed = consumedOf(index), { sels, failed } = index, consumedIds = new Set<string>(), consumersById = new Map<string, Row[]>()
  const selList = lv.inSeqOrder && sels === lv.sels ? (lv.byShape.get(SELECTION) ?? []) : [...sels.values()].sort((a, b) => a.seq - b.seq)
  for (const s of selList) { if (s.seq > asOf || failed.has(s.id)) continue; const tr = String(s.arm) === TREATED; for (const id of consumed(s)) { consumedIds.add(id); if (tr) pushTo(consumersById, id, s) } }
  const v = { len: all.length, maxSeq: lv.maxSeq, consumedIds, consumersById }; if (isHead) lv.consState = v; extras?.consAt.set(asOf, v); return v
}
export const consumptionInfoAt = (all: Row[], asOf: number, atSeq: number) => consumptionAt(all, liveOf(all), indexAt(all, atSeq), asOf, atSeq)
const unconsumedSchemasOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const t = travelAt(all, atSeq), w = t?.w_check ?? 0.5; if (!(w > 0)) return EMPTY_GRADES
  const lv = liveOf(all), coinedTargets = coinedTargetsAt(lv, atSeq); if (coinedTargets.size === 0) return EMPTY_GRADES
  const index = indexAt(all, atSeq), { byId, sels, failed } = index, { consumedIds } = consumptionAt(all, lv, index, asOf, atSeq), lim = Math.min(asOf, atSeq), settledRoots = new Set<string>(), failedRoots = new Set<string>()
  for (const k of standing(all, asOf, atSeq)) if (k.ok && (k.by === PERSON || k.by === DETECTOR)) for (const id of rootsOfStandingJudged(byId.get(k.judged), sels)) { settledRoots.add(id); if (k.r === 0) failedRoots.add(id) }
  for (const k of gapObservations(all, asOf, atSeq)) if (k.by === DETECTOR && k.ok) { settledRoots.add(k.id); if (k.r === 0) failedRoots.add(k.id); const r = sels.get(k.judged)?.root; if (typeof r === "string") { settledRoots.add(r); if (k.r === 0) failedRoots.add(r) } }
  if (settledRoots.size === 0) return EMPTY_GRADES
  const earliestConsumerSeq = new Map<string, number>(), note = (sh: string, sq: number) => { if (sh !== "" && sq < (earliestConsumerSeq.get(sh) ?? Infinity)) earliestConsumerSeq.set(sh, sq) }
  for (const r of upTo(lv.byShape.get(ACTIVITY_TEMPLATE), lim, lv.maxSeq)) if (r.retired !== true && Array.isArray((r.sig as { in?: unknown } | undefined)?.in)) for (const sh of (r.sig as { in: unknown[] }).in) note(String(sh), r.seq)
  for (const r of upTo(lv.byShape.get(SHAPE_SCHEMA), lim, lv.maxSeq)) if ((r.role === OWNER || r.role === DESCRIBED) && r.retired !== true) for (const inp of [r.inputs ?? []].flat().map(shapeOf)) note(inp, r.seq)
  const out: Grade[] = [], seenSettled = new Map<string, number>()
  for (const d of upTo(lv.candDescribed, lim, lv.maxSeq)) {
    const sh = String(d.shape), sid = String(d.selection_ref), s = sels.get(sid)
    if (!coinedTargets.has(sh) || s === undefined || s.seq > lim || String(s.arm) !== TREATED || failed.has(sid) || typeof s.root !== "string" || !settledRoots.has(s.root)) continue
    const seen = (seenSettled.get(sh) ?? 0) + 1; seenSettled.set(sh, seen)
    if (consumedIds.has(d.id) || !((earliestConsumerSeq.get(sh) ?? Infinity) < d.seq || failedRoots.has(s.root) || seen > 4)) continue
    const sc = `schema/${sh}`; out.push({ id: d.id, ok: true, r: 0, judged: sid, key: `unconsumed-schema|${d.id}`, cells: new Set([sc]), weights: new Map([[sc, w]]), by: "schema", deadline: false, leafOnly: true })
  }
  return out.length > 0 ? out : EMPTY_GRADES
}
const childEndedHopsOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const t = travelAt(all, atSeq), w = t?.w_use_win ?? 0.2; if (!(w > 0)) return EMPTY_GRADES
  const lv = liveOf(all), index = indexAt(all, atSeq), { byId, sels, failed } = index, lim = Math.min(asOf, atSeq), childHopsBySel = childTemplateHopsAt(lv, lim)
  if (childHopsBySel.size === 0) return EMPTY_GRADES
  const failedRoots = new Set<string>()
  for (const k of standing(all, asOf, atSeq)) if (k.r === 0 && (k.by === PERSON || k.by === DETECTOR || k.deadline)) for (const id of rootsOfStandingJudged(byId.get(k.judged), sels)) failedRoots.add(id)
  for (const k of gapObservations(all, asOf, atSeq)) if (k.by === DETECTOR && k.ok && k.r === 0) { const s = sels.get(k.judged); if (typeof s?.root === "string") failedRoots.add(s.root); failedRoots.add(k.id) }
  const failedCallIds = new Set(upTo(lv.walkFailures, lim, lv.maxSeq).map((f) => String(f.call_id ?? "")).filter(Boolean)), out: Grade[] = []
  for (const [sid, hops] of childHopsBySel) {
    const s = sels.get(sid); if (s === undefined || s.seq > lim || String(s.arm) !== TREATED || !failed.has(sid) || (typeof s.root === "string" && failedRoots.has(s.root))) continue
    for (const h of hops) if (h.ended && h.endSeq !== undefined && h.endSeq <= lim && !failedCallIds.has(h.callId)) out.push({ id: h.callId, originId: s.id, ok: true, r: 1, judged: s.id, key: `child-ended|${sid}|${h.callId}`, cells: new Set([`run/${h.templateRef}`]), weights: new Map([[`run/${h.templateRef}`, w]]), by: "hop", deadline: false, leafOnly: true })
  }
  return out.length > 0 ? out : EMPTY_GRADES
}
const testVerdictOf = (rule: Row | undefined) => ({ reasons: new Set(Array.isArray(rule?.test_reasons) ? rule.test_reasons.filter((x): x is string => typeof x === "string") : DEFAULT_TEST_REASONS), categories: new Set(Array.isArray(rule?.test_categories) ? rule.test_categories.filter((x): x is string => typeof x === "string") : DEFAULT_TEST_CATEGORIES) })
const contextUseGradesOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const lv = liveOf(all), idx = indexAt(all, atSeq), { byId, sels } = idx, rootGrade = new Map<string, number>(), lapsedRoots = new Set<string>(), rootsFor = (id: string) => rootsOfStandingJudged(byId.get(id), sels)
  for (const k of standing(all, asOf, atSeq)) if ((k.deadline && k.r === 0) || ((k.by === PERSON || k.by === DETECTOR) && k.r === 0)) for (const id of rootsFor(k.judged)) { if (k.deadline) lapsedRoots.add(id); rootGrade.set(id, 0) }
  for (const k of standing(all, asOf, atSeq)) if ((k.by === PERSON || k.by === DETECTOR) && k.r === 1) for (const id of rootsFor(k.judged)) if (!lapsedRoots.has(id) && rootGrade.get(id) !== 0) rootGrade.set(id, 1)
  const gapRule = upTo(lv.byShape.get(CREDITS), atSeq, lv.maxSeq).filter((r) => r.role === OWNER && String(r.target) === GAP).sort((a, b) => a.seq - b.seq).at(-1), { reasons: testReasons, categories: testCategories } = testVerdictOf(gapRule), gapCall = typeof gapRule?.by_call === "string" && gapRule.by_call !== "" ? gapRule.by_call : undefined
  const hops = gapCall === undefined ? [] : upTo(lv.byShape.get(HOP), atSeq, lv.maxSeq).filter((r) => r.role === WALK), byCallStarted = gapCall === undefined ? new Map<string, string>() : new Map(hops.filter((r) => r.phase === "started" && r.pointer_type === gapCall).map((r) => [String(r.call_id), String(r.selection_ref)])), byCallEnded = gapCall === undefined ? [] : hops.filter((r) => r.phase === "ended" && byCallStarted.has(String(r.call_id)))
  const obsDet = gapObservations(all, asOf, atSeq).filter((k) => k.by === DETECTOR && k.ok), obsLoseKeys = new Set(obsDet.filter((k) => k.r === 0).map((k) => k.episodeGapKey).filter((x): x is string => x !== undefined)), obsWinKeys = new Set(obsDet.filter((k) => k.r === 1).map((k) => k.episodeGapKey).filter((x): x is string => x !== undefined && !obsLoseKeys.has(x)))
  const byGap = new Map<string, Row[]>(), episodeOfRow = new Map<string, string>()
  for (const r of upTo(lv.byShape.get(GAP), atSeq, lv.maxSeq).filter((x) => x.role === DETECTOR && x.gap_id !== undefined).sort((a, b) => a.seq - b.seq)) pushTo(byGap, String(r.gap_id), r)
  for (const gs of byGap.values()) {
    let open: Row[] = [], openIds = new Set<string>(), landedSinceSeq = 0
    for (const c of gs) {
      if (c.status === "open") {
        open.push(c); openIds.add(c.id); const epId = open[0]!.id; episodeOfRow.set(c.id, epId); if (obsWinKeys.has(`${String(c.gap_id)}|${epId}`) && c.seq <= asOf) rootGrade.set(epId, 1)
        if (closerRed(c) && c.seq <= asOf && ![c, ...open].some((r) => typeof r.category === "string" && testCategories.has(r.category)) && byCallEnded.some((e) => { if (e.seq <= landedSinceSeq || e.seq >= c.seq) return false; const es = sels.get(byCallStarted.get(String(e.call_id)) ?? ""); return es !== undefined && (openIds.has(String(es.root)) || [es.pool_refs, es.input_refs].flat().map(String).some((id) => openIds.has(id))) })) { rootGrade.set(epId, 0); landedSinceSeq = c.seq }
        continue
      }
      if (open.length > 0) { const epId = open[0]!.id; episodeOfRow.set(c.id, epId); if (c.seq <= asOf) { if (obsWinKeys.has(`${String(c.gap_id)}|${epId}`)) rootGrade.set(epId, 1); else if ((typeof c.closed_reason === "string" && testReasons.has(c.closed_reason)) || [c, ...open].some((r) => typeof r.category === "string" && testCategories.has(r.category))) rootGrade.delete(epId) } }
      open = []; openIds = new Set(); landedSinceSeq = c.seq
    }
  }
  const epTargets = new Map<string, { epId: string; target: string; repId: string; r: number; shapes: Set<string> }>()
  const limCtx = Math.min(asOf, atSeq)
  for (const d of upTo(lv.byRole.get(DESCRIBED), limCtx, lv.maxSeq)) {
    if (d.shape === OUTCOME) continue; const s = sels.get(String(d.selection_ref)); if (s === undefined || String(s.arm) !== TREATED || typeof s.root !== "string") continue
    const epId = episodeOfRow.get(s.root) ?? s.root, rootR = rootGrade.get(epId); if (rootR === undefined) continue; const target = String(d.shape), epKey = `${epId}\0${target}`
    const rec = epTargets.get(epKey) ?? (() => { const x = { epId, target, repId: d.id, r: rootR, shapes: new Set<string>() }; epTargets.set(epKey, x); return x })()
    for (const id of [d.uses ?? []].flat()) { const src = byId.get(String(id)); if (src !== undefined && typeof src.shape === "string" && src.shape !== "") rec.shapes.add(src.shape) }
  }
  for (const s of upTo(lv.byShape.get(SELECTION), limCtx, lv.maxSeq)) {
    if (String(s.arm) !== TREATED || typeof s.root !== "string" || idx.failed.has(s.id)) continue
    const a = String(s.a ?? ""); if ((!a.startsWith("run/") && !a.startsWith("call/")) || a === "run/ephemeral") continue
    const epId = episodeOfRow.get(s.root) ?? s.root, rootR = rootGrade.get(epId); if (rootR === undefined) continue
    const cellStr = String(s.cell ?? ""), pipe = cellStr.indexOf("|"), mv = pipe >= 0 ? cellStr.slice(0, pipe) : a
    if (mv === "") continue
    const epKey = `${epId}\0${mv}`
    const rec = epTargets.get(epKey) ?? (() => { const x = { epId, target: mv, repId: s.id, r: rootR, shapes: new Set<string>() }; epTargets.set(epKey, x); return x })()
    if (pipe >= 0) for (const tok of cellStr.slice(pipe + 1).split(",")) if (tok !== "") rec.shapes.add(tok)
  }
  return [...epTargets.values()].map((rec) => { const cells = new Set<string>([`context|${rec.target}|*`, ...[...rec.shapes].map((s) => `context|${rec.target}|${s}`)]); return { id: rec.repId, ok: true, r: rec.r, judged: rec.repId, key: `ctx|${rec.epId}|${rec.target}`, cells, weights: new Map([...cells].map((c) => [c, 1])), by: "use", deadline: false } })
}
let refolds: Refold[] = []
export const drainRefolds = (): Refold[] => { const out = refolds; refolds = []; return out }, noteRefold = (r: Refold): void => { refolds.push(r) }
const memo = <T>(f: (all: Row[], asOf: number, atSeq: number) => T, dirty?: (r: Row, lv: LiveIndex, maxSeq: number) => boolean) => {
  const byList = new WeakMap<Row[], { n: number; at: Map<string, T> }>()
  return (all: Row[], asOf: number, atSeq: number): T => {
    const lv = liveOf(all), isHead = dirty !== undefined && asOf >= lv.maxSeq && atSeq >= lv.maxSeq && lv.inSeqOrder
    if (isHead) {
      const hc = lv.headCache.get(f.name)
      if (hc !== undefined && hc.len <= all.length) {
        let changed = false; for (let i = hc.len; i < all.length; i++) if (dirty(all[i]!, lv, hc.maxSeq)) { changed = true; break }
        if (!changed && (hc.nextDueAt === undefined || (lv.rowMs.at(-1) ?? -Infinity) < hc.nextDueAt)) { hc.len = all.length; hc.maxSeq = lv.maxSeq; return hc.val as T }
      }
      const t0 = performance.now(), v = f(all, asOf, atSeq); refolds.push({ fold: f.name, rows: all.length, ms: Math.round(performance.now() - t0) })
      let nextDueAt: number | undefined; if (f.name === "gradesOf") { const now = lv.rowMs.at(-1) ?? NaN; for (const r of lv.byRole.get(DESCRIBED) ?? []) if (isDeadline(r) && Number(r.at) >= now && (nextDueAt === undefined || Number(r.at) < nextDueAt)) nextDueAt = Number(r.at) }
      lv.headCache.set(f.name, { len: all.length, maxSeq: lv.maxSeq, val: v, nextDueAt }); return v
    }
    let c = byList.get(all); if (c === undefined || c.n !== all.length) { c = { n: all.length, at: new Map() }; byList.set(all, c) }
    const k = `${asOf}|${atSeq}`, hit = c.at.get(k); if (hit !== undefined) return hit
    const t0 = performance.now(), v = f(all, asOf, atSeq); refolds.push({ fold: f.name, rows: all.length, ms: Math.round(performance.now() - t0) })
    if (c.at.size >= 8) c.at.delete(c.at.keys().next().value as string); c.at.set(k, v); return v
  }
}
const isCfg = (r: Row) => (r.role === OWNER && (r.shape === CREDITS || r.shape === INFRA_WINDOW || r.shape === SHAPE_SCHEMA || r.shape === HOLD_FACT || r.shape === CHANNEL)) || (r.role === DESCRIBED && r.shape === SHAPE_SCHEMA) || r.shape === ACTIVITY_TEMPLATE
const dirtyFail = (r: Row, lv: LiveIndex, maxSeq: number) => (lv.sels.get(String(r.selection_ref))?.seq ?? Infinity) <= maxSeq || (lv.made.get(String(r.selection_ref))?.length ?? 0) > 0 || (lv.walkOutputs.get(String(r.selection_ref))?.length ?? 0) > 0
export const grades = memo(gradesOf, (r, lv, maxSeq) => isCfg(r) || r.shape === OUTCOME || r.role === PERSON || isDeadline(r) || (r.shape === FAILURE && r.role === WALK && (r.waits_for === "person" || (lv.sels.get(String(r.selection_ref))?.seq ?? Infinity) <= maxSeq)))
export const moveFailures = memo(moveFailuresOf, (r, lv) => isCfg(r) || (r.role === DESCRIBED && typeof (r.spend as { fallback_from?: unknown } | undefined)?.fallback_from === "string") || (r.shape === HOP && typeof r.template_ref === "string") || (r.shape === FAILURE && (r.kind !== "skip" || (Array.isArray(r.unbound) ? r.unbound.length > 0 : typeof r.unbound === "string" && r.unbound !== ""))) || (r.shape === SELECTION && typeof r.root === "string" && lv.failedRootActs.has(`${r.root}\0${r.writer}\0${String(r.a ?? "")}`)))
export const landGrades = memo(landGradesOf, (r, lv, maxSeq) => isCfg(r) || (((r.role === PERSON || r.role === DETECTOR) && (r.r === 0 || r.r === 1) && refsOfRow(r).some((id) => { const x = lv.byId.get(id); return x !== undefined && x.role === WALK && !BOOKKEEPING.has(x.shape) })) || (r.shape === FAILURE && (lv.sels.get(String(r.selection_ref))?.seq ?? Infinity) <= maxSeq)) || (r.shape === HOP && r.phase === "ended" && (r.output as { shape?: unknown } | undefined)?.shape === GAP_OBSERVATION))
export const contextUseGrades = memo(contextUseGradesOf, (r) => isCfg(r) || r.shape === OUTCOME || r.role === PERSON || isDeadline(r) || r.shape === GAP || r.shape === GAP_OBSERVATION || r.shape === SELECTION || (r.role === DESCRIBED && Array.isArray(r.uses) && r.uses.length > 0) || (r.shape === HOP && r.phase === "ended" && (r.output as { shape?: unknown } | undefined)?.shape === GAP_OBSERVATION))
export const gapObservations = memo(gapObservationsOf, (r, lv) => isCfg(r) || r.shape === GAP || r.shape === GAP_OBSERVATION || (r.shape === FAILURE && (() => { const fs = lv.sels.get(String(r.selection_ref)); return fs === undefined || [fs.root, fs.pool_refs, fs.input_refs].flat().some((id) => lv.byId.get(String(id))?.shape === GAP) })()) || (r.shape === HOP && r.phase === "ended" && (r.output as { shape?: unknown } | undefined)?.shape === GAP_OBSERVATION))
const unconsumedSchemas = memo(unconsumedSchemasOf, (r, lv, maxSeq) => isCfg(r) || r.shape === OUTCOME || r.role === PERSON || r.shape === GAP_OBSERVATION || (r.shape === HOP && r.phase === "ended" && (r.output as { shape?: unknown } | undefined)?.shape === GAP_OBSERVATION) || (r.shape === FAILURE && dirtyFail(r, lv, maxSeq)) || (lv.coinedDescribedIds.size > 0 && ((r.role === DESCRIBED && lv.coinedTargets.has(String(r.shape))) || ((r.shape === SELECTION || r.role === DESCRIBED || (r.shape === HOP && r.bound !== undefined)) && [...refsOfRow(r), ...[r.uses ?? []].flat().map(String), ...boundIdsOf(r.bound), ...(typeof r.from === "string" ? [r.from] : []), ...(typeof (r.frontier as { id?: unknown } | undefined)?.id === "string" ? [String((r.frontier as { id: string }).id)] : [])].some((id) => lv.coinedDescribedIds.has(id))))))
const childEndedHops = memo(childEndedHopsOf, (r, lv, maxSeq) => isCfg(r) || (r.shape === HOP && typeof r.template_ref === "string") || r.shape === OUTCOME || r.role === PERSON || r.shape === GAP_OBSERVATION || (r.shape === FAILURE && dirtyFail(r, lv, maxSeq)))
const REGRESSION_GAP_CATEGORIES = new Set(["failing_test", "typecheck_error", "authority_widening", "gate_candidate_refused", "producer_regression"])
const processViabilityOf = (all: Row[], asOf: number, atSeq: number): Grade[] => {
  const t = travelAt(all, atSeq); if (t === undefined) return EMPTY_GRADES
  const lv = liveOf(all), lim = Math.min(asOf, atSeq), idx = indexAt(all, atSeq), { byId, sels, failed } = idx
  const st = standing(all, asOf, atSeq), lg = landGrades(all, asOf, atSeq)
  const gradedRoots = new Set<string>(), gradedTrees = new Set<string>(), rejectedRoots = new Set<string>()
  for (const k of st) {
    if (!k.ok || (k.by !== PERSON && k.by !== DETECTOR)) continue
    for (const id of rootsOfStandingJudged(byId.get(k.judged), sels)) { gradedRoots.add(id); if (k.r === 0) rejectedRoots.add(id) }
  }
  for (const k of lg) {
    if (!k.ok) continue
    const tree = k.key.startsWith("land|") ? k.key.slice(5) : ""
    if (tree) gradedTrees.add(tree)
    const r = sels.get(k.judged)?.root
    if (typeof r === "string") { gradedRoots.add(r); if (k.r === 0) rejectedRoots.add(r) }
  }
  const out: Grade[] = []
  const durMs = (t.durability_window_s ?? 3600) * 1000
  const openRegGaps = upTo(lv.byShape.get(GAP), lim, lv.maxSeq).filter((g) => g.role === DETECTOR && g.status === "open" && typeof g.repo === "string" && g.repo !== "" && REGRESSION_GAP_CATEGORIES.has(String(g.category ?? "")))
  const { byCommit: installByCommit, byRepo: installsByRepo } = installIndexAt(lv, lim)
  const vesselsByRepo = new Map<string, Set<string>>()
  for (const r of upTo(lv.byShape.get("repository"), lim, lv.maxSeq).filter((x) => x.role === OWNER && x.retired !== true && typeof x.repo === "string" && x.repo !== "")) {
    const rp = String(r.repo), set = vesselsByRepo.get(rp) ?? new Set<string>([rp])
    if (typeof r.vessel_id === "string" && r.vessel_id !== "") set.add(r.vessel_id)
    for (const u of [r.units ?? []].flat()) if (typeof u === "string" && u !== "") set.add(u.replace(/\.service$/, ""))
    vesselsByRepo.set(rp, set)
  }
  type DeployedLand = { hop: Row; sel: Row; rootRow: Row; repo: string; head: string; tree: string; deploySeq: number; nextDeploySeq: number; vessels: Set<string> }
  const deployedLands: DeployedLand[] = []
  for (const h of upTo(lv.byShape.get(HOP), lim, lv.maxSeq)) {
    if (h.role !== WALK || h.phase !== "ended" || typeof h.output !== "object" || h.output === null) continue
    const o = h.output as Record<string, unknown>
    if (o.shape !== "gitLand" || o.pushed !== true) continue
    const sel = sels.get(String(h.selection_ref ?? ""))
    if (sel === undefined || String(sel.arm) !== TREATED || failed.has(sel.id) || typeof sel.root !== "string") continue
    const rootRow = byId.get(sel.root)
    if (rootRow === undefined) continue
    const repo = typeof o.repo === "string" ? o.repo : "", head = typeof o.head === "string" ? o.head : "", tree = typeof o.tree === "string" ? o.tree : ""
    const deploySeq = (head !== "" ? installByCommit.get(head) : undefined) ?? (repo !== "" ? (installsByRepo.get(repo) ?? []).find((sq) => sq >= h.seq) : undefined) ?? h.seq
    const vessels = vesselsByRepo.get(repo) ?? new Set<string>(repo !== "" ? [repo] : [])
    deployedLands.push({ hop: h, sel, rootRow, repo, head, tree, deploySeq, nextDeploySeq: Infinity, vessels })
  }
  deployedLands.sort((a, b) => a.deploySeq - b.deploySeq || a.hop.seq - b.hop.seq)
  for (let i = 0; i < deployedLands.length; i++) {
    const cur = deployedLands[i]!
    for (let j = i + 1; j < deployedLands.length; j++) {
      const nxt = deployedLands[j]!
      if (nxt.repo !== cur.repo || nxt.deploySeq <= cur.deploySeq) continue
      cur.nextDeploySeq = nxt.deploySeq; break
    }
  }
  const consumed = consumedOf(idx)
  for (const dl of deployedLands) {
    const h = dl.hop, hMs = Date.parse(String(h.t ?? ""))
    const regGap = dl.repo !== "" ? openRegGaps.find((g) => g.repo === dl.repo && g.seq > dl.deploySeq && g.seq < dl.nextDeploySeq && (Number.isFinite(hMs) && Number.isFinite(Date.parse(String(g.t ?? ""))) ? (Date.parse(String(g.t)) - hMs) <= durMs : true)) : undefined
    if (regGap !== undefined) {
      const baseW = creditWeights(idx, dl.sel.id, t, { by: DETECTOR, r: 0 }, isGraderRow)
      const weights = new Map([...baseW].map(([c, w]) => [c, w * t.w_close]))
      if (weights.size > 0) out.push({ id: regGap.id, originId: regGap.id, ok: true, r: 0, judged: dl.sel.id, key: `post-deploy-reg|${h.id}|${regGap.id}`, cells: new Set(weights.keys()), weights, by: "viability", deadline: false })
    } else if (dl.rootRow.shape !== GAP && !gradedRoots.has(dl.rootRow.id) && !(dl.tree !== "" && gradedTrees.has(dl.tree))) {
      const baseW = creditWeights(idx, dl.sel.id, t, { by: DETECTOR, r: 1 }, isGraderRow)
      const mult = t.w_use_win ?? 0.5
      if (mult > 0) {
        const weights = new Map([...baseW].map(([c, w]) => [c, w * mult]))
        if (weights.size > 0) out.push({ id: h.id, originId: h.id, ok: true, r: 1, judged: dl.sel.id, key: `viability-land|${dl.rootRow.id}|${String(h.call_id ?? h.id)}`, cells: new Set(weights.keys()), weights, by: "viability", deadline: false })
      }
    }
  }
  if (deployedLands.length > 0) {
    for (const k of st) {
      if (!k.ok || k.by !== PERSON) continue
      const kSeq = byId.get(k.originId ?? k.id)?.seq ?? byId.get(k.judged)?.seq ?? 0
      const epRoots = new Set(rootsOfStandingJudged(byId.get(k.judged), sels))
      const epSels: Row[] = []
      for (const rid of epRoots) for (const s of lv.selsByRoot.get(rid) ?? []) if (s.seq <= lim && String(s.arm) === TREATED && !failed.has(s.id)) epSels.push(s)
      const epRefRows = new Set<Row>()
      for (const rid of epRoots) { const rr = byId.get(rid); if (rr) epRefRows.add(rr) }
      for (const s of epSels) for (const cid of consumed(s)) { const cr = byId.get(cid); if (cr) epRefRows.add(cr) }
      const jRow = byId.get(k.judged)
      if (jRow) for (const ref of refsOfRow(jRow)) { const rr = byId.get(ref); if (rr) epRefRows.add(rr) }
      for (const dl of deployedLands) {
        if (kSeq <= dl.deploySeq || epRoots.has(dl.rootRow.id)) continue
        const matchedVessel = dl.vessels.size > 0 && [...epRefRows].some((r) => !BOOKKEEPING.has(r.shape) && r.seq > dl.deploySeq && r.seq < dl.nextDeploySeq && dl.vessels.has(String(r.writer ?? "")))
        if (!matchedVessel) continue
        const mult = t.gamma * (k.r === 0 ? t.w_person : (t.w_use_win ?? 0.2))
        if (mult <= 0) continue
        const baseW = creditWeights(idx, dl.sel.id, t, { by: PERSON, r: k.r }, isGraderRow)
        const weights = new Map([...baseW].map(([c, w]) => [c, w * mult]))
        if (weights.size > 0) out.push({ id: k.id, originId: k.originId ?? k.id, ok: true, r: k.r, judged: dl.sel.id, key: `post-deploy-outcome|${dl.hop.id}|${k.id}`, cells: new Set(weights.keys()), weights, by: "viability", deadline: false })
      }
    }
  }
  const canonVal = (v: unknown): unknown => Array.isArray(v) ? v.map(canonVal) : typeof v === "object" && v !== null ? Object.fromEntries(Object.keys(v as Record<string, unknown>).sort().map((k) => [k, canonVal((v as Record<string, unknown>)[k])])) : v
  const canonNonMeta = (r: Row): string => JSON.stringify(Object.fromEntries(Object.keys(r).filter((k) => !META_KEYS.has(k)).sort().map((k) => [k, canonVal(r[k])])))
  const crossConsumedRoots = new Set<string>()
  const reuseW = t.w_use_win ?? 0.2
  const { consumersById } = consumptionAt(all, lv, idx, asOf, atSeq)
  for (const [artId, consumers] of consumersById) {
    const art = byId.get(artId)
    if (art === undefined || art.seq > lim || BOOKKEEPING.has(art.shape) || isGraderRow(art) || isDeadline(art) || art.shape === "request" || art.shape === ACTIVITY_TEMPLATE || art.shape === SHAPE_SCHEMA || art.shape === SHAPE_DESCRIPTION) continue
    if (art.role !== WALK && art.role !== DESCRIBED) continue
    const prodSel = sels.get(String(art.selection_ref ?? ""))
    if (prodSel === undefined || String(prodSel.arm) !== TREATED || failed.has(prodSel.id) || typeof prodSel.root !== "string" || prodSel.root === "" || rejectedRoots.has(prodSel.root)) continue
    const crossConsumer = consumers.find((c) => c.seq <= lim && !failed.has(c.id) && typeof c.root === "string" && c.root !== "" && c.root !== prodSel.root && !rejectedRoots.has(c.root))
    if (crossConsumer === undefined) continue
    crossConsumedRoots.add(prodSel.root)
    if (reuseW <= 0) continue
    const cell = String(prodSel.cell ?? "")
    if (cell === "" || isIdleCell(cell)) continue
    out.push({ id: crossConsumer.id, originId: art.id, ok: true, r: 1, judged: prodSel.id, key: `viability-reuse|${art.id}`, cells: new Set([cell]), weights: new Map([[cell, reuseW]]), by: "viability", deadline: false, leafOnly: true })
  }
  const noopW = t.w_check ?? 0.5
  if (noopW > 0) {
    const settledNoopRoots = new Map<string, number>()
    for (const r of upTo(lv.byRole.get(DESCRIBED), lim, lv.maxSeq)) {
      if (r.shape !== "request" || typeof r.none !== "string" || r.none.trim() === "") continue
      const s = sels.get(String(r.selection_ref ?? ""))
      if (s === undefined || String(s.arm) !== TREATED || failed.has(s.id) || typeof s.root !== "string" || s.root === "") continue
      if (r.seq > (settledNoopRoots.get(s.root) ?? -1)) settledNoopRoots.set(s.root, r.seq)
    }
    for (const f of upTo(lv.byShape.get(FAILURE), lim, lv.maxSeq)) {
      if (f.role !== WALK || f.ends !== "stall" || typeof f.root !== "string" || f.root === "") continue
      if (f.seq > (settledNoopRoots.get(f.root) ?? -1)) settledNoopRoots.set(f.root, f.seq)
    }
    for (const [rootId, settledSeq] of settledNoopRoots) {
      if (gradedRoots.has(rootId) || crossConsumedRoots.has(rootId)) continue
      const rootRow = byId.get(rootId)
      if (rootRow === undefined || rootRow.shape === GAP || rootRow.shape === ARM) continue
      const rootSels = (lv.selsByRoot.get(rootId) ?? []).filter((s) => s.seq <= lim && String(s.arm) === TREATED && !failed.has(s.id)).sort((a, b) => a.seq - b.seq)
      if (rootSels.some((s) => s.seq > settledSeq && (String(s.a ?? "").startsWith("call/") || String(s.a ?? "").startsWith("run/")))) continue
      const outputsByShape = new Map<string, Row[]>(), selByOutput = new Map<string, Row>()
      for (const s of rootSels) {
        const a = String(s.a ?? "")
        if (!a.startsWith("call/") && !a.startsWith("run/")) continue
        for (const wo of lv.walkOutputs.get(s.id) ?? []) {
          if (wo.seq > lim || BOOKKEEPING.has(wo.shape) || isGraderRow(wo)) continue
          pushTo(outputsByShape, wo.shape, wo)
          selByOutput.set(wo.id, s)
        }
      }
      const multiShapes: Array<{ first: Row; last: Row }> = []
      for (const list of outputsByShape.values()) {
        if (list.length >= 2) {
          list.sort((a, b) => a.seq - b.seq)
          multiShapes.push({ first: list[0]!, last: list[list.length - 1]! })
        }
      }
      if (multiShapes.length === 0) continue
      if (!multiShapes.every(({ first, last }) => canonNonMeta(first) === canonNonMeta(last))) continue
      const latestPair = multiShapes.sort((a, b) => b.last.seq - a.last.seq)[0]!
      const mutSel = rootSels.filter((s) => s.seq > latestPair.first.seq && s.seq <= latestPair.last.seq && (String(s.a ?? "").startsWith("call/") || String(s.a ?? "").startsWith("run/"))).at(-1) ?? selByOutput.get(latestPair.last.id)
      if (mutSel === undefined) continue
      const baseW = creditWeights(idx, mutSel.id, t, { by: DETECTOR, r: 0 }, isGraderRow)
      const weights = new Map([...baseW].map(([c, w]) => [c, w * noopW]))
      if (weights.size === 0) continue
      out.push({ id: latestPair.last.id, originId: latestPair.last.id, ok: true, r: 0, judged: mutSel.id, key: `viability-noop|${rootId}|${latestPair.last.id}`, cells: new Set(weights.keys()), weights, by: "viability", deadline: false })
    }
  }
  return out.length > 0 ? out : EMPTY_GRADES
}
export const processViability = memo(processViabilityOf, (r, lv, maxSeq) => isCfg(r) || r.shape === OUTCOME || r.role === PERSON || r.shape === GAP || r.shape === "gitDiff" || r.shape === "conceptStored" || (r.role === DESCRIBED && r.shape === "request" && typeof r.none === "string") || (r.shape === HOP && r.phase === "ended" && (r.output as { shape?: unknown } | undefined)?.shape === "gitLand") || (r.shape === SELECTION && typeof r.root === "string") || (r.shape === FAILURE && (r.ends === "stall" || dirtyFail(r, lv, maxSeq))))
export const observerStats = memo(observerStatsOf, (r, lv) => isCfg(r) || (r.role === PERSON && (r.r === 0 || r.r === 1)) || (r.role === DETECTOR && (r.r === 0 || r.r === 1) && refsOfRow(r).some((id) => lv.personCitedIds.has(id))) || r.shape === GAP || r.shape === GAP_OBSERVATION || (r.shape === HOP && r.phase === "ended" && (r.output as { shape?: unknown } | undefined)?.shape === GAP_OBSERVATION))
const standMemo = new WeakMap<Grade[], Grade[]>(); export const standing = (all: Row[], asOf: number, atSeq: number): Grade[] => { const g = grades(all, asOf, atSeq); let s = standMemo.get(g); if (s === undefined) { s = latestOf(g); standMemo.set(g, s) }; return s }
export const fresh = { grades: gradesOf, moveFailures: moveFailuresOf, gapObservations: gapObservationsOf, landGrades: landGradesOf }
const latestGradesOf = (all: Row[], asOf: number, atSeq: number, t: Travel | undefined): Grade[] => {
  const lv = liveOf(all), byId = lv.byId
  const obsCal = observerStats(all, asOf, atSeq), obsMult = (k: Grade): number => { const ok = gradeMeta.get(k)?.obs; if (!ok) return 1; const s = obsCal.get(ok), n = (s?.wins ?? 0) + (s?.losses ?? 0); return n < 3 ? 1 : Math.min(1.5, (2 * (1 + s!.wins)) / (2 + n)) }
  const scale = (k: Grade, w: number): Grade => { const g = { ...k, weights: new Map([...k.weights].map(([c, v]) => [c, v * w])) }; const m = gradeMeta.get(k); if (m !== undefined) gradeMeta.set(g, m); return g }
  const by = (k: Grade, w: "w_person" | "w_lapse" | "w_close") => { const m = w === "w_person" ? obsMult(k) : 1; return t === undefined ? (m === 1 ? k : scale(k, m)) : scale(k, t[w] * m) }
  const originated = standing(all, asOf, atSeq).flatMap((k) => k.deadline && k.r === 0 ? [by(k, "w_lapse")] : k.by === PERSON ? [by(k, "w_person")] : k.by === DETECTOR ? [by(k, "w_close")] : [])
  const landed = landGrades(all, asOf, atSeq).map((k) => by(k, k.by === DETECTOR ? "w_close" : "w_person")), scaledObs = gapObservations(all, asOf, atSeq).flatMap((k) => k.by === DETECTOR ? (k.ok ? [by(k, "w_close")] : []) : [k])
  const m = new Map<string, Grade>()
  for (const gs of [originated, moveFailures(all, asOf, atSeq), scaledObs, landed, unconsumedSchemas(all, asOf, atSeq), childEndedHops(all, asOf, atSeq), processViability(all, asOf, atSeq)]) {
    for (const k of gs) m.set(k.key, k)
  }
  const seqOf = (k: Grade): number => gradeMeta.get(k)?.seq ?? byId.get(k.originId ?? k.id)?.seq ?? byId.get(k.judged)?.seq ?? 0
  const ordered = [...m.values()].sort((a, b) => (seqOf(a) - seqOf(b)) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  const priorPrec = new Map<string, number>()
  const out: Grade[] = []
  for (const k of ordered) {
    let cur = k
    if (k.r === 0 && k.by === PERSON && !k.leafOnly && k.weights.size >= 2) {
      let maxRaw = 0
      let maxInv = 0
      const invEntries: Array<[string, number]> = []
      for (const [c, w] of k.weights) {
        if (w > maxRaw) maxRaw = w
        const p = priorPrec.get(baseMove(move(c))) ?? 2
        const inv = w / p
        if (inv > maxInv) maxInv = inv
        invEntries.push([c, inv])
      }
      if (maxInv > 0 && maxRaw > 0) {
        const nextWeights = new Map<string, number>()
        for (const [c, inv] of invEntries) {
          nextWeights.set(c, (inv / maxInv) * maxRaw)
        }
        cur = { ...k, weights: nextWeights }
        const meta = gradeMeta.get(k)
        if (meta !== undefined) gradeMeta.set(cur, meta)
      }
    }
    const maxByMove = new Map<string, number>()
    for (const [c, w] of cur.weights) {
      const bm = baseMove(move(c))
      if (w > (maxByMove.get(bm) ?? 0)) maxByMove.set(bm, w)
    }
    for (const [bm, w] of maxByMove) {
      priorPrec.set(bm, (priorPrec.get(bm) ?? 2) + w)
    }
    out.push(cur)
  }
  return out
}
const reachOf = (all: Row[]) => { const x = (outcomeSchemaOf(all)?.schema as Record<string, unknown> | undefined)?.["x-reach"] as Record<string, unknown> | undefined; return typeof x?.from === "string" && typeof x?.field === "string" ? { from: x.from, field: x.field } : undefined }
const targetIndex = (() => { const byList = new WeakMap<Row[], { n: number; key: string; byId: Map<string, Row>; of: Map<string, Row[]> }>(); return (all: Row[], src: { from: string; field: string }) => { const key = `${src.from}|${src.field}`, c = byList.get(all); if (c !== undefined && c.n === all.length && c.key === key) return c; const lv = liveOf(all), of = new Map<string, Row[]>(); for (const r of lv.byShape.get(src.from) ?? []) for (const id of [r.input_refs].flat().map(String)) pushTo(of, id, r); const v = { n: all.length, key, byId: lv.byId, of }; byList.set(all, v); return v } })()
export const tally = (all: Row[], asOf: number, atSeq: number): Tally => {
  const t: Tally = { written: { answer: 0, lapse: 0, detector: 0 }, counted: { answer: 0, lapse: 0, detector: 0 }, refused: {}, untargeted: 0 }, src = reachOf(all), idx = src === undefined ? undefined : targetIndex(all, src), obsDet = gapObservations(all, asOf, atSeq).filter((x) => x.by === DETECTOR && !x.key.startsWith("durability|"))
  for (const g of [...grades(all, asOf, atSeq).filter((x) => x.by === DESCRIBED), ...obsDet]) {
    const kind = g.by === DETECTOR ? "detector" : g.deadline ? "lapse" : "answer"; t.written[kind]++
    if (g.ok) t.counted[kind]++; else t.refused[g.refused ?? "other"] = (t.refused[g.refused ?? "other"] ?? 0) + 1
    if (src !== undefined && idx !== undefined && g.ok && kind === "answer" && g.r === 1) { const o = idx.byId.get(g.id), newest = (idx.of.get(String(o?.root ?? o?.event_ref ?? "")) ?? []).filter((r) => r.seq <= (o?.seq ?? Infinity)).sort((a, b) => b.seq - a.seq)[0]; if (!Array.isArray(newest?.[src.field]) || (newest?.[src.field] as unknown[]).length === 0) t.untargeted++ }
  }
  return t
}
let stabCache: { firstId: string; len: number; sec: number; val: Row | undefined } | undefined
let stabReachMemo: { g1: Grade[]; g2: Grade[]; g3: Grade[]; pts: Array<[number, number]> } | undefined
export const computeStability = (all: Row[], nowMs = Date.now()): Row | undefined => {
  const lv = liveOf(all), sec = Math.floor(nowMs / 1000); if (stabCache !== undefined && stabCache.firstId === lv.firstId && stabCache.len === all.length && stabCache.sec === sec) return stabCache.val
  const rule = (lv.byShape.get(CREDITS) ?? []).filter((r) => r.role === OWNER && String(r.target) === STABILITY).sort((a, b) => a.seq - b.seq).at(-1), windowS = typeof rule?.window_s === "number" && Number.isFinite(rule.window_s) && rule.window_s > 0 ? rule.window_s : undefined
  if (windowS === undefined) { stabCache = { firstId: lv.firstId, len: all.length, sec, val: undefined }; return undefined }
  const head = lv.maxSeq === -Infinity ? 0 : lv.maxSeq, { byId, sels } = lv, windowStart = nowMs - windowS * 1000
  const inMs = (ms: number) => Number.isFinite(ms) && ms > windowStart && ms <= nowMs, inWindow = (t: unknown) => inMs(Date.parse(String(t ?? "")))
  let cells_new = 0, templates_new = 0
  if (lv.inSeqOrder) { for (const ms of lv.earliestCellMs.values()) if (inMs(ms)) cells_new++; for (const ms of lv.tplMs) if (inMs(ms)) templates_new++ }
  else { const earliestCell = new Map<string, string>(); for (const s of [...sels.values()].sort((a, b) => a.seq - b.seq)) if (typeof s.cell === "string" && s.cell !== "" && !isIdleCell(s.cell) && !earliestCell.has(s.cell)) earliestCell.set(s.cell, String(s.t ?? "")); for (const t of earliestCell.values()) if (inWindow(t)) cells_new++; for (const r of lv.byShape.get(ACTIVITY_TEMPLATE) ?? []) if ((r.role === DESCRIBED || r.role === WALK) && inWindow(r.t)) templates_new++ }
  const g1 = standing(all, head, head), g2 = landGrades(all, head, head), g3 = gapObservations(all, head, head)
  if (stabReachMemo === undefined || stabReachMemo.g1 !== g1 || stabReachMemo.g2 !== g2 || stabReachMemo.g3 !== g3) {
    const pts: Array<[number, number]> = []
    for (const k of [...g1.filter((x) => (x.by === PERSON || x.by === DETECTOR) && x.ok && x.r === 1), ...g2.filter((x) => x.ok && x.r === 1), ...g3.filter((k) => k.by === DETECTOR && k.ok && k.r === 1)]) {
      const srcRow = byId.get(k.originId ?? k.id), ms = srcRow ? (lv.msById.get(srcRow.id) ?? NaN) : NaN; if (!Number.isFinite(ms)) continue
      const judgedCell = (sels.get(k.judged) ?? sels.get(String(byId.get(k.judged)?.selection_ref ?? "")))?.cell, originCell = k.originId !== undefined ? sels.get(String(srcRow!.selection_ref ?? ""))?.cell : undefined
      let n = 0; for (const [cell, g] of k.weights) if (g > 0 && cell !== judgedCell && cell !== originCell) n++; if (n > 0) pts.push([ms, n])
    }
    stabReachMemo = { g1, g2, g3, pts }
  }
  let cells_reached = 0; for (const [ms, n] of stabReachMemo.pts) if (inMs(ms)) cells_reached += n
  const windowEndT = new Date(nowMs).toISOString(), res: Row = { shape: STABILITY, id: `${STABILITY}:${head}`, writer: "records", role: "records", seq: head, t: windowEndT, input_refs: [], window_end_seq: head, window_end_t: windowEndT, cells_new, templates_new, cells_reached, mixing: cells_reached / windowS, growth: (cells_new + templates_new) / windowS, keeps_up: cells_reached >= (cells_new + templates_new) }
  stabCache = { firstId: lv.firstId, len: all.length, sec, val: res }; return res
}
const allTemplateOwnStatsOf = (all: Row[], asOf: number, atSeq: number): Map<string, { n: number; alpha: number; beta: number; rate: number }> => {
  const ci = cellIdxOf(all, asOf, atSeq, travelAt(all, atSeq)); if (ci.tplStats !== undefined) return ci.tplStats
  const acc = new Map<string, { n: number; wins: number; losses: number }>()
  for (const k of ci.latest) { const byTpl = new Map<string, number>(); for (const [x, g] of k.weights) { const mv = baseMove(move(x)); if (mv.startsWith("run/") && g > 0) { const tid = mv.slice(4); if (g > (byTpl.get(tid) ?? 0)) byTpl.set(tid, g) } }; for (const [tid, w] of byTpl) { const s = acc.get(tid) ?? { n: 0, wins: 0, losses: 0 }; s.n++; s.wins += k.r * w; s.losses += (1 - k.r) * w; acc.set(tid, s) } }
  return (ci.tplStats = new Map([...acc].map(([tid, s]) => { const alpha = 1 + s.wins, beta = 1 + s.losses; return [tid, { n: s.n, alpha, beta, rate: alpha / (alpha + beta) }] })))
}
export const allTemplateOwnStats = allTemplateOwnStatsOf, templateOwnStats = (all: Row[], tplId: string, asOf: number, atSeq: number) => allTemplateOwnStats(all, asOf, atSeq).get(tplId) ?? { n: 0, alpha: 1, beta: 1, rate: 0.5 }
export const allSchemaOwnStats = (all: Row[], asOf: number, atSeq: number): Map<string, { n: number; alpha: number; beta: number; rate: number }> => {
  const ci = cellIdxOf(all, asOf, atSeq, travelAt(all, atSeq)), acc = new Map<string, { n: number; wins: number; losses: number }>()
  for (const k of ci.latest) {
    const byTarget = new Map<string, number>()
    for (const [x, g] of k.weights) { const mv = baseMove(move(x)); if (mv.startsWith("schema/") && g > 0) { const target = mv.slice(7); if (g > (byTarget.get(target) ?? 0)) byTarget.set(target, g) } }
    for (const [target, w] of byTarget) { const s = acc.get(target) ?? { n: 0, wins: 0, losses: 0 }; s.n++; s.wins += k.r * w; s.losses += (1 - k.r) * w; acc.set(target, s) }
  }
  return new Map([...acc].map(([target, s]) => { const alpha = 1 + s.wins, beta = 1 + s.losses; return [target, { n: s.n, alpha, beta, rate: alpha / (alpha + beta) }] }))
}
const addBucket = (m: Map<string, PsiBucket>, k: string, occ: PsiMap, sign: 1 | -1): void => { let b = m.get(k); if (b === undefined) { if (sign < 0) return; b = { sum: {}, n: 0 }; m.set(k, b) }; b.n += sign; for (const [s, v] of Object.entries(occ)) { const nv = (b.sum[s] ?? 0) + sign * v; if (nv <= 1e-12) delete b.sum[s]; else b.sum[s] = nv }; if (b.n <= 0) m.delete(k) }
const avgBucket = (b: PsiBucket | undefined): PsiMap => { if (!b || b.n <= 0) return {}; const out: PsiMap = {}; for (const [k, v] of Object.entries(b.sum)) if (v > 1e-12) out[k] = Math.min(1, v / b.n); return out }
const psiShapeOf = (r: Row): string =>
  r.shape === HOP
    ? (r.phase === "ended" && r.kind !== "produce" && (r.output as { declined?: unknown } | undefined)?.declined !== true && typeof (r.output as { shape?: unknown } | undefined)?.shape === "string"
        ? String((r.output as { shape: string }).shape)
        : "")
    : (!BOOKKEEPING.has(r.shape) && !isGraderRow(r)) ? String(r.shape) : ""
const computePsiIndex = memo(function computePsiIndexOf(all: Row[], asOf: number, atSeq: number) {
  const lv = liveOf(all), idx = indexAt(all, atSeq), consumed = consumedOf(idx), { byId, sels, failed } = idx, t = travelAt(all, atSeq), gamma = t?.gamma ?? 0.9, maxD = Math.min(t?.depth ?? 8, 8)
  const applyOcc = (st: PsiState, s: Row, occ: PsiMap | undefined, sign: 1 | -1) => { if (occ === undefined || typeof s.cell !== "string") return; const c = String(s.cell), mv = baseMove(move(c)), ak = asker(c); addBucket(st.byCell, c, occ, sign); addBucket(st.byMove, mv, occ, sign); addBucket(st.byKind, kindOf(c), occ, sign); if (ak !== undefined) { let m = st.byAsker.get(mv); if (m === undefined) { if (sign < 0) return; m = new Map(); st.byAsker.set(mv, m) }; addBucket(m, ak, occ, sign) } }
  const recordStepIdx = (st: PsiState, s: Row) => {
    if (s.seq > atSeq || s.seq > asOf || String(s.arm) !== TREATED || failed.has(s.id)) return
    const rk = typeof s.root === "string" && s.root !== "" ? s.root : ""
    if (rk !== "" && !st.stepIdx.has(s.id)) {
      const nextIdx = (st.rootCounts.get(rk) ?? 0) + 1
      st.rootCounts.set(rk, nextIdx)
      st.stepIdx.set(s.id, nextIdx)
    }
  }
  const calcOcc = (st: PsiState, sid: string): PsiMap | undefined => {
    const occ: PsiMap = {}, visited = new Set<string>([sid]), baseStep = st.stepIdx.get(sid)
    let lvl = [sid]
    for (let d = 0; lvl.length > 0 && d <= maxD; d++) {
      const next: string[] = []
      for (const cur of lvl) {
        const curStep = st.stepIdx.get(cur)
        const effD = cur === sid ? 0 : (baseStep !== undefined && curStep !== undefined && curStep > baseStep ? Math.max(d, curStep - baseStep) : d)
        if (effD <= maxD) {
          const w = Math.pow(gamma, effD)
          for (const shp of st.produced.get(cur) ?? []) if (w > (occ[shp] ?? 0)) occ[shp] = w
        }
        for (const n of st.fwd.get(cur) ?? []) if (!visited.has(n) && !failed.has(n)) { visited.add(n); next.push(n) }
      }
      lvl = next
    }
    return Object.keys(occ).length === 0 ? undefined : occ
  }
  const addEdge = (st: PsiState, pId: string, cId: string) => { const fl = st.fwd.get(pId) ?? []; if (!fl.includes(cId)) { fl.push(cId); st.fwd.set(pId, fl); pushTo(st.rev, cId, pId) } }
  const lookup = (st: PsiState) => (cell: string): PsiMap => { const mv = baseMove(move(cell)), ak = asker(cell); return avgBucket(st.byCell.get(cell) ?? (ak ? st.byAsker.get(mv)?.get(ak) : undefined) ?? st.byMove.get(mv)) }
  const isHead = asOf >= lv.maxSeq && atSeq >= lv.maxSeq
  if (isHead && lv.psiState !== undefined && lv.psiState.gamma === gamma && lv.psiState.maxD === maxD && lv.psiState.len <= all.length) {
    const st = lv.psiState, seeds = new Set<string>(), newSels = new Set<string>(); let reset = false
    for (let i = st.len; i < all.length; i++) {
      const r = all[i]!; if ((r.shape === SHAPE_SCHEMA && (r.role === OWNER || r.role === DESCRIBED)) || (r.shape === INFRA_WINDOW && r.role === OWNER) || (r.shape === FAILURE && r.role === WALK)) { reset = true; break }
      if (r.shape === SELECTION) { recordStepIdx(st, r); newSels.add(r.id); seeds.add(r.id) }
      if (typeof r.selection_ref === "string") { const sid = r.selection_ref, s = sels.get(sid); if (s === undefined) continue; if (String(s.arm) === TREATED && !failed.has(sid)) { const shp = psiShapeOf(r); if (shp !== "") { let set = st.produced.get(sid); if (set === undefined) { set = new Set(); st.produced.set(sid, set) }; set.add(shp); seeds.add(sid) }; if (r.role === DESCRIBED || r.role === WALK) { newSels.add(sid); seeds.add(sid) } } }
    }
    if (!reset) {
      for (const sid of newSels) { const c = sels.get(sid); if (c === undefined || String(c.arm) !== TREATED || failed.has(sid)) continue; for (const x of consumed(c)) { const pSel = sels.get(String(byId.get(x)?.selection_ref)); if (pSel !== undefined && String(pSel.arm) === TREATED && !failed.has(pSel.id) && pSel.seq < c.seq && (typeof c.root !== "string" || typeof pSel.root !== "string" || c.root === pSel.root)) { addEdge(st, pSel.id, c.id); seeds.add(pSel.id) } } }
      const dirty = new Set<string>(seeds); let lvl = [...seeds]; for (let d = 0; lvl.length > 0 && d < maxD; d++) { const next: string[] = []; for (const cur of lvl) for (const anc of st.rev.get(cur) ?? []) if (!dirty.has(anc)) { dirty.add(anc); next.push(anc) }; lvl = next }
      for (const sid of dirty) { const s = sels.get(sid); if (s === undefined) continue; const prev = st.occBySel.get(sid); if (prev !== undefined) { applyOcc(st, s, prev, -1); st.occBySel.delete(sid) }; if (String(s.arm) === TREATED && !failed.has(sid) && typeof s.cell === "string") { const occ = calcOcc(st, sid); if (occ !== undefined) { st.occBySel.set(sid, occ); applyOcc(st, s, occ, 1) } } }
      st.len = all.length; return lookup(st)
    }
  }
  const st: PsiState = { gamma, maxD, len: all.length, produced: new Map(), fwd: new Map(), rev: new Map(), occBySel: new Map(), byCell: new Map(), byAsker: new Map(), byMove: new Map(), byKind: new Map(), stepIdx: new Map(), rootCounts: new Map() }
  for (const s of [...sels.values()].sort((a, b) => a.seq - b.seq)) recordStepIdx(st, s)
  const addProd = (r: Row) => { if (r.seq > atSeq || r.seq > asOf || typeof r.selection_ref !== "string") return; const s = sels.get(r.selection_ref); if (s === undefined || String(s.arm) !== TREATED || failed.has(s.id)) return; const shp = psiShapeOf(r); if (shp !== "") { let set = st.produced.get(s.id); if (set === undefined) { set = new Set(); st.produced.set(s.id, set) }; set.add(shp) } }
  for (const list of lv.made.values()) for (const r of list) addProd(r); for (const list of lv.walkOutputs.values()) for (const r of list) addProd(r); for (const r of lv.endedHops.values()) addProd(r)
  for (const c of sels.values()) { if (c.seq > asOf || String(c.arm) !== TREATED || failed.has(c.id)) continue; for (const x of consumed(c)) { const pSel = sels.get(String(byId.get(x)?.selection_ref)); if (pSel !== undefined && String(pSel.arm) === TREATED && !failed.has(pSel.id) && pSel.seq < c.seq && (typeof c.root !== "string" || typeof pSel.root !== "string" || c.root === pSel.root)) addEdge(st, pSel.id, c.id) } }
  for (const s of sels.values()) { if (s.seq > asOf || String(s.arm) !== TREATED || failed.has(s.id) || typeof s.cell !== "string") continue; const occ = calcOcc(st, s.id); if (occ === undefined) continue; st.occBySel.set(s.id, occ); applyOcc(st, s, occ, 1) }
  if (isHead) lv.psiState = st; return lookup(st)
})
const addMsBucket = (m: Map<string, MsBucket>, k: string, dt: number, sign: 1 | -1 = 1): void => {
  const b = m.get(k)
  if (b === undefined) { if (sign > 0) m.set(k, { sum: dt, n: 1 }) }
  else { b.sum += sign * dt; b.n += sign; if (b.n <= 0) m.delete(k) }
}
const applyMs = (st: MsState, s: Row, dt: number, sign: 1 | -1): void => {
  const c = String(s.cell), mv = baseMove(move(c)), ak = asker(c)
  addMsBucket(st.byCell, c, dt, sign); addMsBucket(st.byMove, mv, dt, sign)
  if (ak !== undefined) { let m = st.byAsker.get(mv); if (m === undefined) { if (sign < 0) return; m = new Map(); st.byAsker.set(mv, m) }; addMsBucket(m, ak, dt, sign) }
  if (kindOf(c) === "produce") { const segs = mv.split("/"), chId = segs.length >= 3 ? segs[segs.length - 1] : undefined; if (chId !== undefined && st.channelIds.has(chId)) addMsBucket(st.byChannel, chId, dt, sign) }
}
const computeMsIndex = memo(function computeMsIndexOf(all: Row[], asOf: number, atSeq: number): (cell: string) => number | undefined {
  if (asOf <= 0) return () => undefined
  const lim = Math.min(asOf, atSeq), lv = liveOf(all), idx = indexAt(all, atSeq), { sels, made, failed } = idx
  const selDt = (s: Row): number | undefined => {
    if (s.seq > lim || String(s.arm) !== TREATED || failed.has(s.id) || typeof s.cell !== "string" || isIdleCell(s.cell)) return undefined
    let minStart = Infinity, maxEnd = -Infinity
    for (const h of lv.hopsBySel.get(s.id) ?? []) {
      if (h.role !== WALK || h.seq > lim) continue
      if (h.phase === "ended" && (h.output as { declined?: unknown } | undefined)?.declined === true) return undefined
      const hm = lv.msById.get(h.id); if (hm === undefined || !Number.isFinite(hm)) continue
      if (h.phase === "started" && hm < minStart) minStart = hm; if (h.phase === "ended" && hm > maxEnd) maxEnd = hm
    }
    const dt = maxEnd - minStart; return Number.isFinite(dt) && dt > 0 ? dt : undefined
  }
  const lookup = (st: MsState) => (cell: string): number | undefined => {
    const mv = baseMove(move(cell)), ak = asker(cell), segs = kindOf(cell) === "produce" ? mv.split("/") : [], chId = segs.length >= 3 && st.channelIds.has(segs[segs.length - 1]!) ? segs[segs.length - 1] : undefined
    const b = st.byCell.get(cell) ?? (ak !== undefined ? st.byAsker.get(mv)?.get(ak) : undefined) ?? st.byMove.get(mv) ?? (chId !== undefined ? st.byChannel.get(chId) : undefined)
    if (b !== undefined && b.n > 0) return Math.round(b.sum / b.n)
    const tpl = mv.startsWith("run/") && mv !== "run/ephemeral" ? idx.byId.get(mv.slice(4)) : undefined, stepMs = tpl?.shape === ACTIVITY_TEMPLATE && Array.isArray(tpl.calls) ? (tpl.calls as Array<{ shape?: unknown }>).map((x) => st.byMove.get(`call/${String(x?.shape ?? "")}`)).filter((x): x is MsBucket => x !== undefined && x.n > 0) : []
    return stepMs.length > 0 ? Math.round(stepMs.reduce((a, x) => a + x.sum / x.n, 0)) : undefined
  }
  const isHead = asOf >= lv.maxSeq && atSeq >= lv.maxSeq
  if (isHead && lv.msState !== undefined && lv.msState.len <= all.length) {
    const st = lv.msState, touched = new Set<string>(); let reset = false
    for (let i = st.len; i < all.length; i++) { const r = all[i]!; if (isCfg(r) || (r.role === OWNER && r.shape === CHANNEL)) { reset = true; break }; if (r.shape === SELECTION) touched.add(r.id); else if (typeof r.selection_ref === "string" && (r.shape === HOP || r.role === DESCRIBED || (r.shape === FAILURE && r.role === WALK))) touched.add(r.selection_ref) }
    if (!reset) {
      for (const sid of touched) { const s = sels.get(sid); if (!s) continue; const prev = st.dtBySel.get(sid); if (prev !== undefined) { applyMs(st, s, prev, -1); st.dtBySel.delete(sid) }; const dt = selDt(s); if (dt !== undefined) { st.dtBySel.set(sid, dt); applyMs(st, s, dt, 1) } }
      st.len = all.length; return lookup(st)
    }
  }
  const channelIds = new Set<string>(); for (const c of upTo(lv.byShape.get(CHANNEL), atSeq, lv.maxSeq)) if (c.role === OWNER) channelIds.add(c.id)
  const st: MsState = { len: all.length, channelIds, dtBySel: new Map(), byCell: new Map(), byAsker: new Map(), byMove: new Map(), byChannel: new Map() }
  for (const s of sels.values()) { const dt = selDt(s); if (dt !== undefined) { st.dtBySel.set(s.id, dt); applyMs(st, s, dt, 1) } }
  if (isHead) lv.msState = st; return lookup(st)
}, (r) => isCfg(r) || (r.role === OWNER && r.shape === CHANNEL) || (r.shape === HOP && r.phase === "ended") || (r.shape === FAILURE && r.role === WALK))
const applyUsd = (st: UsdState, s: Row, u: number, sign: 1 | -1) => {
  const c = String(s.cell), mv = baseMove(move(c)), ak = asker(c)
  addMsBucket(st.byCell, c, u, sign); addMsBucket(st.byMove, mv, u, sign)
  if (ak !== undefined) { let m = st.byAsker.get(mv); if (m === undefined) { if (sign < 0) return; m = new Map(); st.byAsker.set(mv, m) }; addMsBucket(m, ak, u, sign) }
  if (kindOf(c) === "produce") { const segs = mv.split("/"), chId = segs.length >= 3 ? segs[segs.length - 1] : undefined; if (chId !== undefined && st.channelIds.has(chId)) addMsBucket(st.byChannel, chId, u, sign) }
}
const computeUsdIndex = memo(function computeUsdIndexOf(all: Row[], asOf: number, atSeq: number): (cell: string) => number | undefined {
  if (asOf <= 0) return () => undefined
  const lim = Math.min(asOf, atSeq), lv = liveOf(all), idx = indexAt(all, atSeq), { sels } = idx
  const usdOfSpend = (sp: unknown): number | undefined => { const u = (sp as { cost_usd?: unknown } | null | undefined)?.cost_usd; return typeof u === "number" && Number.isFinite(u) && u >= 0 ? u : undefined }
  const selUsd = (s: Row): number | undefined => {
    if (s.seq > lim || String(s.arm) !== TREATED || typeof s.cell !== "string" || isIdleCell(s.cell)) return undefined
    const byCall = new Map<string, number>()
    const note = (key: string, u: number | undefined) => { if (u !== undefined) byCall.set(key, Math.max(byCall.get(key) ?? 0, u)) }
    const keyOf = (r: Row): string => typeof r.call_id === "string" && r.call_id !== "" ? r.call_id : r.id
    let hasMade = false
    for (const r of lv.made.get(s.id) ?? []) if (r.seq <= lim) { hasMade = true; note(keyOf(r), usdOfSpend(r.spend)) }
    for (const r of lv.descOutcomes.get(s.id) ?? []) if (r.seq <= lim) note(keyOf(r), usdOfSpend(r.spend))
    let hasEndedHop = false
    for (const h of lv.hopsBySel.get(s.id) ?? []) {
      if (h.seq > lim || h.phase !== "ended") continue
      hasEndedHop = true
      note(keyOf(h), usdOfSpend((h.output as { spend?: unknown } | null | undefined)?.spend))
    }
    for (const f of lv.failuresBySel.get(s.id) ?? []) if (f.seq <= lim) note(keyOf(f), usdOfSpend(f.spend))
    if (byCall.size > 0) { let sum = 0; for (const v of byCall.values()) sum += v; return sum }
    const k = kindOf(s.cell)
    if ((k === "call" || k === "run") && hasEndedHop && !hasMade) return 0
    return undefined
  }
  const roundUsd = (v: number): number => Math.round(v * 1e6) / 1e6
  const lookup = (st: UsdState) => (cell: string): number | undefined => {
    if (isIdleCell(cell)) return 0
    const k = kindOf(cell), mv = baseMove(move(cell)), ak = asker(cell), segs = k === "produce" ? mv.split("/") : [], chId = segs.length >= 3 && st.channelIds.has(segs[segs.length - 1]!) ? segs[segs.length - 1] : undefined
    const b = st.byCell.get(cell) ?? (ak !== undefined ? st.byAsker.get(mv)?.get(ak) : undefined) ?? st.byMove.get(mv) ?? (chId !== undefined ? st.byChannel.get(chId) : undefined)
    if (b !== undefined && b.n > 0) return roundUsd(b.sum / b.n)
    if (k === "call") return 0
    const tpl = mv.startsWith("run/") && mv !== "run/ephemeral" ? idx.byId.get(mv.slice(4)) : undefined
    if (tpl?.shape === ACTIVITY_TEMPLATE && Array.isArray(tpl.calls) && tpl.calls.length > 0) {
      const calls = tpl.calls as Array<{ shape?: unknown; via_ref?: unknown }>
      const stepUsd = calls.map((x) => st.byMove.get(`call/${String(x?.shape ?? "")}`)).filter((x): x is MsBucket => x !== undefined && x.n > 0)
      if (stepUsd.length === calls.length) return roundUsd(stepUsd.reduce((a, x) => a + x.sum / x.n, 0))
      if (calls.every((x) => x?.via_ref === undefined)) return 0
    }
    return undefined
  }
  const isHead = asOf >= lv.maxSeq && atSeq >= lv.maxSeq
  if (isHead && lv.usdState !== undefined && lv.usdState.len <= all.length) {
    const st = lv.usdState, touched = new Set<string>(); let reset = false
    for (let i = st.len; i < all.length; i++) { const r = all[i]!; if (isCfg(r) || (r.role === OWNER && r.shape === CHANNEL)) { reset = true; break }; if (r.shape === SELECTION) touched.add(r.id); else if (typeof r.selection_ref === "string" && (r.shape === HOP || r.role === DESCRIBED || (r.shape === FAILURE && r.role === WALK))) touched.add(r.selection_ref) }
    if (!reset) {
      for (const sid of touched) { const s = sels.get(sid); if (!s) continue; const prev = st.usdBySel.get(sid); if (prev !== undefined) { applyUsd(st, s, prev, -1); st.usdBySel.delete(sid) }; const u = selUsd(s); if (u !== undefined) { st.usdBySel.set(sid, u); applyUsd(st, s, u, 1) } }
      st.len = all.length; return lookup(st)
    }
  }
  const channelIds = new Set<string>(); for (const c of upTo(lv.byShape.get(CHANNEL), atSeq, lv.maxSeq)) if (c.role === OWNER) channelIds.add(c.id)
  const st: UsdState = { len: all.length, channelIds, usdBySel: new Map(), byCell: new Map(), byAsker: new Map(), byMove: new Map(), byChannel: new Map() }
  for (const s of sels.values()) { const u = selUsd(s); if (u !== undefined) { st.usdBySel.set(s.id, u); applyUsd(st, s, u, 1) } }
  if (isHead) lv.usdState = st; return lookup(st)
}, (r) => isCfg(r) || (r.role === OWNER && r.shape === CHANNEL) || r.role === DESCRIBED || (r.shape === HOP && r.phase === "ended") || (r.shape === FAILURE && r.role === WALK))
type Level = "cell" | "vessel" | "asker" | "move" | "kind" | "none"
const isSpreadContaminated = (ks: Grade[], match: (x: string) => boolean): boolean => { const byChild = new Map<string, { w: number; win: number }>(); for (const k of ks) for (const [x, g] of k.weights) if (match(x)) { const s = byChild.get(x) ?? { w: 0, win: 0 }; s.w += g; s.win += k.r * g; byChild.set(x, s) }; let minP = Infinity, maxP = -Infinity, n = 0; for (const s of byChild.values()) if (s.w >= 5) { const p = s.win / s.w; if (p < minP) minP = p; if (p > maxP) maxP = p; n++ }; return n >= 2 && (maxP - minP) > 0.4 }
type CellParts = { move: string; base: string; vessel: string | undefined; asker: string | undefined; kind: string }
const partMemo = new Map<string, CellParts>(), partOf = (x: string): CellParts => { let p = partMemo.get(x); if (p === undefined) { const mv = move(x); p = { move: mv, base: baseMove(mv), vessel: vesselOfMove(mv), asker: asker(x), kind: kindOf(x) }; partMemo.set(x, p) }; return p }
type StatSum = { wins: number; losses: number }; type RootBase = { halfLifeMs: number | undefined; refMs: number; maxMs: number; byEp: Map<string, StatSum>; byAsker: Map<string, StatSum>; byKind: Map<string, StatSum> }
type CellIdx = { latest: Grade[]; parts: Map<string, CellParts>; byCell: Map<string, Grade[]>; byVessel: Map<string, Grade[]>; byMove: Map<string, Grade[]>; byKind: Map<string, Grade[]>; byAsker: Map<string, Map<string, Grade[]>>; anyCell: boolean; key: unknown[]; tplStats?: Map<string, { n: number; alpha: number; beta: number; rate: number }>; postKey?: string; postMemo: Map<string, { alpha: number; beta: number; from: Level }>; rootBase?: RootBase }
const cellIdxCache = new WeakMap<Row[], CellIdx>()
const cellIdxOf = (all: Row[], asOf: number, atSeq: number, t: Travel | undefined): CellIdx => {
  const g1 = grades(all, asOf, atSeq), g2 = moveFailures(all, asOf, atSeq), g3 = gapObservations(all, asOf, atSeq), g4 = landGrades(all, asOf, atSeq), g5 = unconsumedSchemas(all, asOf, atSeq), g6 = childEndedHops(all, asOf, atSeq), g7 = observerStats(all, asOf, atSeq), g8 = processViability(all, asOf, atSeq)
  const key: unknown[] = [g1, g2, g3, g4, g5, g6, g7, g8, t?.w_person, t?.w_lapse, t?.w_close], prev = cellIdxCache.get(all)
  if (prev !== undefined && prev.key.every((x, i) => x === key[i])) return prev
  const latest = latestGradesOf(all, asOf, atSeq, t), byCell = new Map<string, Grade[]>(), byVessel = new Map<string, Grade[]>(), byMove = new Map<string, Grade[]>(), byKind = new Map<string, Grade[]>(), byAsker = new Map<string, Map<string, Grade[]>>(), pushU = <K>(m: Map<K, Grade[]>, key: K, k: Grade) => { const l = m.get(key) ?? []; if (l[l.length - 1] !== k) l.push(k); m.set(key, l) }
  for (const k of latest) { for (const x of k.weights.keys()) partOf(x); for (const x of k.cells) { const p = partOf(x); pushU(byCell, x, k); if (k.leafOnly) continue; if (p.vessel !== undefined) pushU(byVessel, p.move, k); pushU(byMove, p.base, k); pushU(byKind, p.kind, k); if (p.asker !== undefined) { const m = byAsker.get(p.base) ?? new Map<string, Grade[]>(); byAsker.set(p.base, m); pushU(m, p.asker, k) } } }
  const out: CellIdx = { latest, parts: partMemo, byCell, byVessel, byMove, byKind, byAsker, anyCell: latest.some((k) => k.cells.size > 0), key, postMemo: new Map() }; cellIdxCache.set(all, out); return out
}
const HEX_LEAF_RE = /^[0-9a-f]{32,64}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const digammaFold = (x0: number): number => {
  let x = x0, res = 0
  while (x < 6) { res -= 1 / x; x += 1 }
  const inv2 = 1 / (x * x)
  return res + Math.log(x) - 0.5 / x - inv2 * (1 / 12 - inv2 * (1 / 120 - inv2 / 252))
}
const h2Fold = (p: number): number => (p <= 1e-15 || p >= 1 - 1e-15) ? 0 : (-p * Math.log(p) - (1 - p) * Math.log(1 - p))
const betaIgFold = (a: number, b: number): number => {
  const p = a / (a + b)
  return Math.max(1e-12, h2Fold(p) - (digammaFold(a + b + 1) - (a * digammaFold(a + 1) + b * digammaFold(b + 1)) / (a + b)))
}
const scalarLeavesCache = new WeakMap<object, Array<[string, string]>>()
const scalarLeavesFold = (obj: unknown, prefix = "", depth = 0, out: Array<[string, string]> = []): Array<[string, string]> => {
  if (depth > 5 || obj === null || obj === undefined) return out
  if (depth === 0 && prefix === "" && out.length === 0 && typeof obj === "object") {
    const hit = scalarLeavesCache.get(obj)
    if (hit !== undefined) return hit
    const fresh: Array<[string, string]> = []
    if (Array.isArray(obj)) {
      const lim = Math.min(obj.length, 8)
      for (let i = 0; i < lim; i++) scalarLeavesFold(obj[i], String(i), 1, fresh)
    } else {
      for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
        if (META_KEYS.has(k)) continue
        scalarLeavesFold(v, k, 1, fresh)
      }
    }
    scalarLeavesCache.set(obj, fresh)
    return fresh
  }
  if (Array.isArray(obj)) {
    const lim = Math.min(obj.length, 8)
    for (let i = 0; i < lim; i++) scalarLeavesFold(obj[i], prefix ? `${prefix}.${i}` : String(i), depth + 1, out)
  } else if (typeof obj === "object") {
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (depth === 0 && META_KEYS.has(k)) continue
      scalarLeavesFold(v, prefix ? `${prefix}.${k}` : k, depth + 1, out)
    }
  } else if (typeof obj === "boolean" || (typeof obj === "number" && Number.isFinite(obj))) {
    if (prefix) out.push([prefix, JSON.stringify(obj)])
  } else if (typeof obj === "string" && obj.length > 0 && obj.length <= 120 && !HEX_LEAF_RE.test(obj)) {
    if (prefix) out.push([prefix, obj])
  }
  return out
}
const computeUnlockIgIndex = memo(function computeUnlockIgIndexOf(all: Row[], asOf: number, atSeq: number): (cell: string) => number | undefined {
  if (asOf <= 0) return () => undefined
  const lv = liveOf(all), lim = Math.min(asOf, atSeq), idx = indexAt(all, atSeq), { byId, sels, failed } = idx
  const ci = cellIdxOf(all, asOf, atSeq, travelAt(all, atSeq))
  if (ci.latest.length === 0) return () => undefined
  const guardedPaths = new Set<string>()
  for (const r of upTo(lv.byShape.get(ACTIVITY_TEMPLATE), atSeq, lv.maxSeq)) {
    if (r.retired === true) continue
    const sig = r.sig as { in?: unknown; where?: unknown } | undefined
    if (Array.isArray(sig?.in) && Array.isArray(sig?.where)) {
      const sigIn = sig.in
      sig.where.forEach((w, i) => {
        const sh = String(sigIn[i] ?? "")
        if (sh && typeof w === "object" && w !== null && !Array.isArray(w)) for (const p of Object.keys(w as Record<string, unknown>)) guardedPaths.add(`${sh}.${p}`)
      })
    }
    for (const c of [r.calls ?? []].flat()) {
      const wh = (c as { when?: unknown } | null)?.when
      if (typeof wh === "object" && wh !== null && !Array.isArray(wh)) {
        for (const p of Object.keys(wh as Record<string, unknown>)) {
          const m = p.match(/^calls\.\d+\.output\.(.+)$/)
          if (m) guardedPaths.add(m[1]!)
        }
      }
    }
  }
  const rootGrades = new Map<string, { r: number; effMv: string; seq: number }>()
  for (const k of ci.latest) {
    if (k.by === "hop" || k.by === "schema" || k.by === "use" || k.leafOnly) continue
    const jSel = sels.get(k.judged) ?? sels.get(String(byId.get(k.judged)?.selection_ref ?? ""))
    if (jSel === undefined || typeof jSel.root !== "string" || jSel.root === "" || failed.has(jSel.id)) continue
    const effMv = baseMove(move(String(jSel.cell ?? jSel.a ?? "")))
    if (!effMv) continue
    const prev = rootGrades.get(jSel.root)
    if (prev === undefined || jSel.seq >= prev.seq) rootGrades.set(jSel.root, { r: k.r >= 0.5 ? 1 : 0, effMv, seq: jSel.seq })
  }
  if (rootGrades.size === 0) return () => undefined
  const seenVals = new Map<string, Set<string>>(), recurrentKeys = new Set<string>()
  const pairPulls = new Map<string, number>(), pairUnlocks = new Map<string, Map<string, Map<string, number>>>()
  const effMargWl = new Map<string, [number, number]>(), bfEk = new Map<string, number>(), bfEkvWl = new Map<string, [number, number]>()
  const bumpPair = (b: string | null, a: string): string => { const pk = `${b ?? "__NONE__"}\0${a}`; pairPulls.set(pk, (pairPulls.get(pk) ?? 0) + 1); return pk }
  const bumpUnlock = (pk: string, sp: string, val: string) => {
    let km = pairUnlocks.get(pk); if (!km) { km = new Map(); pairUnlocks.set(pk, km) }
    let vm = km.get(sp); if (!vm) { vm = new Map(); km.set(sp, vm) }
    vm.set(val, (vm.get(val) ?? 0) + 1)
  }
  const byRootSels = new Map<string, Row[]>()
  for (const s of sels.values()) {
    if (s.seq > lim || String(s.arm) !== TREATED || failed.has(s.id) || typeof s.root !== "string" || s.root === "") continue
    const a = String(s.a ?? "")
    if (!a.startsWith("call/") && !a.startsWith("run/")) continue
    pushTo(byRootSels, s.root, s)
  }
  const orderedRoots = [...byRootSels.entries()].sort((a, b) => (a[1][0]?.seq ?? 0) - (b[1][0]?.seq ?? 0))
  const nonTermMoves = new Set<string>(), termMoves = new Set<string>()
  for (const [rootId, rsels] of orderedRoots) {
    rsels.sort((a, b) => a.seq - b.seq)
    const grade = rootGrades.get(rootId)
    const epInit = new Map<string, string>(), epCur = new Map<string, string>(), ranMvs = new Set<string>()
    const rootRow = byId.get(rootId)
    if (rootRow) {
      for (const [p, v] of scalarLeavesFold(rootRow)) {
        const sp = `${rootRow.shape}.${p}`; epInit.set(sp, v); epCur.set(sp, v)
        let sv = seenVals.get(sp); if (!sv) { sv = new Set(); seenVals.set(sp, sv) }; sv.add(v)
      }
    }
    for (const s of rsels) {
      const mv = baseMove(move(String(s.cell ?? s.a ?? "")))
      if (!mv) continue
      const isEff = grade !== undefined && grade.effMv === mv && s.seq === grade.seq
      if (isEff) {
        termMoves.add(mv)
        const y = grade!.r, mw = effMargWl.get(mv) ?? [0, 0], p0 = (mw[0] + 1) / (mw[0] + mw[1] + 2)
        for (const [sp, val] of epCur) {
          if (!recurrentKeys.has(sp) || epInit.get(sp) === val) continue
          const ekKey = `${mv}\0${sp}`, ekvKey = `${mv}\0${sp}\0${val}`
          const vwl = bfEkvWl.get(ekvKey) ?? [0, 0], p1 = (vwl[0] + 1) / (vwl[0] + vwl[1] + 2)
          bfEk.set(ekKey, (bfEk.get(ekKey) ?? 0) + (y ? Math.log(p1 / p0) : Math.log((1 - p1) / (1 - p0))))
          bfEkvWl.set(ekvKey, [vwl[0] + y, vwl[1] + (1 - y)])
        }
        effMargWl.set(mv, [mw[0] + y, mw[1] + (1 - y)])
        ranMvs.add(mv)
        continue
      }
      nonTermMoves.add(mv)
      const prevs: Array<string | null> = ranMvs.size > 0 ? [...ranMvs] : [null]
      const changed: Array<[string, string]> = []
      const outs: Array<{ shape: string; obj: unknown }> = []
      for (const wo of lv.walkOutputs.get(s.id) ?? []) if (wo.seq <= lim && !BOOKKEEPING.has(wo.shape)) outs.push({ shape: wo.shape, obj: wo })
      if (outs.length === 0) {
        for (const h of lv.hopsBySel.get(s.id) ?? []) {
          if (h.seq <= lim && h.phase === "ended" && typeof h.output === "object" && h.output !== null && !Array.isArray(h.output)) {
            const o = h.output as Record<string, unknown>, sh = typeof o.shape === "string" ? o.shape : String(h.pointer_type ?? "")
            if (sh && !BOOKKEEPING.has(sh)) outs.push({ shape: sh, obj: o })
          }
        }
      }
      for (const { shape, obj } of outs) {
        for (const [p, v] of scalarLeavesFold(obj)) {
          const sp = `${shape}.${p}`, prevV = epCur.get(sp)
          if (prevV !== v) {
            let sv = seenVals.get(sp); if (!sv) { sv = new Set(); seenVals.set(sp, sv) }
            if (sv.has(v)) { recurrentKeys.add(sp); changed.push([sp, v]) }
            sv.add(v); epCur.set(sp, v)
          }
        }
      }
      for (const b of prevs) {
        if (b === mv) continue
        const pk = bumpPair(b, mv)
        for (const [sp, v] of changed) bumpUnlock(pk, sp, v)
      }
      ranMvs.add(mv)
    }
  }
  if (termMoves.size === 0 || nonTermMoves.size === 0) return () => undefined
  const termList = [...termMoves], nonTermList = [...nonTermMoves]
  const obsCellIg = (eff: string, sp: string, val: string): number => {
    const L = Math.max(-40, Math.min(40, bfEk.get(`${eff}\0${sp}`) ?? 0))
    const vwl = bfEkvWl.get(`${eff}\0${sp}\0${val}`) ?? [0, 0]
    if (vwl[0] <= 0 || L <= 0) return 0
    const w1 = 1 / (1 + Math.exp(-L))
    let ig = w1 * betaIgFold(vwl[0] + 1, vwl[1] + 1)
    if (!guardedPaths.has(sp) && (vwl[0] + vwl[1]) > 0) {
      const mw = effMargWl.get(eff) ?? [0, 0], p0 = Math.min(1 - 1e-9, Math.max(1e-9, (mw[0] + 1) / (mw[0] + mw[1] + 2)))
      const ps = Math.min(1 - 1e-9, Math.max(1e-9, (vwl[0] + 2 * p0) / (vwl[0] + vwl[1] + 2)))
      ig += w1 * (ps * Math.log(ps / p0) + (1 - ps) * Math.log((1 - ps) / (1 - p0)))
    }
    return ig
  }
  const pairCache = new Map<string, number>(), meanECache = new Map<string, number>()
  const meanEOf = (sp: string, vu: string): number => {
    const mk = `${sp}\0${vu}`, hit = meanECache.get(mk)
    if (hit !== undefined) return hit
    let sumE = 0; for (const e of termList) sumE += obsCellIg(e, sp, vu)
    const v = sumE / termList.length; meanECache.set(mk, v); return v
  }
  for (const [pk, km] of pairUnlocks) {
    const sep = pk.indexOf("\0"); if (sep < 0) continue
    const rawB = pk.slice(0, sep), b = rawB === "__NONE__" ? null : rawB, a = pk.slice(sep + 1)
    if (b === a || !nonTermMoves.has(a) || (b !== null && !nonTermMoves.has(b))) continue
    const np = pairPulls.get(pk) ?? 0
    if (np <= 0) continue
    const pk0 = `__NONE__\0${a}`, np0 = pairPulls.get(pk0) ?? 0, km0 = pairUnlocks.get(pk0)
    let best = 0
    for (const [sp, vcounts] of km) {
      let totBa = 0; for (const c of vcounts.values()) totBa += c
      if (totBa === 0) continue
      let pK = totBa / (np + 1)
      if (b !== null && np0 > 0) {
        let tot0a = 0; const vc0 = km0?.get(sp); if (vc0) for (const c of vc0.values()) tot0a += c
        pK = Math.max(0, pK - tot0a / (np0 + 1))
      }
      if (pK <= 0) continue
      let expK = 0
      for (const [vu, cnt] of vcounts) expK += (cnt / totBa) * meanEOf(sp, vu)
      const val = pK * expK
      if (val > best) best = val
    }
    if (best > 0) pairCache.set(pk, best)
  }
  const moveIg = new Map<string, number>()
  const bumpIg = (m: string, v: number) => { if (v > (moveIg.get(m) ?? 0)) moveIg.set(m, v) }
  for (const [pk, v] of pairCache) {
    const sep = pk.indexOf("\0"); if (sep < 0) continue
    const rawB = pk.slice(0, sep), a = pk.slice(sep + 1)
    bumpIg(a, v)
    if (rawB !== "__NONE__") bumpIg(rawB, v)
  }
  return (cell: string): number | undefined => moveIg.get(baseMove(move(cell)))
}, (r) => isCfg(r) || r.shape === OUTCOME || r.role === PERSON || r.shape === GAP_OBSERVATION || r.shape === ACTIVITY_TEMPLATE || (r.shape === HOP && r.phase === "ended") || (r.shape === FAILURE && r.role === WALK))
export const foldFrom = (all: Row[], cells: string[], asOf: number, atSeq: number, opts?: { psi?: boolean }): Array<Post & { from: Level; psi?: PsiMap; ms?: number; usd?: number; ig?: number }> => {
  const lv = liveOf(all), idx = indexAt(all, atSeq), byIdR = idx.byId, priors = upTo(lv.byShape.get(PRIOR), atSeq, lv.maxSeq).filter((r) => r.role === OWNER), t = travelAt(all, atSeq), ci = cellIdxOf(all, asOf, atSeq, t), { latest, parts, byCell, byVessel, byMove, byKind, byAsker, anyCell } = ci, psiLookup = opts?.psi === true ? computePsiIndex(all, asOf, atSeq) : undefined, msLookup = opts?.psi === true ? computeMsIndex(all, asOf, atSeq) : undefined, usdLookup = opts?.psi === true ? computeUsdIndex(all, asOf, atSeq) : undefined, igLookup = opts?.psi === true ? computeUnlockIgIndex(all, asOf, atSeq) : undefined, part = partOf
  const postKey = `${priors.map((r) => r.id).join(",")}|${t?.prior_count}|${t?.surprise_threshold}|${t?.surprise_decay}`; if (ci.postKey !== postKey) { ci.postKey = postKey; ci.postMemo.clear() }
  const isCtx = (c: unknown): c is `context|${string}` => typeof c === "string" && c.startsWith("context|"), isConcept = (c: unknown): c is `concept|${string}` => typeof c === "string" && c.startsWith("concept|"), isRoot = (c: unknown): c is `root:${string}` => typeof c === "string" && c.startsWith("root:"), isObs = (c: unknown): c is `observer:${string}` => typeof c === "string" && c.startsWith("observer:"), obsCal = cells.some(isObs) ? observerStats(all, asOf, atSeq) : undefined
  const conceptStats = new Map<string, StatSum>()
  if (cells.some(isConcept)) {
    const rootR = new Map<string, number>()
    for (const k of standing(all, asOf, atSeq)) if (k.ok && (k.by === PERSON || k.by === DETECTOR)) for (const id of rootsOfStandingJudged(byIdR.get(k.judged), idx.sels)) rootR.set(id, k.r)
    for (const k of gapObservations(all, asOf, atSeq)) if (k.ok && k.by === DETECTOR) { rootR.set(k.id, k.r); const r = idx.sels.get(k.judged)?.root; if (typeof r === "string") rootR.set(r, k.r) }
    for (const k of landGrades(all, asOf, atSeq)) if (k.ok && (k.by === PERSON || k.by === DETECTOR)) { const r = idx.sels.get(k.judged)?.root; if (typeof r === "string" && !rootR.has(r)) rootR.set(r, k.r) }
    const seenEpConcept = new Set<string>()
    for (const d of upTo(lv.byRole.get(DESCRIBED), Math.min(asOf, atSeq), lv.maxSeq)) {
      const s = idx.sels.get(String(d.selection_ref ?? ""))
      if (s === undefined || String(s.arm) !== TREATED || idx.failed.has(s.id) || typeof s.root !== "string") continue
      const rVal = rootR.get(s.root); if (rVal === undefined) continue
      for (const u of [d.uses ?? []].flat().map(String)) {
        const row = byIdR.get(u)
        const cid = row !== undefined ? (row.shape === "conceptStored" && typeof row.concept_id === "string" ? row.concept_id : undefined) : (u.startsWith("concept_") || lv.byConceptId.has(u) ? u : undefined)
        if (!cid) continue
        const epKey = `${s.root}\0${cid}`; if (seenEpConcept.has(epKey)) continue; seenEpConcept.add(epKey)
        const st = conceptStats.get(cid) ?? { wins: 0, losses: 0 }; st.wins += rVal; st.losses += (1 - rVal); conceptStats.set(cid, st)
      }
    }
  }
  let rootByEp = new Map<string, StatSum>(), rootByAsker = new Map<string, StatSum>(), rootByKind = new Map<string, StatSum>(), rootScale = 1
  const rootGapEpKey = atSeq >= lv.maxSeq ? lv.rootGapEpKey : new Map<string, string>(), decayedRoots = new Set<string>(), unreachedLoss = new Map<string, number>()
  if (cells.some(isRoot)) {
    const selsR = idx.sels, rc = upTo(lv.byShape.get(CREDITS), atSeq, lv.maxSeq).filter((r) => r.role === OWNER && String(r.target) === "root").sort((a, b) => a.seq - b.seq).at(-1)
    const halfLifeMs = typeof rc?.half_life_s === "number" && rc.half_life_s > 0 ? rc.half_life_s * 1000 : undefined, unreachedMs = typeof rc?.unreached_after_s === "number" && rc.unreached_after_s > 0 ? rc.unreached_after_s * 1000 : undefined
    let refMs = NaN; for (let i = all.length - 1; i >= 0; i--) { const r = all[i]!; if (r.seq > atSeq) continue; const ms = lv.rowMs[i]!; if (Number.isFinite(ms)) { refMs = ms; break } }
    if (atSeq < lv.maxSeq) for (const r of upTo(lv.byShape.get(GAP), atSeq, lv.maxSeq)) if (r.role === DETECTOR && r.gap_id !== undefined) rootGapEpKey.set(r.id, `gap:${String(r.role)}:${String(r.gap_id)}`)
    const isHead = asOf >= lv.maxSeq && atSeq >= lv.maxSeq, rb = isHead ? ci.rootBase : undefined
    if (rb !== undefined && rb.halfLifeMs === halfLifeMs && (halfLifeMs === undefined || (Number.isFinite(refMs) && refMs >= rb.maxMs))) {
      rootByEp = rb.byEp; rootByAsker = rb.byAsker; rootByKind = rb.byKind; rootScale = halfLifeMs !== undefined && Number.isFinite(refMs) ? Math.pow(2, -(refMs - rb.refMs) / halfLifeMs) : 1
    } else {
      const addStat = (m: Map<string, StatSum>, k: string, win: number, loss: number) => { const s = m.get(k) ?? { wins: 0, losses: 0 }; s.wins += win; s.losses += loss; m.set(k, s) }; let maxMs = -Infinity
      for (const k of latest) {
        if (k.by === "hop" || k.by === "schema" || k.by === "viability") continue; const kRow = byIdR.get(k.id), jRow = byIdR.get(k.judged)
        const rr = (kRow?.shape === GAP && kRow.role === DETECTOR && kRow.gap_id !== undefined) ? kRow : (() => { const jSel = jRow && typeof jRow.selection_ref === "string" ? selsR.get(jRow.selection_ref) : undefined, rid = selsR.get(k.judged)?.root ?? kRow?.root ?? jRow?.root ?? jSel?.root ?? (jRow ? [jRow.input_refs].flat().find((x) => x !== undefined) : undefined); return typeof rid === "string" ? byIdR.get(rid) : undefined })()
        if (rr === undefined) continue; let wt = k.weights.size > 0 ? Math.max(0, ...k.weights.values()) : 1; if (wt <= 0) continue
        if (halfLifeMs !== undefined && Number.isFinite(refMs)) { const mt = gradeMeta.get(k)?.t, kMs = mt !== undefined ? Date.parse(mt) : (lv.msById.get((byIdR.get(k.originId ?? k.id) ?? kRow ?? jRow)?.id ?? "") ?? NaN); if (Number.isFinite(kMs)) { if (kMs > maxMs) maxMs = kMs; wt *= Math.pow(2, -Math.max(0, refMs - kMs) / halfLifeMs) } }
        const epKey = rootGapEpKey.get(rr.id) ?? `id:${rr.id}`; addStat(rootByEp, epKey, k.r * wt, (1 - k.r) * wt); addStat(rootByAsker, `${String(rr.shape)}|asker:${String(rr.role)}`, k.r * wt, (1 - k.r) * wt); addStat(rootByKind, String(rr.shape), k.r * wt, (1 - k.r) * wt)
      }
      if (isHead && (halfLifeMs === undefined || Number.isFinite(refMs))) ci.rootBase = { halfLifeMs, refMs, maxMs, byEp: rootByEp, byAsker: rootByAsker, byKind: rootByKind }
    }
    if (unreachedMs !== undefined && Number.isFinite(refMs)) {
      if (isHead && lv.inSeqOrder) { for (const rawId of new Set(cells.filter(isRoot).map((c) => c.slice(5).split("|").slice(1).join("|").split(",").find((x) => x.startsWith("id:"))?.slice(3)).filter((x): x is string => x !== undefined))) { const epKey = rootGapEpKey.get(rawId) ?? `id:${rawId}`, ms = epKey.startsWith("gap:") ? lv.firstSelMsByGapEp.get(epKey) : lv.firstSelMsByRoot.get(rawId); if (ms !== undefined && ((rootByEp.get(epKey)?.wins ?? 0) * rootScale) === 0 && refMs - ms >= unreachedMs) { unreachedLoss.set(epKey, (unreachedLoss.get(epKey) ?? 0) + 1); decayedRoots.add(epKey) } } }
      else { const firstSel = new Map<string, number>(); for (const s of selsR.values()) { if (s.seq > asOf || typeof s.root !== "string") continue; const epKey = rootGapEpKey.get(s.root) ?? `id:${s.root}`, ms = Date.parse(String(s.t ?? "")); if (Number.isFinite(ms) && !(ms >= (firstSel.get(epKey) ?? Infinity))) firstSel.set(epKey, ms) }; for (const [epKey, ms] of firstSel) if (((rootByEp.get(epKey)?.wins ?? 0) * rootScale) === 0 && refMs - ms >= unreachedMs) { unreachedLoss.set(epKey, (unreachedLoss.get(epKey) ?? 0) + 1); decayedRoots.add(epKey) } }
    }
  }
  const ctxByCell = new Map<string, Grade[]>(); if (cells.some(isCtx)) for (const k of contextUseGrades(all, asOf, atSeq)) for (const x of k.cells) { const l = ctxByCell.get(x) ?? []; if (l[l.length - 1] !== k) l.push(k); ctxByCell.set(x, l) }
  const defaultPrior = priors.filter((r) => r.default === true && r.cell == null).at(-1); if (anyCell) for (const c of cells) if (!isCtx(c) && !isConcept(c) && !isRoot(c) && !isObs(c)) part(c)
  return cells.map((c) => {
    const own = priors.filter((r) => String(r.cell) === c), p0 = own.reduce((_, r) => ({ alpha: Number(r.alpha0), beta: Number(r.beta0) }), { alpha: 1, beta: 1 }), start = () => defaultPrior === undefined ? p0 : { alpha: Number(defaultPrior.alpha0), beta: Number(defaultPrior.beta0) }
    if (isObs(c)) { const s = obsCal?.get(c), w = s?.wins ?? 0, l = s?.losses ?? 0; return { cell: c, alpha: p0.alpha + w, beta: p0.beta + l, from: w + l > 0 ? "cell" : "none" } }
    if (isConcept(c)) { const s = conceptStats.get(c.slice(8)), w = s?.wins ?? 0, l = s?.losses ?? 0; return { cell: c, alpha: p0.alpha + w, beta: p0.beta + l, from: w + l > 0 ? "cell" : "none" } }
    if (isCtx(c)) {
      const mine = ctxByCell.get(c) ?? [], wins = mine.reduce((s, k) => s + k.r * (k.weights.get(c) ?? 0), 0), losses = mine.reduce((s, k) => s + (1 - k.r) * (k.weights.get(c) ?? 0), 0)
      if (own.length > 0) return { cell: c, alpha: p0.alpha + wins, beta: p0.beta + losses, from: mine.length > 0 ? "cell" : "none" }
      const nS = wins + losses; if (nS <= 0) return { cell: c, ...start(), from: "none" }
      const allKey = `context|${c.split("|")[1] ?? ""}|*`; let wAll = 0, lAll = 0; for (const k of ctxByCell.get(allKey) ?? []) { const wt = k.weights.get(allKey) ?? 0; wAll += k.r * wt; lAll += (1 - k.r) * wt }
      const m = 2, pBase = (wAll + 1) / (wAll + lAll + 2), pCf = (Math.max(0, wAll - wins) + m * pBase) / (Math.max(0, wAll + lAll - nS) + m), pUse = (wins + m * pCf) / (nS + m), score = 0.5 + 0.5 * (pUse - pCf), eff = nS + m; return { cell: c, alpha: eff * score, beta: eff * (1 - score), from: "cell" }
    }
    if (isRoot(c)) {
      const rest = c.slice(5), bar = rest.indexOf("|"), rKind = bar < 0 ? rest : rest.slice(0, bar), tokens = (bar < 0 ? "" : rest.slice(bar + 1)).split(",").filter(Boolean), rAsker = tokens.find((x) => x.startsWith("asker:")), rawId = tokens.find((x) => x.startsWith("id:"))?.slice(3), epKey = rawId !== undefined ? (rootGapEpKey.get(rawId) ?? `id:${rawId}`) : undefined
      const ownS = epKey !== undefined ? rootByEp.get(epKey) : undefined, uLoss = epKey !== undefined ? (unreachedLoss.get(epKey) ?? 0) : 0, wOwn = (ownS?.wins ?? 0) * rootScale, lOwn = (ownS?.losses ?? 0) * rootScale + uLoss, nOwn = wOwn + lOwn; if (own.length > 0) return { cell: c, alpha: p0.alpha + wOwn, beta: p0.beta + lOwn, from: nOwn > 0 ? "cell" : "none" }
      const askerS = rAsker !== undefined ? rootByAsker.get(`${rKind}|${rAsker}`) : undefined, kindS = rootByKind.get(rKind), wKindEx = Math.max(0, (kindS?.wins ?? 0) * rootScale - wOwn), nKindEx = wKindEx + Math.max(0, (kindS?.losses ?? 0) * rootScale - (ownS?.losses ?? 0) * rootScale), wAskerEx = Math.max(0, (askerS?.wins ?? 0) * rootScale - wOwn), nAskerEx = wAskerEx + Math.max(0, (askerS?.losses ?? 0) * rootScale - (ownS?.losses ?? 0) * rootScale), b = start()
      if (nKindEx <= 0 && nAskerEx <= 0 && nOwn <= 0) return { cell: c, ...b, from: "none" }
      const m = 2, pKind = nKindEx > 0 ? (wKindEx + m * (b.alpha / (b.alpha + b.beta))) / (nKindEx + m) : (b.alpha / (b.alpha + b.beta)), pAsker = nAskerEx > 0 ? (wAskerEx + m * pKind) / (nAskerEx + m) : pKind, hasCoarse = nAskerEx > 0 || nKindEx > 0
      const from: Level = (nOwn > 0 && !(epKey !== undefined && decayedRoots.has(epKey) && nOwn === 1 && wOwn === 0 && lOwn === 1)) ? "cell" : nAskerEx > 0 ? "asker" : nKindEx > 0 ? "kind" : nOwn > 0 ? "cell" : "none"
      return { cell: c, alpha: (hasCoarse ? m * pAsker : b.alpha) + wOwn, beta: (hasCoarse ? m * (1 - pAsker) : b.beta) + lOwn, from }
    }
    let cached = ci.postMemo.get(c)
    if (cached === undefined) {
      const pc = anyCell ? parts.get(c) : undefined, mine = byCell.get(c) ?? [], ownSet = new Set(mine), others = (ks: Grade[] | undefined) => (ks ?? []).filter((k) => !ownSet.has(k))
      const tplRow = pc?.kind === "run" && pc.move !== "run/ephemeral" ? byIdR.get(pc.base.slice(4)) : undefined
      const tplStepMoves = tplRow?.shape === ACTIVITY_TEMPLATE && Array.isArray(tplRow.calls)
        ? new Set((tplRow.calls as Array<{ shape?: unknown; pointer?: { template_ref?: unknown } }>).map((st) => st?.shape === ACTIVITY_TEMPLATE && typeof st.pointer?.template_ref === "string" && st.pointer.template_ref !== "" ? `run/${st.pointer.template_ref}` : typeof st?.shape === "string" && st.shape !== "" ? `call/${st.shape}` : "").filter(Boolean))
        : undefined
      const useStepMoves = tplStepMoves !== undefined && tplStepMoves.size > 0 && [...tplStepMoves].some((sm) => (byMove.get(sm)?.length ?? 0) > 0)
      const effKind = pc?.base.startsWith("produce/interpolate/") ? undefined : pc?.kind === "run" && pc.move !== "run/ephemeral" && (byKind.get("run")?.length ?? 0) === 0 ? "call" : pc?.kind
      const matchLevel = (l: Level, x: string) => l === "cell" ? x === c : l === "vessel" ? parts.get(x)!.move === pc!.move : l === "asker" ? parts.get(x)!.base === pc!.base && pc!.asker !== undefined && parts.get(x)!.asker === pc!.asker : l === "move" ? parts.get(x)!.base === pc!.base : useStepMoves ? tplStepMoves!.has(parts.get(x)!.base) : parts.get(x)!.kind === effKind
      const weightOf = (k: Grade, l: Level) => { let best = 0; for (const [x, g] of k.weights) if (matchLevel(l, x) && g > best) best = g; return best }, sum = (ks: Grade[], l: Level) => { let wins = 0, losses = 0; for (const k of ks) { const w = weightOf(k, l); wins += k.r * w; losses += (1 - k.r) * w }; return { wins, losses } }
      const levels: Array<[Level, () => Grade[]]> = [["vessel", () => pc?.vessel === undefined ? [] : others(byVessel.get(pc.move))], ["asker", () => pc?.asker === undefined ? [] : others(byAsker.get(pc.base)?.get(pc.asker))], ["move", () => pc === undefined ? [] : others(byMove.get(pc.base))], ["kind", () => { if (pc === undefined || (mine.length > 0 && !useStepMoves)) return []; if (useStepMoves) { const seenG = new Set<Grade>(), acc: Grade[] = []; for (const sm of tplStepMoves!) for (const k of others(byMove.get(sm))) if (!seenG.has(k)) { seenG.add(k); acc.push(k) }; return acc }; return effKind === undefined ? [] : others(byKind.get(effKind)) }]]
      let coarse: Level = "none", inherited: Grade[] = []; for (const [l, f] of levels) { const ks = f(); if (ks.length > 0 && !isSpreadContaminated(ks, (x) => matchLevel(l, x))) { coarse = l; inherited = ks; break } }
      const got = sum(inherited, coarse), cap = t?.prior_count ?? (mine.length > 0 && coarse === "kind" ? 4 : undefined), scale = cap === undefined ? 1 : Math.min(1, cap / Math.max(got.wins + got.losses, 1e-9)), base = own.length > 0 ? p0 : coarse === "none" && mine.length === 0 ? start() : { alpha: p0.alpha + got.wins * scale, beta: p0.beta + got.losses * scale }
      let alpha = base.alpha, beta = base.beta
      if (t?.surprise_threshold !== undefined) {
        const s0 = t.surprise_threshold, eta = t.surprise_decay ?? 0.5
        for (const k of mine) { const wk = weightOf(k, "cell"); if (wk <= 0) continue; const pHat = alpha / (alpha + beta), s = -(k.r * Math.log(Math.max(pHat, 1e-9)) + (1 - k.r) * Math.log(Math.max(1 - pHat, 1e-9))); if (!k.interrupted && s > s0) { const rho = Math.exp(-eta * Math.min(1, wk) * (s - s0)); alpha = 1 + rho * Math.max(0, alpha - 1); beta = 1 + rho * Math.max(0, beta - 1) }; alpha += k.r * wk; beta += (1 - k.r) * wk }
      } else { const self = sum(mine, "cell"); alpha += self.wins; beta += self.losses }
      cached = { alpha, beta, from: mine.length > 0 ? "cell" : coarse }; ci.postMemo.set(c, cached)
    }
    const psi = psiLookup !== undefined ? psiLookup(c) : undefined, ms = msLookup !== undefined ? msLookup(c) : undefined, usd = usdLookup !== undefined ? usdLookup(c) : undefined, ig = igLookup !== undefined ? igLookup(c) : undefined
    return { cell: c, alpha: cached.alpha, beta: cached.beta, from: cached.from, ...(psi !== undefined ? { psi } : {}), ...(ms !== undefined ? { ms } : {}), ...(usd !== undefined ? { usd } : {}), ...(ig !== undefined && ig > 0 ? { ig } : {}) }
  })
}
export const psiFrom = (all: Row[], cells: string[], asOf: number, atSeq: number): PsiMap[] => { const lookup = computePsiIndex(all, asOf, atSeq); return cells.map((c) => lookup(c)) }
export const fold = (all: Row[], cells: string[], asOf: number, atSeq: number): Post[] => foldFrom(all, cells, asOf, atSeq).map(({ cell, alpha, beta }) => ({ cell, alpha, beta }))
export type V1 = { checked: number; skipped: number; mismatches: Array<{ selection: string; cell: string; recorded: Post; refolded: Post }> }
export const verifySelections = (all: Row[], sample: Row[]): V1 => {
  const out: V1 = { checked: 0, skipped: 0, mismatches: [] }, arms = liveOf(all).byShape.get(ARM) ?? []
  for (const s of sample) {
    const cands = Array.isArray(s.cands) ? (s.cands as Array<{ id?: unknown; root?: unknown }>) : [], posts = Array.isArray(s.posts) ? (s.posts as Array<{ alpha?: unknown; beta?: unknown }>) : []
    const j = cands.findIndex((c) => c.id === s.a && (s.root === undefined || c.root === s.root)), arm = arms.filter((r) => r.seq < s.seq && r.vessel_id === s.writer).at(-1), at = Number(s.posts_seq)
    if (s.shape !== SELECTION || typeof s.cell !== "string" || j < 0 || posts[j] === undefined || arm === undefined || !Number.isFinite(at)) { out.skipped++; continue }
    const recorded = { cell: s.cell, alpha: Number(posts[j].alpha), beta: Number(posts[j].beta) }, [p] = foldFrom(all, [s.cell], Number(arm.as_of_seq), at), refolded = { cell: s.cell, alpha: p.alpha, beta: p.beta }
    out.checked++; if (Math.abs(refolded.alpha - recorded.alpha) > 1e-9 || Math.abs(refolded.beta - recorded.beta) > 1e-9) out.mismatches.push({ selection: s.id, cell: s.cell, recorded, refolded })
  }
  return out
}
