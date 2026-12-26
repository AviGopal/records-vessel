// SPDX-License-Identifier: MIT
import { appendFileSync, existsSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { DATA_DIR } from "./config"
import { rowsIn } from "./rows-file"
import { deadlineAsks, declaredAsks, exogenous, isAsk, isDeadline, isValidOpenSchema, OWNER_SHAPES, RESERVED_OPEN_TARGETS } from "./asks"
import { LAPSE, type MineWriter, allSchemaOwnStats, allTemplateOwnStats, blames, computeStability, consumptionInfoAt, gapObservations, grades, indexOf, liveOf, noteRefold, openPersonWaits, outcomeSchemaOf, personWait, promises, standing } from "./fold"
import { ACTIVITY_TEMPLATE, ARM, ASK_STATE, CHANNEL, CREDITS, DESCRIBED, DETECTOR, FAILURE, GAP, GAP_OBSERVATION, HOLD_FACT, HOP, INFRA_WINDOW, OUTCOME, OWNER, PERSON, PERSON_WAIT, REPOSITORY, REQUIRES, RHYTHM, SELECTION, SHAPE_DESCRIPTION, SHAPE_SCHEMA, STABILITY, TREATED, WAIT_BOUND, WALK } from "./shapes"

export type Row = { shape: string; id: string; seq: number; t: string; writer: string; role: string; input_refs: string[]; [k: string]: unknown }
export type Query = { shape?: string; ids?: string[]; call_ids?: string[]; after_seq?: number; refs_to?: string; where?: Record<string, unknown>; episode?: string; roots?: string; calls?: string[] | "all"; latest_by?: string; root?: string; call_id?: string; output?: boolean; head?: boolean; has?: string; stored?: boolean; limit?: number; omit?: Record<string, string[]>; arm?: string }
export type Call = { call_id: string; type: string; selection_ref: string; root: string; open: boolean; state: "started" | "ended" | "failed" | "abandoned"; seq: number; t: string; output?: unknown }
const MINE = new Set([SELECTION, HOP, FAILURE]), DIR = process.env.RECORDS_DATA_DIR || DATA_DIR, FILE = join(DIR, "rows")
if (!existsSync(dirname(DIR))) { console.error(`[records] the data directory's parent ${dirname(DIR)} does not exist: not making a store outside the fleet's volume`); process.exit(1) }
if (!existsSync(DIR)) mkdirSync(DIR, { mode: 0o700 })
appendFileSync(FILE, "")
export const rows: Row[] = await rowsIn<Row>(Bun.file(FILE).stream())
let seq = rows.length, wakers: Array<() => void> = [], saidUnbounded = false
export const READ_AS_FACT = "read_as_fact", FIELDS_OMITTED = "fields_omitted", USER_ID = "user_id", MAX_FRESH_TEMPLATES = 8
const into = <K, V>(m: Map<K, V[]>, k: K, v: V): void => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]) }
const bad = (status: number, body: string) => ({ status, body: { failure: { status, body } } })
const metaOf = (b: Record<string, unknown>): Record<string, unknown> => typeof b.meta === "object" && b.meta !== null ? b.meta as Record<string, unknown> : {}
const detectorGapsById = (from: Row[]): Map<string, Row[]> => { const m = new Map<string, Row[]>(); for (const r of liveOf(from).byShape.get(GAP) ?? []) if (r.role === DETECTOR && r.gap_id !== undefined) into(m, String(r.gap_id), r); return m }
const forEachGapEpisode = (from: Row[], fn: (gapId: string, open: string[], row: Row, closed: boolean) => void): void => {
  for (const [gapId, gs] of detectorGapsById(from)) {
    let open: string[] = []
    for (const c of [...gs].sort((a, b) => a.seq - b.seq)) { if (c.status === "open") { open.push(c.id); fn(gapId, open, c, false) } else { if (open.length > 0) fn(gapId, open, c, true); open = [] } }
  }
}
export const isViewWriteBack = (body: Record<string, unknown>): boolean => { const m = metaOf(body); return READ_AS_FACT in body || READ_AS_FACT in m || FIELDS_OMITTED in body || FIELDS_OMITTED in m }
export const write = (body: Record<string, unknown>, writer: string, role: string, user?: string): { status: number; body: unknown } => {
  const m = metaOf(body), shape = String(body.shape)
  if (READ_AS_FACT in body || READ_AS_FACT in m) return bad(400, `${READ_AS_FACT}: a row records showed as read (a hold shown as its fact) is not written back; read with stored: true`)
  if (FIELDS_OMITTED in body || FIELDS_OMITTED in m) return bad(400, `${FIELDS_OMITTED}: a row records showed without some of its fields is not written back; read it by id for the whole row`)
  if (shape === PERSON_WAIT) return bad(400, `${PERSON_WAIT}: derived on read from the walk's failures, never written`)
  if (shape === ASK_STATE) return bad(400, `${ASK_STATE}: derived on read from the rows on each open ask, never written`)
  if (shape === STABILITY) return bad(400, `${STABILITY}: derived by records, never written`)
  if (shape === GAP_OBSERVATION && role !== WALK && !(role === DETECTOR && typeof body.verified_selection_ref === "string" && body.verified_selection_ref !== "")) return bad(403, `${GAP_OBSERVATION}: recorded only by the walk or verified detector`)
  if (OWNER_SHAPES.has(shape)) {
    const openTopology = role === DESCRIBED && ((body.shape === SHAPE_SCHEMA && isValidOpenSchema(body)) || (body.shape === SHAPE_DESCRIPTION && typeof body.of === "string" && body.of.trim() !== "" && !RESERVED_OPEN_TARGETS.has(body.of.trim())))
    if (role !== OWNER && !openTopology) return bad(403, role)
  }
  if (role === DESCRIBED && !liveOf(rows).sels.has(String(body.selection_ref))) return bad(403, role)
  seq = seq + 1
  const t = new Date().toISOString(), within = Number(body.within_ms)
  const deadline = typeof body.within_ms === "number" && Number.isFinite(within) && within >= 0 ? { at: Date.parse(t) + within } : {}
  const blame = shape === FAILURE && role === WALK ? { blames: blames(body) } : {}, { [USER_ID]: _given, ...sent } = body
  const unsigned = { input_refs: [], ...sent, ...deadline, ...blame, seq, t, writer, role, ...(role === PERSON && user !== undefined ? { [USER_ID]: user } : {}) }
  const row: Row = { ...unsigned, shape, id: new Bun.CryptoHasher("sha256").update(JSON.stringify(unsigned)).digest("hex") }
  appendFileSync(FILE, `${JSON.stringify(row)}\n`); rows.push(row)
  const woken = wakers; wakers = []; for (const f of woken) f()
  return { status: 200, body: row }
}
export const read = (q: Query, prefilter?: (r: Row) => boolean, tailLimit?: number): Row[] => {
  const lv = liveOf(rows), afterN = q.after_seq !== undefined ? Number(q.after_seq) : undefined, shapeS = q.shape !== undefined ? String(q.shape) : undefined, refS = q.refs_to !== undefined ? String(q.refs_to) : undefined, hasF = q.has !== undefined ? String(q.has) : undefined, whereE = q.where !== undefined ? Object.entries(q.where).map(([k, v]): [string, string] => [k, String(v)]) : undefined, cids = Array.isArray(q.call_ids) ? [...new Set(q.call_ids.map(String))] : undefined
  let out: Row[] = q.ids !== undefined ? q.ids.map((id) => lv.byId.get(id)).filter((r): r is Row => r !== undefined) : cids !== undefined ? cids.flatMap((cid) => lv.hopsByCallId.get(cid) ?? []).sort((a, b) => a.seq - b.seq) : refS !== undefined ? (lv.byInputRef.get(refS) ?? []) : shapeS === SELECTION && typeof q.where?.root === "string" ? (lv.selsByRoot.get(String(q.where.root)) ?? []) : shapeS === HOP && typeof q.where?.call_id === "string" ? (lv.hopsByCallId.get(String(q.where.call_id)) ?? []) : shapeS === HOP && typeof q.where?.selection_ref === "string" ? (lv.hopsBySel.get(String(q.where.selection_ref)) ?? []) : shapeS === HOP && typeof q.where?.pointer_type === "string" ? (lv.hopsByType.get(String(q.where.pointer_type)) ?? []) : shapeS !== undefined ? (lv.byShape.get(shapeS) ?? []) : typeof q.where?.role === "string" ? (lv.byRole.get(String(q.where.role)) ?? []) : rows
  if (cids !== undefined && q.ids !== undefined) { const set = new Set(cids); out = out.filter((r) => set.has(String(r.call_id))) }
  const narrowed = q.ids !== undefined || cids !== undefined || refS !== undefined, chkRef = refS !== undefined && (q.ids !== undefined || cids !== undefined), ordered = lv.inSeqOrder && q.ids === undefined
  if (tailLimit !== undefined && q.latest_by === undefined) {
    const acc: Row[] = [], chkShape = shapeS !== undefined && narrowed
    for (let i = out.length - 1; i >= 0 && acc.length < tailLimit; i--) {
      const r = out[i]!; if (afterN !== undefined && r.seq <= afterN) { if (ordered) break; continue }
      if ((chkShape && r.shape !== shapeS) || (prefilter !== undefined && !prefilter(r)) || (hasF !== undefined && (r[hasF] === undefined || r[hasF] === null)) || (chkRef && ![r.input_refs].flat().includes(refS!)) || (whereE !== undefined && !whereE.every(([k, s]) => String(r[k]) === s))) continue
      acc.push(r)
    }
    return acc.reverse()
  }
  if (shapeS !== undefined && narrowed) out = out.filter((r) => r.shape === shapeS)
  if (afterN !== undefined) { if (ordered) { let lo = 0, hi = out.length; while (lo < hi) { const m = (lo + hi) >>> 1; if (out[m]!.seq > afterN) hi = m; else lo = m + 1 }; out = out.slice(lo) } else out = out.filter((r) => r.seq > afterN) }
  if (prefilter !== undefined) out = out.filter(prefilter)
  if (q.latest_by !== undefined) { const key = String(q.latest_by), latest = new Map<string, Row>(); for (const r of out) if (r[key] !== undefined) latest.set(String(r[key]), r); out = [...latest.values()].sort((a, b) => a.seq - b.seq) }
  if (hasF !== undefined) out = out.filter((r) => r[hasF] !== undefined && r[hasF] !== null)
  if (chkRef) out = out.filter((r) => [r.input_refs].flat().includes(refS!))
  if (whereE !== undefined) for (const [k, s] of whereE) out = out.filter((r) => String(r[k]) === s)
  return out
}
const rootsOfJudged = (j: Row | undefined, byId: Map<string, Row>, declared: Set<string> | undefined): string[] => {
  if (j === undefined) return []
  if (typeof j.root === "string" && j.root !== "") return [j.root]
  const refs = [j.input_refs].flat().filter((x) => x !== undefined).map(String)
  const roots = refs.filter((id) => { const r = byId.get(id); return r !== undefined && (isAsk(r, declared) || r.shape === GAP) })
  return roots.length > 0 ? roots : refs
}
type ClosedSlot = { stRef: unknown; detLen: number; schLen: number; outLen: number; val: Set<string> }
const closedMemo: { t?: ClosedSlot; f?: ClosedSlot } = {}
const closed = (byRule = true): Set<string> => {
  const lv = liveOf(rows), st = standing(rows, seq, seq), detLen = lv.detVerdicts.length, schLen = lv.byShape.get(SHAPE_SCHEMA)?.length ?? 0, outLen = lv.closeOutcomes.length, slot = byRule ? "t" : "f", hit = closedMemo[slot]
  if (hit !== undefined && hit.stRef === st && hit.detLen === detLen && hit.schLen === schLen && hit.outLen === outLen) return hit.val
  const byId = lv.byId, declared = askShapes(), out = new Set<string>()
  for (const g of st) {
    if (!byRule && g.by === LAPSE) continue
    const j = byId.get(g.judged), rids = rootsOfJudged(j, byId, declared)
    const oRow = j?.role === WALK ? byId.get(g.id) : undefined
    const oRefs = oRow ? new Set([oRow.root, ...(Array.isArray(oRow.input_refs) ? oRow.input_refs : [oRow.input_refs])].filter((x) => x !== undefined && x !== null && x !== "").map(String)) : undefined
    if ((g.r === 1 && (g.by === PERSON || g.by === DETECTOR) && !promises(rows, j)) || (g.r === 0 && g.deadline)) {
      for (const id of rids) if (oRefs === undefined || oRefs.has(id)) out.add(id)
    } else if (g.r === 0 && g.by === DETECTOR) {
      for (const id of rids) if (byId.get(id)?.role === DETECTOR && (oRefs === undefined || oRefs.has(id))) out.add(id)
    }
  }
  for (const o of lv.closeOutcomes) {
    const rVal = Number(o.r)
    if (rVal !== 0 && rVal !== 1) continue
    const cRefs = [o.root, ...(Array.isArray(o.input_refs) ? o.input_refs : [o.input_refs])].filter((x) => x !== undefined && x !== null && x !== "").map(String)
    if (o.role === PERSON && rVal === 0) {
      for (const id of cRefs) {
        const ref = byId.get(id)
        if (ref !== undefined && isAsk(ref, declared)) {
          out.add(id)
          for (const rid of rootsOfJudged(ref, byId, declared)) out.add(rid)
        }
      }
    } else if (o.role === DETECTOR) {
      for (const id of cRefs) {
        const ref = byId.get(id)
        if (ref !== undefined && ref.role === DETECTOR && isAsk(ref, declared)) out.add(id)
      }
    }
  }
  for (const r of lv.detVerdicts) for (const id of [r.input_refs].flat()) out.add(String(id))
  closedMemo[slot] = { stRef: st, detLen, schLen, outLen, val: out }; return out
}
const holdOf = (r: Row): { hold: boolean; reason: string } => { const m = metaOf(r); return { hold: r.operator_hold === true || m.operator_hold === true, reason: String(r.operator_hold_reason ?? m.operator_hold_reason ?? "") } }
type Fact = { id: string; prefix: string; fact: Record<string, unknown> }
const holdFacts = (): Fact[] => {
  const latest = new Map<string, Row>()
  for (const r of (liveOf(rows).byShape.get(HOLD_FACT) ?? []).filter((x) => x.role === OWNER).sort((a, b) => a.seq - b.seq)) if (typeof r.reason_prefix === "string" && r.reason_prefix !== "") latest.set(r.reason_prefix, r)
  return [...latest.values()].filter((r) => r.retired !== true && typeof r.fact === "object" && r.fact !== null && !Array.isArray(r.fact)).map((r) => ({ id: r.id, prefix: String(r.reason_prefix), fact: r.fact as Record<string, unknown> }))
}
const factRowOf = (r: Row, facts: Fact[]): Fact | undefined => { const h = holdOf(r); return h.hold ? facts.find((f) => h.reason.startsWith(f.prefix)) : undefined }
const verifiedClosureMemo = new WeakMap<ReturnType<typeof gapObservations>, { gl: number; val: { ids: Set<string>; closedAt: Map<string, number> } }>()
const verifiedClosureIds = (all: Row[], atSeq: number): { ids: Set<string>; closedAt: Map<string, number> } => {
  const obsAll = gapObservations(all, atSeq, atSeq), lv = liveOf(all), gl = lv.byShape.get(GAP)?.length ?? 0, hit = verifiedClosureMemo.get(obsAll); if (hit !== undefined && hit.gl === gl) return hit.val
  const obs = obsAll.filter((g) => g.by === DETECTOR), byId = lv.byId, failedEpKeys = new Set(obs.filter((g) => g.ok && g.r === 0).map((g) => g.episodeGapKey).filter((x): x is string => x !== undefined))
  const winObs = obs.filter((g) => g.ok && g.r === 1 && (g.episodeGapKey === undefined || !failedEpKeys.has(g.episodeGapKey))), winEpSeq = new Map<string, number>(), ids = new Set(winObs.map((g) => g.id)), closedAt = new Map<string, number>()
  for (const g of winObs) if (g.episodeGapKey !== undefined) { const s = byId.get(g.originId ?? g.id)?.seq ?? 0; winEpSeq.set(g.episodeGapKey, Math.max(winEpSeq.get(g.episodeGapKey) ?? 0, s)) }
  if (winEpSeq.size > 0) forEachGapEpisode(all, (gapId, open, c, isClosed) => { const obsSeq = winEpSeq.get(`${gapId}|${open[0]}`); if (obsSeq === undefined) return; if (isClosed) { for (const id of open) ids.add(id); ids.add(c.id); closedAt.set(c.id, obsSeq) } else if (c.seq <= obsSeq) { ids.add(c.id); closedAt.set(c.id, obsSeq) } })
  const val = { ids, closedAt }; verifiedClosureMemo.set(obsAll, { gl, val }); return val
}
let openGapsCache: { firstId: string; len: number; val: Row[] } | undefined
const openGaps = (from: Row[]): Row[] => {
  const lv = liveOf(from)
  if (from === rows && openGapsCache !== undefined && openGapsCache.firstId === lv.firstId && openGapsCache.len <= rows.length) {
    let dirty = false
    for (let i = openGapsCache.len; i < rows.length; i++) { const r = rows[i]!, fs = r.shape === FAILURE ? lv.sels.get(String(r.selection_ref)) : undefined; if (r.shape === GAP || r.shape === GAP_OBSERVATION || r.shape === ACTIVITY_TEMPLATE || (r.shape === FAILURE && (fs === undefined || [fs.root, fs.pool_refs, fs.input_refs].flat().some((id) => lv.byId.get(String(id))?.shape === GAP))) || (r.role === OWNER && (r.shape === HOLD_FACT || r.shape === REPOSITORY || r.shape === CREDITS || r.shape === INFRA_WINDOW)) || (r.shape === HOP && r.phase === "ended" && (r.output as { shape?: unknown } | undefined)?.shape === GAP_OBSERVATION) || (r.shape === SELECTION && [r.root, r.pool_refs, r.input_refs].flat().some((id) => lv.byId.get(String(id))?.shape === GAP))) { dirty = true; break } }
    if (!dirty) { openGapsCache.len = rows.length; return openGapsCache.val }
  }
  const latest = new Map<string, Row>(), facts = holdFacts(), latestRepos = new Map<string, Row>()
  for (const r of lv.byShape.get(GAP) ?? []) if (r.role === DETECTOR && r.gap_id !== undefined) latest.set(String(r.gap_id), r)
  for (const r of lv.byShape.get(REPOSITORY) ?? []) if (r.role === OWNER && typeof r.repo === "string") latestRepos.set(String(r.repo), r)
  const ownerRepos = new Set([...latestRepos.values()].filter((r) => r.retired !== true && typeof r.branch === "string" && r.branch !== "").map((r) => String(r.repo)))
  const eligible = [...latest.values()].filter((r) => !(holdOf(r).hold && factRowOf(r, facts) === undefined) && r.check_runnable !== false && metaOf(r).check_runnable !== false && r.walkable !== false && !(ownerRepos.size > 0 && typeof r.repo === "string" && r.repo !== "" && r.repo !== "super" && !ownerRepos.has(r.repo)))
  const { ids: okClosures, closedAt } = verifiedClosureIds(from, lv.maxSeq === -Infinity ? 0 : lv.maxSeq)
  const open = eligible.filter((r) => r.status === "open" && !okClosures.has(r.id)), creditedClosed = eligible.filter((r) => okClosures.has(r.id))
  const byGap = creditedClosed.length === 0 ? undefined : detectorGapsById(from), tpls = lv.byShape.get(ACTIVITY_TEMPLATE) ?? []
  const res = creditedClosed.length === 0 ? open : [...open, ...creditedClosed.filter((r) => {
    const sinceSeq = closedAt.get(r.id) ?? r.seq, same = (byGap!.get(String(r.gap_id)) ?? []).filter((x) => x.seq <= r.seq).sort((a, b) => a.seq - b.seq)
    const prev = same.filter((x) => x.status !== "open" && x.seq < r.seq).at(-1)?.seq ?? 0, epIds = new Set(same.filter((x) => x.seq > prev && x.seq <= r.seq).map((x) => x.id))
    for (const id of epIds) { for (const s of lv.selsByRoot.get(id) ?? []) if (s.seq > sinceSeq) return false; for (const s of lv.selsByPoolOrInput.get(id) ?? []) if (s.seq > sinceSeq) return false }
    return !tpls.some((t) => t.seq > sinceSeq && (lv.sels.get(String(t.selection_ref))?.seq ?? -1) > sinceSeq && [t.input_refs].flat().some((id) => epIds.has(String(id))))
  })]
  if (from === rows) openGapsCache = { firstId: lv.firstId, len: rows.length, val: res }; return res
}
const askShapes = (): Set<string> | undefined => declaredAsks(liveOf(rows).byShape.get(SHAPE_SCHEMA) ?? [])
const armOf = (w: string): Row[] => (liveOf(rows).byShape.get(ARM) ?? []).filter((r) => r.role === OWNER && String(r.vessel_id) === w).slice(-1)
let openAsksState: { firstId: string; len: number; dKey: string; done: Set<string>; map: Map<string, Row>; val: Row[] } | undefined
const openAsks = (): Row[] => {
  const lv = liveOf(rows), done = closed(), declared = askShapes(), dKey = declared === undefined ? "*" : [...declared].sort().join(",")
  if (openAsksState !== undefined && openAsksState.firstId === lv.firstId && openAsksState.len <= rows.length && openAsksState.dKey === dKey) {
    const grewOnly = openAsksState.done === done || (done.size >= openAsksState.done.size && [...openAsksState.done].every((id) => done.has(id)))
    if (grewOnly) {
      let changed = false
      if (openAsksState.done !== done) for (const id of [...openAsksState.map.keys()]) if (done.has(id)) { openAsksState.map.delete(id); changed = true }
      for (let i = openAsksState.len; i < rows.length; i++) { const r = rows[i]!; if (isAsk(r, declared) && !done.has(r.id)) { openAsksState.map.set(r.id, r); changed = true } }
      openAsksState.len = rows.length; openAsksState.done = done
      if (changed) openAsksState.val = [...openAsksState.map.values()]
      return openAsksState.val
    }
  }
  const askCands = declared === undefined ? rows : [...declared].flatMap((sh) => lv.byShape.get(sh) ?? []), asks = askCands.filter((r) => isAsk(r, declared) && !done.has(r.id)).sort((a, b) => a.seq - b.seq)
  openAsksState = { firstId: lv.firstId, len: rows.length, dKey, done, map: new Map(asks.map((r) => [r.id, r])), val: asks }; return asks
}
const openRoots = (w: string): Row[] => {
  const open = [...openAsks(), ...openGaps(rows)].sort((a, b) => a.seq - b.seq)
  return open.length > 0 ? open : armOf(w)
}
const isGapRoot = (root: Row): boolean => root.shape === GAP && root.role === DETECTOR && root.gap_id !== undefined
const episodeOf = (root: Row, gaps: Map<string, Row[]>): Row[] => {
  if (!isGapRoot(root)) return [root]
  const same = (gaps.get(String(root.gap_id)) ?? []).filter((r) => r.seq <= root.seq).sort((a, b) => a.seq - b.seq)
  return same.filter((r) => r.seq > (same.filter((x) => x.status !== "open" && x.seq < root.seq).at(-1)?.seq ?? 0))
}
const citedBy = (w: string, ids: Set<string>): Map<string, Set<string>> => {
  const lv = liveOf(rows), out = new Map<string, Set<string>>()
  for (const id of ids) for (const r of lv.selsByPoolOrInput.get(id) ?? []) if (r.writer === w) {
    let got = out.get(r.id); if (got === undefined) { got = new Set(); out.set(r.id, got) }; got.add(id)
  }
  return out
}
const rootRows = (w: string, roots: Row[]): Row[][] => {
  const lv = liveOf(rows), wantGaps = new Set(roots.filter(isGapRoot).map((r) => String(r.gap_id))), gaps = new Map<string, Row[]>()
  for (const r of lv.byShape.get(GAP) ?? []) if (r.role === DETECTOR && wantGaps.has(String(r.gap_id))) into(gaps, String(r.gap_id), r)
  const ofRoot = new Map<string, number[]>(), keep = roots.map((root, i) => { const ids = new Set<string>(); for (const r of episodeOf(root, gaps)) { ids.add(r.id); into(ofRoot, r.id, i) }; return ids })
  const bySel = new Map<string, Set<number>>()
  for (const [sel, got] of citedBy(w, new Set(ofRoot.keys()))) { const at = new Set<number>(); for (const id of got) for (const i of ofRoot.get(id) ?? []) at.add(i); if (at.size > 0) bySel.set(sel, at) }
  const under = (sel: string, id: string): void => { for (const i of bySel.get(sel) ?? []) keep[i]!.add(id) }
  for (const [sel] of bySel) {
    under(sel, sel)
    for (const d of lv.made.get(sel) ?? []) if (d.shape !== ACTIVITY_TEMPLATE) under(sel, d.id)
    for (const o of lv.descOutcomes.get(sel) ?? []) under(sel, o.id)
    for (const o of lv.walkOutputs.get(sel) ?? []) if (o.writer === w) under(sel, o.id)
    for (const h of lv.hopsBySel.get(sel) ?? []) if (h.writer === w) under(sel, h.id)
    for (const f of lv.failuresBySel.get(sel) ?? []) if (f.writer === w) under(sel, f.id)
  }
  for (const r of lv.rootlessWalkFailures) if (r.writer === w) for (const id of [...[r.input_refs].flat(), ...(typeof r.root === "string" ? [r.root] : [])]) for (const i of ofRoot.get(String(id)) ?? []) keep[i]!.add(r.id)
  const declared = askShapes()
  roots.forEach((root, i) => {
    if (root.shape !== "world_changed") return
    const seenAnc = new Set<string>(keep[i]!)
    let frontier = [root.input_refs ?? []].flat().map(String).filter((id) => id !== "" && !seenAnc.has(id))
    for (let hop = 0; hop < 6 && frontier.length > 0; hop++) {
      const next: string[] = []
      for (const id of frontier) {
        if (seenAnc.has(id)) continue
        seenAnc.add(id)
        const row = lv.byId.get(id)
        if (row === undefined || (isGapRoot(row) && (root.role === DETECTOR || hop > 0))) continue
        keep[i]!.add(row.id)
        if (isAsk(row, declared) || isGapRoot(row)) {
          for (const ps of lv.selsByRoot.get(row.id) ?? []) {
            if (ps.writer !== w) continue
            if (root.role !== DETECTOR) {
              for (const wo of lv.walkOutputs.get(ps.id) ?? []) if (wo.writer === w) keep[i]!.add(wo.id)
            }
            for (const m of lv.made.get(ps.id) ?? []) {
              if (m.shape === ACTIVITY_TEMPLATE) continue
              if (root.role === DETECTOR && m.shape !== "answer") continue
              keep[i]!.add(m.id)
            }
          }
        }
        const ancRefs = row.role === DESCRIBED && (Array.isArray(row.uses) || row.shape === "request")
          ? [row.root, ...(Array.isArray(row.uses) ? row.uses : [])]
          : [row.input_refs ?? []]
        for (const ref of ancRefs.flat().filter((x) => x !== undefined && x !== null).map(String)) {
          if (ref !== "" && !seenAnc.has(ref)) next.push(ref)
        }
      }
      frontier = next
    }
  })
  const held = new Map<string, number[]>(); keep.forEach((ids, i) => { for (const id of ids) into(held, id, i) })
  for (const [id, idxs] of held) for (const p of lv.byInputRef.get(id) ?? []) {
    if (p.role !== PERSON && p.role !== DETECTOR) continue
    if (p.shape === "exposure" || p.shape === "horizonObservation") continue
    for (const i of idxs) {
      const rRoot = roots[i]!
      if (p.role === DETECTOR && p.id !== rRoot.id && ((p.shape === "world_changed" && isAsk(p, declared)) || (isGapRoot(p) && (!isGapRoot(rRoot) || JSON.stringify(p.gap_id) !== JSON.stringify(rRoot.gap_id))))) continue
      keep[i]!.add(p.id)
    }
  }
  const recovered = lv.servedDetectors
  if (recovered.length > 0) {
    keep.forEach((own, i) => {
      const first = new Map<string, number>()
      for (const id of own) { const r = lv.byId.get(id); if (r?.shape === FAILURE && r.writer === w && typeof r.unserved === "string") first.set(r.unserved, Math.min(first.get(r.unserved) ?? Infinity, r.seq)) }
      for (const r of recovered) if (r.seq > (first.get(String(r.served)) ?? Infinity)) keep[i]!.add(r.id)
    })
  }
  if (lv.byId.size < rows.length) {
    const answer = new Map<string, number[]>(), out = roots.map((): Row[] => [])
    keep.forEach((ids, i) => { for (const id of ids) into(answer, id, i) })
    for (const r of rows) for (const i of answer.get(r.id) ?? []) out[i]!.push(r)
    return out
  }
  return keep.map((ids) => [...ids].map((id) => lv.byId.get(id)!).filter(Boolean).sort((a, b) => a.seq - b.seq))
}
const verifiedClosedEpisodes = (): { done: Set<string>; episodeKey: Map<string, string>; byId: Map<string, Row> } => {
  const lv = liveOf(rows), byId = lv.byId, declared = askShapes(), episodeKey = new Map<string, string>(), { ids: okClosures } = verifiedClosureIds(rows, seq)
  const done = new Set(standing(rows, seq, seq).filter((k) => k.r === 1 && (k.by === PERSON || k.by === DETECTOR)).flatMap((k) => rootsOfJudged(byId.get(k.judged), byId, declared)))
  for (const r of lv.byRole.get(DETECTOR) ?? []) if (r.r === 1 && [r.input_refs].flat().length > 0) for (const id of [r.input_refs].flat()) done.add(String(id))
  if (okClosures.size > 0) forEachGapEpisode(rows, (_gapId, open, c, isClosed) => { if (!okClosures.has(c.id)) return; for (const id of open) { done.add(id); episodeKey.set(id, open[0]!) }; if (isClosed) { done.add(c.id); episodeKey.set(c.id, open[0]!) } })
  const rejected = new Set(standing(rows, seq, seq).filter((k) => k.r === 0 && (k.by === PERSON || k.by === DETECTOR)).flatMap((k) => rootsOfJudged(byId.get(k.judged), byId, declared)))
  for (const h of lv.endedHops.values()) {
    const o = h.output as { shape?: unknown; pushed?: unknown } | undefined
    if (o?.shape !== "gitLand" || o.pushed !== true) continue
    const sel = lv.sels.get(String(h.selection_ref ?? "")), rid = typeof sel?.root === "string" ? sel.root : ""
    if (rid !== "" && !rejected.has(rid) && byId.get(rid)?.shape !== GAP) done.add(rid)
  }
  const { consumersById } = consumptionInfoAt(rows, seq, seq), failed = indexOf(rows).failed
  for (const [artId, consumers] of consumersById) {
    const art = byId.get(artId)
    if (!art || MINE.has(art.shape) || art.shape === OUTCOME || art.shape === "request" || art.shape === ACTIVITY_TEMPLATE || art.shape === SHAPE_SCHEMA || art.shape === SHAPE_DESCRIPTION || (art.role !== WALK && art.role !== DESCRIBED)) continue
    const prodSel = lv.sels.get(String(art.selection_ref ?? "")), prodRoot = typeof prodSel?.root === "string" ? prodSel.root : ""
    if (!prodSel || failed.has(prodSel.id) || prodRoot === "" || rejected.has(prodRoot) || byId.get(prodRoot)?.shape === GAP) continue
    if (consumers.some((c) => !failed.has(c.id) && typeof c.root === "string" && c.root !== "" && c.root !== prodRoot && !rejected.has(c.root))) done.add(prodRoot)
  }
  return { done, episodeKey, byId }
}
export const isRetiredByNegativeLift = (stats: { n: number; alpha: number; beta: number }): boolean => { if (stats.n < 6) return false; const tot = stats.alpha + stats.beta, p = stats.alpha / tot; return p + 1.28155 * Math.sqrt((p * (1 - p)) / (tot + 1)) < 0.40 }
const ROOT_GATE_OUT = new Set([OUTCOME, "world_changed", GAP]), HEX_SIG = /^[0-9a-f]{16,}$/i, BAD_SIG_PFX = ["call/", "produce/", "run/"], FIELD_KEY = /^[A-Za-z_][A-Za-z0-9_-]*$/
const GO_ACTION = (s: string): boolean => s.startsWith(".") || s === "end" || /^(range|index|if|with|else)\b/.test(s)
const cleanTplCache = new WeakMap<Row, boolean>()
export const isCleanEarnedTemplate = (t: Row): boolean => {
  const hit = cleanTplCache.get(t); if (hit !== undefined) return hit
  const res = isCleanEarnedTemplateRaw(t); cleanTplCache.set(t, res); return res
}
const isCleanEarnedTemplateRaw = (t: Row): boolean => {
  if (t.retired === true) return false; if (t.sig === undefined) return true
  if (typeof t.sig !== "object" || t.sig === null || Array.isArray(t.sig)) return false
  const sig = t.sig as { in?: unknown; out?: unknown; where?: unknown }
  if (!Array.isArray(sig.in) || sig.in.length === 0 || !Array.isArray(sig.out) || sig.out.length === 0) return false
  if ([...sig.in, ...sig.out].some((s) => typeof s !== "string" || s === "" || HEX_SIG.test(s) || BAD_SIG_PFX.some((p) => s.startsWith(p)))) return false
  if ((sig.out as string[]).some((s) => ROOT_GATE_OUT.has(s))) return false
  if (sig.where !== undefined) {
    if (!Array.isArray(sig.where)) return false
    if (sig.where.some((w) => w !== null && w !== undefined && (typeof w !== "object" || Array.isArray(w)))) return false
  }
  const SEG_KEY = (f: string): boolean => FIELD_KEY.test(f) || /^\d+$/.test(f)
  const bad = (v: unknown): boolean => {
    if (typeof v === "string") {
      if (v.includes("/walk-trees/") || v.includes("/tmp/")) return true; let err = false
      const rest = v.replace(/\{\{([\s\S]*?)\}\}/g, (_m, raw: string) => {
        const s = raw.trim(); if (s !== "" && GO_ACTION(s)) return ""
        if (!s.endsWith(".")) { const k = s.replace(/\[(\d+)\]/g, ".$1").split(".").filter((x) => x.length > 0); if ((k[0] === "sig" && k[1] === "in" && /^\d+$/.test(k[2] ?? "") && k.length >= 4 && k.slice(3).every(SEG_KEY)) || (k[0] === "calls" && /^\d+$/.test(k[1] ?? "") && k[2] === "output" && k.length >= 3 && k.slice(3).every(SEG_KEY))) return "" }
        err = true; return ""
      })
      return err || rest.includes("{{") || rest.includes("}}")
    }
    return Array.isArray(v) ? v.some(bad) : typeof v === "object" && v !== null ? Object.values(v as Record<string, unknown>).some(bad) : false
  }
  const flatCalls = [t.calls ?? []].flat()
  for (const c of flatCalls) {
    const w = (c as { when?: unknown } | null)?.when
    if (w !== undefined && (typeof w !== "object" || w === null || Array.isArray(w) || bad(w))) return false
  }
  if (sig.where !== undefined && bad(sig.where)) return false
  return !bad(flatCalls)
}
let calledMemo: { firstId: string; map: Map<string, { n: number; out: string[] }> } | undefined
const earned = (w: string, verified: { done: Set<string>; episodeKey: Map<string, string>; byId: Map<string, Row> }): (t: Row) => boolean => {
  const lv = liveOf(rows), { done, episodeKey, byId } = verified, keyOf = (id: string): string => episodeKey.get(id) ?? id, { consumersById } = consumptionInfoAt(rows, seq, seq)
  if (calledMemo === undefined || calledMemo.firstId !== lv.firstId) calledMemo = { firstId: lv.firstId, map: new Map() }
  const byRoot = new Map<string, Set<string>>(), cm = calledMemo.map
  const addSel = (k: string, s: Row) => { if (s.writer !== w) return; const g = keyOf(k), set = byRoot.get(g); if (set) set.add(s.id); else byRoot.set(g, new Set([s.id])) }
  for (const k of done) { for (const s of lv.selsByRoot.get(k) ?? []) addSel(k, s); for (const s of lv.selsByPoolOrInput.get(k) ?? []) addSel(k, s) }
  const calledIn = (root: string): string[] => {
    const held = byRoot.get(root); if (held === undefined) return []
    let ec = 0; for (const sid of held) ec += lv.endedCallsBySel.get(sid)?.length ?? 0
    const ck = `${w}\0${root}`, hit = cm.get(ck); if (hit !== undefined && hit.n === ec) return hit.out
    const entries: Array<{ seq: number; shape: string }> = []
    for (const sid of held) for (const e of lv.endedCallsBySel.get(sid) ?? []) if (e.writer === w) entries.push({ seq: e.seq, shape: lv.startedHopType.get(`${w}\0${e.call_id}`) ?? "" })
    entries.sort((a, b) => a.seq - b.seq); const out = entries.map((e) => e.shape); cm.set(ck, { n: ec, out }); return out
  }
  const replays = (calls: string[], ran: string[]): boolean => { let i = 0; for (const shape of ran) if (i < calls.length && shape === calls[i]) i++; return calls.length > 0 && i === calls.length }
  const offerRule = (lv.byShape.get(CREDITS) ?? []).filter((r) => r.role === OWNER && String(r.target) === ACTIVITY_TEMPLATE).sort((a, b) => a.seq - b.seq).at(-1)
  const offerAt = typeof offerRule?.offer_at === "number" && Number.isInteger(offerRule.offer_at) && offerRule.offer_at >= 1 ? Number(offerRule.offer_at) : 1
  let shapeIdx: Map<string, string[]> | undefined; const rootsWith = (sh: string): string[] => { if (shapeIdx === undefined) { shapeIdx = new Map(); for (const r of byRoot.keys()) for (const s of new Set(calledIn(r))) into(shapeIdx, s, r) }; return shapeIdx.get(sh) ?? [] }
  const leafStepEntriesOf = (row: Row | undefined, parentCond = false, seenIds = new Set<string>(), depth = 0): Array<{ shape: string; conditional: boolean }> => {
    if (!row || depth > 4) return []
    const nextSeen = new Set([...seenIds, row.id])
    return [row.calls ?? []].flat().flatMap((c) => {
      const o = c as { shape?: unknown; pointer?: { template_ref?: unknown }; when?: unknown } | undefined
      const sh = String(o?.shape ?? "")
      const cond = parentCond || (typeof o?.when === "object" && o.when !== null && !Array.isArray(o.when) && Object.keys(o.when as Record<string, unknown>).length > 0)
      if (sh === ACTIVITY_TEMPLATE && typeof o?.pointer?.template_ref === "string" && !nextSeen.has(o.pointer.template_ref)) {
        return leafStepEntriesOf(byId.get(o.pointer.template_ref), cond, nextSeen, depth + 1)
      }
      return sh ? [{ shape: sh, conditional: cond }] : []
    })
  }
  const replaysEntries = (entries: Array<{ shape: string; conditional: boolean }>, ran: string[]): boolean => {
    if (entries.length === 0) return false
    if (!entries.some((e) => e.conditional)) return replays(entries.map((e) => e.shape), ran)
    const segs: Array<{ conditional: boolean; shapes: Set<string> }> = []
    for (const e of entries) {
      if (!e.conditional) segs.push({ conditional: false, shapes: new Set([e.shape]) })
      else {
        const last = segs[segs.length - 1]
        if (last && last.conditional) last.shapes.add(e.shape)
        else segs.push({ conditional: true, shapes: new Set([e.shape]) })
      }
    }
    let si = 0
    for (const shape of ran) {
      if (si < segs.length && segs[si]!.shapes.has(shape)) si++
    }
    return si === segs.length
  }
  const firstShapesOf = (entries: Array<{ shape: string; conditional: boolean }>): string[] => {
    if (entries.length === 0) return []
    if (!entries[0]!.conditional) return [entries[0]!.shape]
    const out: string[] = []
    for (const e of entries) { if (!e.conditional) break; out.push(e.shape) }
    return out
  }
  return (t: Row): boolean => {
    const own = byId.get(String(t.selection_ref)), entries = leafStepEntriesOf(t)
    const rawRefs = [own?.root, own?.pool_refs, own?.input_refs, t.root, t.input_refs].flat().filter((x) => x !== undefined).map(String)
    const ownKeys = new Set(rawRefs.filter((id) => done.has(id)).map(keyOf))
    const candRoots = (): Set<string> => new Set([...ownKeys, ...firstShapesOf(entries).flatMap((sh) => rootsWith(sh))])
    if (t.role === WALK) {
      const consumedByOther = rawRefs.some((id) => (consumersById.get(id) ?? []).some((s) => s.id !== String(t.selection_ref)))
      if (offerAt <= 1) return entries.length > 0 && (ownKeys.size > 0 || consumedByOther)
      if (ownKeys.size === 0 && !consumedByOther) return false
      let matched = 0; for (const k of candRoots()) if (replaysEntries(entries, calledIn(k)) && ++matched >= offerAt) return true
      return false
    }
    if (![...ownKeys].some((k) => replaysEntries(entries, calledIn(k)))) return false
    if (offerAt <= 1) return true
    let matched = 0; for (const k of candRoots()) if (replaysEntries(entries, calledIn(k)) && ++matched >= offerAt) return true
    return false
  }
}
const sigKeyCache = new WeakMap<Row, string>()
const admittedEarnedTemplates = (w: string, ok: (t: Row) => boolean, scheduled: Set<string>): { admitted: Set<string>; freshCount: number } => {
  const lv = liveOf(rows), sigKeyOf = (r: Row): string => sigKeyCache.get(r) ?? (() => { const sig = r.sig as { in: unknown; out: unknown; where?: unknown } | undefined; const wh = Array.isArray(sig?.where) ? { where: sig.where } : {}; const s = sig === undefined ? `id:${r.id}` : r.role === WALK ? JSON.stringify({ in: sig.in, out: sig.out, ...wh, calls: [r.calls ?? []].flat() }) : JSON.stringify({ in: sig.in, out: sig.out, ...wh, calls: [r.calls ?? []].flat().map((c) => (c as { shape?: unknown } | undefined)?.shape ?? "") }); sigKeyCache.set(r, s); return s })()
  const statsByTpl = allTemplateOwnStats(rows, seq, seq), hasStabRule = (lv.byShape.get(CREDITS) ?? []).some((r) => r.role === OWNER && String(r.target) === STABILITY)
  const keepsUp = ((lv.byShape.get(STABILITY) ?? []).sort((a, b) => a.seq - b.seq).at(-1) ?? (hasStabRule ? computeStability(rows) : undefined))?.keeps_up !== false
  const allEarned = (lv.byShape.get(ACTIVITY_TEMPLATE) ?? []).filter((r) => (r.role === DESCRIBED || r.role === WALK) && lv.sels.get(String(r.selection_ref))?.writer === w && !scheduled.has(r.id) && isCleanEarnedTemplate(r) && ok(r))
  const supIds = new Set(allEarned.flatMap((r) => [r.supersedes ?? []].flat()).filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()))
  const supKeys = new Set<string>(); for (const id of supIds) { const old = lv.byId.get(id); if (old) supKeys.add(sigKeyOf(old)) }
  const clean = allEarned.filter((r) => !supIds.has(r.id) && !supKeys.has(sigKeyOf(r)))
  const servedSeqByShape = new Map<string, number>()
  for (const d of lv.servedDetectors) {
    const sh = String(d.served ?? "")
    if (sh !== "" && d.seq > (servedSeqByShape.get(sh) ?? -1)) servedSeqByShape.set(sh, d.seq)
  }
  const lastOkRunSeqByTpl = new Map<string, number>()
  for (const s of lv.sels.values()) {
    const a = String(s.a ?? "")
    if (!a.startsWith("run/") || a === "run/ephemeral" || (lv.endedCallsBySel.get(s.id)?.length ?? 0) === 0 || (lv.failuresBySel.get(s.id)?.some((f) => f.kind !== "skip") ?? false)) continue
    const tid = a.slice(4)
    if (s.seq > (lastOkRunSeqByTpl.get(tid) ?? -1)) lastOkRunSeqByTpl.set(tid, s.seq)
  }
  const skippedRootsByTpl = new Map<string, Set<string>>()
  for (const f of lv.byShape.get(FAILURE) ?? []) {
    if (f.role !== WALK || f.kind !== "skip" || typeof f.template_ref !== "string" || f.template_ref === "") continue
    if (f.seq <= (lastOkRunSeqByTpl.get(f.template_ref) ?? -1)) continue
    const unserved = [f.unserved ?? []].flat().map(String).filter(Boolean)
    if (unserved.length > 0 && unserved.every((tok) => (servedSeqByShape.get(tok) ?? -1) > f.seq)) continue
    const ep = String(lv.sels.get(String(f.selection_ref ?? ""))?.root ?? f.root ?? [f.input_refs ?? []].flat()[0] ?? f.id)
    let set = skippedRootsByTpl.get(f.template_ref)
    if (set === undefined) { set = new Set(); skippedRootsByTpl.set(f.template_ref, set) }
    set.add(ep)
  }
  const provenByKey = new Map<string, { row: Row; rate: number }>(), legacyIds: string[] = [], freshCands: Array<{ row: Row; sigKey: string }> = []
  for (const r of clean) {
    const stats = statsByTpl.get(r.id) ?? { n: 0, alpha: 1, beta: 1, rate: 0.5 }
    if (isRetiredByNegativeLift(stats) || (skippedRootsByTpl.get(r.id)?.size ?? 0) >= 4) continue
    if (r.sig === undefined) { if (keepsUp) legacyIds.push(r.id); continue }
    const sigKey = sigKeyOf(r)
    if (stats.alpha > 1) { const prev = provenByKey.get(sigKey); if (prev === undefined || stats.rate > prev.rate || (stats.rate === prev.rate && r.seq > prev.row.seq)) provenByKey.set(sigKey, { row: r, rate: stats.rate }) }
    else if (keepsUp) freshCands.push({ row: r, sigKey })
  }
  const freshByKey = new Map<string, Row>()
  for (const { row: r, sigKey } of freshCands) if (!provenByKey.has(sigKey)) { const prev = freshByKey.get(sigKey); if (prev === undefined || r.seq > prev.seq) freshByKey.set(sigKey, r) }
  const freshKept = keepsUp ? [...freshByKey.values()].sort((a, b) => b.seq - a.seq).slice(0, MAX_FRESH_TEMPLATES) : []
  const admitted = new Set<string>([...legacyIds, ...[...provenByKey.values()].map((x) => x.row.id), ...freshKept.map((r) => r.id)])
  const cleanById = new Map(clean.map((r) => [r.id, r])), queue = [...admitted]
  while (queue.length > 0) {
    const cur = cleanById.get(queue.pop()!)
    for (const c of [cur?.calls ?? []].flat()) {
      const o = c as { shape?: unknown; pointer?: { template_ref?: unknown } } | undefined
      const ref = o?.shape === ACTIVITY_TEMPLATE && typeof o.pointer?.template_ref === "string" ? o.pointer.template_ref : ""
      if (ref !== "" && !admitted.has(ref) && cleanById.has(ref)) { admitted.add(ref); queue.push(ref) }
    }
  }
  // Prune any parent template whose activity_template step references a missing or unadmitted child template.
  let pruned = true
  while (pruned) {
    pruned = false
    for (const id of [...admitted]) {
      const cur = cleanById.get(id)
      const broken = [cur?.calls ?? []].flat().some((c) => {
        const o = c as { shape?: unknown; pointer?: { template_ref?: unknown } } | undefined
        if (o?.shape !== ACTIVITY_TEMPLATE) return false
        const ref = typeof o.pointer?.template_ref === "string" ? o.pointer.template_ref : ""
        return ref === "" || !admitted.has(ref)
      })
      if (broken) { admitted.delete(id); pruned = true }
    }
  }
  return { admitted, freshCount: freshKept.length }
}
const rhythmTemplates = (): Set<string> => {
  const latest = new Map<string, Row>()
  for (const r of (liveOf(rows).byShape.get(RHYTHM) ?? []).filter((x) => x.role === OWNER).sort((a, b) => a.seq - b.seq)) latest.set(String(r.template), r)
  return new Set([...latest.values()].filter((r) => r.retired !== true).map((r) => String(r.template)))
}
const SHARED_UNTIL_DECLARED = new Set([CHANNEL, SHAPE_SCHEMA, REQUIRES, REPOSITORY, RHYTHM])
let sharedCache: { w: string; firstId: string; len: number; rows: Row[]; done: Set<string>; tplFirstShapes: Set<string>; keepsUp: boolean; waitWalk: boolean } | undefined
const shared = (w: string): Row[] => {
  const lv = liveOf(rows), curKeepsUp = (): boolean => { const has = (lv.byShape.get(CREDITS) ?? []).some((x) => x.role === OWNER && String(x.target) === STABILITY); return ((lv.byShape.get(STABILITY) ?? []).sort((a, b) => a.seq - b.seq).at(-1) ?? (has ? computeStability(rows) : undefined))?.keeps_up !== false }
  if (sharedCache !== undefined && sharedCache.w === w && sharedCache.firstId === lv.firstId && sharedCache.len <= rows.length) {
    let dirty = false
    const verdictTouches = (r: Row): boolean => sharedCache!.keepsUp !== curKeepsUp() || (r.r === 0 && [r.input_refs].flat().some((id) => sharedCache!.done.has(String(id)))) || [r.input_refs].flat().some((raw) => { const ref = String(raw), tgt = lv.byId.get(ref), rid = String(lv.sels.get(String(tgt?.selection_ref))?.root ?? tgt?.root ?? ref); return lv.byId.get(rid)?.shape === GAP || (lv.selsByRoot.get(rid) ?? []).some((s) => String(s.a ?? "").startsWith("run/") || (lv.made.get(s.id) ?? []).some((m) => m.shape === SHAPE_SCHEMA || m.shape === SHAPE_DESCRIPTION) || (lv.hopsBySel.get(s.id) ?? []).some((h) => h.phase === "started" && sharedCache!.tplFirstShapes.has(String(h.pointer_type)))) })
    for (let i = sharedCache.len; i < rows.length; i++) {
      const r = rows[i]!, hs = r.shape === HOP && r.phase === "ended" ? lv.sels.get(String(r.selection_ref)) : undefined
      if (r.role === OWNER || r.shape === ACTIVITY_TEMPLATE || r.shape === SHAPE_SCHEMA || r.shape === SHAPE_DESCRIPTION || r.shape === STABILITY || r.shape === OUTCOME || r.shape === GAP_OBSERVATION || (r.shape === GAP && r.status !== "open") || (r.role === DETECTOR && r.shared_condition === true) || (r.role === DETECTOR && typeof r.served === "string" && r.served !== "") || ((r.role === PERSON || r.role === DETECTOR) && (r.r === 0 || r.r === 1) && verdictTouches(r)) || (r.shape === HOP && r.phase === "ended" && ((r.output as { shape?: unknown } | undefined)?.shape === GAP_OBSERVATION || (hs !== undefined && [hs.root, hs.pool_refs, hs.input_refs].flat().some((id) => sharedCache!.done.has(String(id)))))) || (r.shape === FAILURE && (r.template_ref !== undefined || String(lv.sels.get(String(r.selection_ref))?.a ?? "").startsWith("run/"))) || (sharedCache.waitWalk && (r.shape === SELECTION || r.role === DESCRIBED || r.shape === HOP))) { dirty = true; break }
    }
    if (!dirty) { sharedCache.len = rows.length; return sharedCache.rows }
  }
  const arm = armOf(w)[0], asOf = typeof arm?.as_of_seq === "number" && Number.isFinite(arm.as_of_seq) ? arm.as_of_seq : Infinity
  const verified = verifiedClosedEpisodes(), scheduled = rhythmTemplates(), { admitted } = admittedEarnedTemplates(w, earned(w, verified), scheduled), declared = askShapes()
  const config = (r: Row): boolean => r.role === OWNER && r.shape !== ACTIVITY_TEMPLATE && (declared === undefined ? SHARED_UNTIL_DECLARED.has(r.shape) : !declared.has(r.shape)), out: Row[] = []
  const SINGLETON_OWNER_SHAPES = new Set(["failure_rule", "stall_rule", "suite_bound", WAIT_BOUND])
  const ownerLatest = new Map<string, Row>(), ownerInfra = new Map<string, Row>(), ownerPassthrough: Row[] = []
  for (const r of lv.byRole.get(OWNER) ?? []) {
    if (!config(r)) continue
    const sh = r.shape
    if (sh === "infra_window") {
      const k = String(r.window_id ?? r.id)
      const prev = ownerInfra.get(k)
      if (prev === undefined || r.seq > prev.seq) ownerInfra.set(k, r)
      continue
    }
    if (sh === ARM) {
      if (String(r.vessel_id) !== w) continue
      const k = `${ARM}|${w}`
      const prev = ownerLatest.get(k)
      if (prev === undefined || r.seq > prev.seq) ownerLatest.set(k, r)
      continue
    }
    if (sh === CHANNEL) {
      if (r.retracted !== true) ownerPassthrough.push(r)
      continue
    }
    let key: string | undefined
    if (sh === REPOSITORY) key = `${REPOSITORY}|${String(r.repo ?? r.id)}`
    else if (sh === SHAPE_SCHEMA) key = `${SHAPE_SCHEMA}|${String(r.target ?? "")}|${String(r.variant ?? "")}`
    else if (sh === RHYTHM) key = `${RHYTHM}|${String(r.target ?? "")}|${String(r.template ?? "")}`
    else if (sh === CREDITS) key = `${CREDITS}|${String(r.target ?? r.id)}`
    else if (sh === REQUIRES) key = `${REQUIRES}|${String(r.for ?? "")}|${String(r.needs ?? "")}`
    else if (sh === SHAPE_DESCRIPTION) key = `${SHAPE_DESCRIPTION}|${String(r.of ?? r.target ?? r.id)}`
    else if (sh === HOLD_FACT) key = `${HOLD_FACT}|${String(r.reason_prefix ?? r.id)}`
    else if (sh === "owner_seeded") key = `owner_seeded|${String(r.what ?? r.id)}`
    else if (sh === "prior") key = `prior|${r.cell != null ? String(r.cell) : "__default__"}`
    else if (SINGLETON_OWNER_SHAPES.has(sh)) key = `singleton|${sh}`
    if (key !== undefined) {
      const prev = ownerLatest.get(key)
      if (prev === undefined || r.seq > prev.seq) ownerLatest.set(key, r)
    } else if (r.retired !== true && r.retracted !== true) {
      ownerPassthrough.push(r)
    }
  }
  for (const r of ownerLatest.values()) if ((r.retired !== true || r.shape === RHYTHM) && r.retracted !== true) out.push(r)
  for (const r of [...ownerInfra.values()].filter((x) => x.retired !== true && x.retracted !== true).sort((a, b) => a.seq - b.seq).slice(-3)) out.push(r)
  for (const r of ownerPassthrough) out.push(r)
  const latestDescSchemas = new Map<string, Row>(), supersededTargets = new Set<string>()
  for (const r of lv.byShape.get(SHAPE_SCHEMA) ?? []) if (r.role === DESCRIBED && r.seq <= asOf && isValidOpenSchema(r)) { const key = `${String(r.target ?? "")}|${String(r.variant ?? "")}`, prev = latestDescSchemas.get(key); if (prev === undefined || r.seq > prev.seq) latestDescSchemas.set(key, r) }
  for (const r of latestDescSchemas.values()) if (r.retired !== true) for (const sup of [r.supersedes ?? []].flat()) if (typeof sup === "string" && sup.trim() !== "") supersededTargets.add(sup.trim())
  const schemaStats = latestDescSchemas.size > 0 ? allSchemaOwnStats(rows, asOf, seq) : new Map(), pIn = (r: Row): string => { const f = [r.inputs ?? []].flat()[0]; return typeof f === "string" ? f : typeof (f as { shape?: unknown } | null)?.shape === "string" ? String((f as { shape: string }).shape) : "" }
  const keptSch = [...latestDescSchemas.values()].filter((r) => { const t = String(r.target ?? ""), st = schemaStats.get(t); return r.retired !== true && (t === "" || !supersededTargets.has(t)) && (st === undefined || !isRetiredByNegativeLift(st)) }).sort((a, b) => { const sa = schemaStats.get(String(a.target ?? "")), sb = schemaStats.get(String(b.target ?? "")); return (Number((sb?.alpha ?? 1) > 1) - Number((sa?.alpha ?? 1) > 1)) || ((sb?.rate ?? 0.5) - (sa?.rate ?? 0.5)) || (b.seq - a.seq) })
  const schByIn = new Map<string, number>(); for (const r of keptSch) { const k = pIn(r), c = schByIn.get(k) ?? 0; if (c >= MAX_FRESH_TEMPLATES) continue; schByIn.set(k, c + 1); out.push(r) }
  const latestDescShapeDesc = new Map<string, Row>()
  for (const r of lv.byShape.get(SHAPE_DESCRIPTION) ?? []) if (r.role === DESCRIBED && r.seq <= asOf) {
    const k = String(r.of ?? r.target ?? r.id), prev = latestDescShapeDesc.get(k)
    if (prev === undefined || r.seq > prev.seq) latestDescShapeDesc.set(k, r)
  }
  for (const r of latestDescShapeDesc.values()) if (r.retired !== true && r.retracted !== true) out.push(r)
  const latestSharedCond = new Map<string, Row>()
  for (const r of lv.byRole.get(DETECTOR) ?? []) if (r.shared_condition === true && r.root === undefined && r.seq <= asOf) { const k = `${r.shape}|${r.writer}`, prev = latestSharedCond.get(k); if (prev === undefined || r.seq > prev.seq) latestSharedCond.set(k, r) }
  for (const r of latestSharedCond.values()) if (r.retired !== true && r.retracted !== true) out.push(r)
  const tplFirstShapes = new Set<string>(), waitWalk = (lv.byShape.get(ACTIVITY_TEMPLATE) ?? []).some((t) => t.role === WALK && t.retired !== true && !admitted.has(t.id) && ![lv.byId.get(String(t.selection_ref))?.root, lv.byId.get(String(t.selection_ref))?.pool_refs, lv.byId.get(String(t.selection_ref))?.input_refs, t.root, t.input_refs].flat().some((id) => verified.done.has(String(id))))
  for (const r of lv.byShape.get(ACTIVITY_TEMPLATE) ?? []) { const s0 = String(([r.calls].flat()[0] as { shape?: unknown } | undefined)?.shape ?? ""); if ((r.role === DESCRIBED || r.role === WALK) && s0 !== "" && !admitted.has(r.id) && !scheduled.has(r.id)) tplFirstShapes.add(s0); if (((r.role === DESCRIBED || r.role === OWNER || r.role === WALK) && scheduled.has(r.id)) || ((r.role === DESCRIBED || r.role === WALK) && r.seq <= asOf && admitted.has(r.id))) out.push(r) }
  out.sort((a, b) => a.seq - b.seq); sharedCache = { w, firstId: lv.firstId, len: rows.length, rows: out, done: verified.done, tplFirstShapes, keepsUp: curKeepsUp(), waitWalk }; return out
}
export const episode = (w: string): Row[] => { const lv = liveOf(rows), [root] = openRoots(w), st = computeStability(rows), keep = new Set([...(root ? rootRows(w, [root])[0]! : []), ...shared(w)].map((r) => r.id)), out = lv.byId.size < rows.length ? rows.filter((r) => keep.has(r.id)) : [...keep].map((id) => lv.byId.get(id)!).filter(Boolean).sort((a, b) => a.seq - b.seq); return st === undefined ? out : [...out, st] }
export const episodes = (w: string, beside = false): { shared: Row[]; roots: Array<{ root: Row; rows: Row[]; awaits: boolean; dues: number[] }> } => {
  const lv = liveOf(rows), open = openRoots(w), roots = !beside || open.some((r) => r.shape === ARM) ? open : [...open, ...armOf(w)], found = rootRows(w, roots)
  const declared = askShapes(), st = computeStability(rows), baseShared = shared(w)
  const dues = (rs: Row[]): number[] => [...rs].sort((x, y) => x.seq - y.seq).filter((r) => deadlineAsks(r, (id) => lv.byId.get(id), declared).length > 0).map((r) => Number(r.at))
  return { shared: st === undefined ? baseShared : [...baseShared, st], roots: roots.map((root, i) => ({ root, rows: found[i]!, awaits: root.shape !== ARM, dues: dues(found[i]!) })) }
}
const until = (scan: () => Row[], deadline?: number): Promise<Row | null> => new Promise((resolve) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const done = (row: Row | null): void => { clearTimeout(timer); wakers = wakers.filter((w) => w !== waker); resolve(row) }
  const waker = (): void => { const hits = scan(); if (hits.length > 0) done(hits[0]); else wakers.push(waker) }
  waker(); if (deadline !== undefined && Number.isFinite(deadline)) timer = setTimeout(() => done(null), Math.max(0, deadline - Date.now()))
})
export const waiting = (): number => wakers.length, lastSeq = (): number => seq
const rowsAfter = (afterN: number): Row[] => { const lv = liveOf(rows); if (!lv.inSeqOrder) return rows.filter((r) => r.seq > afterN); let lo = 0, hi = rows.length; while (lo < hi) { const m = (lo + hi) >>> 1; if (rows[m]!.seq > afterN) hi = m; else lo = m + 1 }; return rows.slice(lo) }
const waitBound = (): number | undefined => {
  const ms = (liveOf(rows).byShape.get(WAIT_BOUND) ?? []).filter((r) => r.role === OWNER).at(-1)?.within_ms
  if (typeof ms === "number" && Number.isFinite(ms) && ms > 0) return ms
  if (!saidUnbounded) { saidUnbounded = true; console.log("[records] no wait_bound row of the owner's: a wait with nothing ahead is held until a row answers it") }
  return undefined
}
export const wait = (shapes: string[], afterSeq: number, deadline?: number, episode?: string): Promise<Row | null> => {
  const bound = waitBound()
  return until(() => {
    const after = rowsAfter(afterSeq), want = new Set(shapes), gaps = after.filter((r) => r.shape === GAP && r.role === DETECTOR), seen = after.filter((r) => r.role === DETECTOR && r.shape !== GAP)
    const shown = episode === undefined || seen.length === 0 ? new Set<string>() : new Set(rootRows(episode, openRoots(episode)).flat().map((r) => r.id))
    const hits = new Set([...after.filter((r) => want.has(r.shape) || isAsk(r, askShapes())), ...exogenous(after), ...gaps, ...seen.filter((r) => shown.has(r.id))].map((r) => r.id))
    return after.filter((r) => hits.has(r.id))
  }, bound === undefined ? deadline : Math.min(deadline ?? Infinity, Date.now() + bound))
}
export const waitAsked = (p: { shapes?: unknown; after_seq?: unknown; until?: unknown; episode?: unknown }): Promise<Row | null> =>
  wait(Array.isArray(p.shapes) ? p.shapes.map(String) : [], Number(p.after_seq), p.until === undefined ? undefined : Number(p.until), p.episode === undefined ? undefined : String(p.episode))
export const waitExact = (shapes: string[], afterSeq: number, where: Record<string, unknown> | undefined): Promise<Row> =>
  until(() => { const want = new Set(shapes); return read({ after_seq: afterSeq, where }).filter((r) => want.has(r.shape)).slice(-1) }) as Promise<Row>
export const lapsed = (deadlineShape: string, _answerShape: string, now: number, of?: string[]): Row[] => {
  const lv = liveOf(rows), byId = lv.byId, declared = askShapes(), done = closed(false), first = new Map<string, Row>(), out = new Map<string, Row>()
  const judged = new Set(grades(rows, seq, seq).filter((k) => k.by !== LAPSE && (k.ok || k.refused === "by_rule")).map((k) => k.judged))
  for (const r of lv.byShape.get(deadlineShape) ?? []) if (r.role === DESCRIBED && typeof r.within_ms === "number" && typeof r.at === "number")
    for (const id of [r.input_refs].flat().map(String).filter((x) => isAsk(byId.get(x), declared))) if (!first.has(id)) first.set(id, r)
  for (const [ask, r] of first) if ((of === undefined || of.includes(ask)) && !done.has(ask) && !judged.has(r.id) && Number(r.at) < now && byId.get(ask) !== undefined) out.set(r.id, r)
  return [...out.values()]
}
const liveHop = (mw: MineWriter | undefined, h: Row): boolean => mw !== undefined && !mw.ended.has(String(h.call_id)) && !mw.failed.has(String(h.call_id)) && (String(h.selection_ref) === mw.newestSel?.id || !mw.selById.has(String(h.selection_ref)))
const toCall = (mw: MineWriter | undefined, open: Set<string>, h: Row): Call => {
  const id = String(h.call_id), root = String(mw?.selById.get(String(h.selection_ref))?.root ?? ""), e = mw?.ended.get(id)
  return { call_id: id, type: String(h.pointer_type), selection_ref: String(h.selection_ref), root, open: open.has(root), state: e ? "ended" : mw?.failed.has(id) ? "failed" : liveHop(mw, h) ? "started" : "abandoned", seq: h.seq, t: h.t, ...(e ? { output: e.output } : {}) }
}
export const walkCalls = (w: string, types: string[]): Call[] => {
  const lv = liveOf(rows), mw = lv.mineByWriter.get(w); if (!mw) return []
  const open = new Set(openRoots(w).map((r) => r.id)), seen = new Set<string>(), hits: Row[] = []
  for (const t of types) for (const h of mw.startedByType.get(String(t)) ?? []) if (!seen.has(h.id)) { seen.add(h.id); hits.push(h) }
  for (const h of mw.unsettled.values()) if (liveHop(mw, h) && !seen.has(h.id)) { seen.add(h.id); hits.push(h) }
  return hits.sort((a, b) => a.seq - b.seq).map((h) => toCall(mw, open, h))
}
export const rootCalls = (root: string, output = true): Call[] => {
  const lv = liveOf(rows), sels = lv.selsByRoot.get(root) ?? [], openByW = new Map<string, Set<string>>()
  const openOf = (w: string): Set<string> => { let o = openByW.get(w); if (!o) { o = new Set(openRoots(w).map((r) => r.id)); openByW.set(w, o) }; return o }
  return sels.flatMap((s) => (lv.hopsBySel.get(s.id) ?? []).filter((h) => h.writer === s.writer && h.phase === "started").map((h) => toCall(lv.mineByWriter.get(s.writer), openOf(s.writer), h))).sort((a, b) => a.seq - b.seq).map((c) => (output ? c : (({ output: _o, ...rest }) => rest)(c) as Call))
}
export const oneCall = (callId: string): Call[] => {
  const lv = liveOf(rows), hs = lv.hopsByCallId.get(callId) ?? [], s = hs.find((r) => r.phase === "started"); if (!s) return []
  const w = String(s.writer), mw = lv.mineByWriter.get(w), open = new Set(openRoots(w).map((r) => r.id))
  return hs.filter((h) => h.writer === w && h.phase === "started").map((h) => toCall(mw, open, h))
}
const deriveAskStates = (): Row[] => {
  const lv = liveOf(rows), asks = openAsks(); if (asks.length === 0) return []
  const open = new Set(asks.map((r) => r.id)), sels = asks.flatMap((a) => lv.selsByRoot.get(a.id) ?? []), picked = new Set(sels.map((r) => String(r.root)))
  const working = new Map<string, Array<{ pointer_type: string; call_id: string }>>()
  for (const w of new Set(sels.map((r) => String(r.writer)))) { const mw = lv.mineByWriter.get(w); if (mw) for (const h of mw.unsettled.values()) if (liveHop(mw, h)) into(working, String(mw.selById.get(String(h.selection_ref))?.root ?? ""), { pointer_type: String(h.pointer_type), call_id: String(h.call_id) }) }
  const oSch = outcomeSchemaOf(rows), evidence = new Set(oSch ? [oSch.evidence ?? []].flat().map((e) => typeof e === "object" && e !== null ? (e as { shape?: unknown }).shape : undefined).filter((x): x is string => typeof x === "string") : ["answer"])
  const answered = new Map<string, string>(), ansSeq = new Map<string, number>(), news = new Map<string, Row>()
  const note = (root: string, r: Row | undefined): void => { if (r === undefined || !open.has(root)) return; const n = news.get(root); if (n === undefined || r.seq > n.seq) news.set(root, r) }
  for (const a of asks) for (const r of lv.descByRoot.get(a.id) ?? []) if (evidence.has(r.shape)) { if (r.seq >= (ansSeq.get(a.id) ?? -1)) { ansSeq.set(a.id, r.seq); answered.set(a.id, r.id) }; note(a.id, r) }
  for (const a of asks) note(a.id, a); for (const sel of sels) note(String(sel.root), sel)
  for (const sel of sels) {
    const w = String(sel.writer), mw = lv.mineByWriter.get(w), root = String(sel.root); if (!mw) continue
    const next = mw.sels[(mw.selIdx.get(sel.id) ?? -2) + 1]
    for (const h of lv.hopsBySel.get(sel.id) ?? []) if (h.writer === w && h.phase === "started") {
      const id = String(h.call_id), e = mw.endedFirst.get(id), f = mw.failedFirst.get(id)
      note(root, h); note(root, e); note(root, f); if (!e && !f) note(root, next)
    }
  }
  const byId = lv.byId, { persons, about } = personWait(rows, byId), waits = new Map(openPersonWaits(rows).map((p) => [String(p.root), p])), lastWait = new Map<string, Row>()
  for (const f of lv.personWaits) { const root = String(byId.get(String(f.selection_ref))?.root); if (open.has(root)) lastWait.set(root, f) }
  for (const [root, f] of lastWait) { note(root, f); note(root, persons.find((x) => x.seq > f.seq && about(x, root))) }
  return asks.map((a) => {
    const p = waits.get(a.id), calls = working.get(a.id), answer = answered.get(a.id)
    return { shape: ASK_STATE, id: `${ASK_STATE}:${a.id}`, writer: "records", role: "records", root: a.id, asker: a.writer, asker_role: a.role, asker_user: a.role === PERSON && typeof a[USER_ID] === "string" ? a[USER_ID] : null, seq: news.get(a.id)!.seq, t: news.get(a.id)!.t, ask_seq: a.seq, ask_t: a.t, input_refs: [a.id], ...(picked.has(a.id) ? {} : { waiting_pick: true }), ...(calls !== undefined ? { working: calls } : {}), ...(answer !== undefined ? { answered: answer } : {}), ...(p !== undefined ? { waiting_on_you: { person_wait: p.id, failure: [p.input_refs].flat()[0], tree: p.tree, repo: p.repo, t: p.t } } : {}) } as Row
  }).sort((x, y) => Number(x.ask_seq) - Number(y.ask_seq))
}
let askStatesKept: { key: string; states: Row[] } | undefined
export const openAskStates = (): Row[] => {
  const key = `${rows.length}|${seq}|${rows[rows.length - 1]?.id ?? ""}`
  if (askStatesKept?.key !== key) { const t0 = performance.now(); askStatesKept = { key, states: deriveAskStates() }; noteRefold({ fold: ASK_STATE, rows: rows.length, ms: Math.round(performance.now() - t0) }) }
  return structuredClone(askStatesKept.states)
}
export const factsOn = (rs: Row[]): Row[] => {
  if (!rs.some((r) => r.shape === GAP)) return rs
  const facts = holdFacts()
  return rs.map((r) => {
    const f = r.shape === GAP ? factRowOf(r, facts) : undefined; if (f === undefined) return r
    const said = { ...f.fact, [READ_AS_FACT]: { hold_fact: f.id } }, top = r.operator_hold === true, m = typeof r.meta === "object" && r.meta !== null ? r.meta as Record<string, unknown> : undefined
    const { operator_hold: _h, operator_hold_reason: _hr, ...rest } = r
    const meta = m === undefined ? undefined : (({ operator_hold: _mh, operator_hold_reason: _mhr, ...k }) => m.operator_hold === true ? { ...said, ...k } : k)(m)
    return { ...(top ? said : {}), ...rest, ...(meta !== undefined ? { meta } : {}) } as Row
  })
}
export const projected = (rs: Row[]): Row[] => {
  const refusedSel = new Set(rs.filter((r) => r.shape === FAILURE && r.refused === "schema").map((r) => String(r.selection_ref)))
  return factsOn(rs).map((r) => { if (r.shape !== SELECTION || refusedSel.has(r.id)) return r; const { pool_refs, input_refs, ...rest } = r; return { ...rest, input_refs: [], refs_omitted: [pool_refs ?? []].flat().length + [input_refs ?? []].flat().length } as Row })
}
const omitting = (omit: Record<string, string[]> | undefined, w: string) => (rs: Row[]): Row[] => omit === undefined ? rs : rs.map((r) => {
  const gone = r.writer === w && Object.hasOwn(omit, r.shape) ? [...new Set(omit[r.shape])].filter((k) => Object.hasOwn(r, k)) : []
  if (gone.length === 0) return r; const kept: Row = { ...r }; for (const k of gone) delete kept[k]; return { ...kept, [FIELDS_OMITTED]: gone }
})
let standingAt: { ref: unknown; why: Map<string, { counted: boolean; why?: string }>; lapses: Map<string, { counted: boolean; why?: string }> } | undefined
const withStanding = (out: Row[]): Row[] => {
  if (!out.some((r) => r.shape === OUTCOME || isDeadline(r))) return out
  const all = grades(rows, seq, seq)
  if (standingAt?.ref !== all) {
    const stands = new Set(standing(rows, seq, seq).map((g) => g.id)), of = (g: (typeof all)[number]) => (stands.has(g.id) ? { counted: true } : { counted: false, why: g.refused ?? "replaced" })
    standingAt = { ref: all, why: new Map(all.map((g) => [g.id, of(g)])), lapses: new Map(all.filter((g) => g.by === LAPSE).map((g) => [g.judged, of(g)])) }
  }
  const { why: m, lapses } = standingAt
  if (!out.some((r) => r.shape === OUTCOME || lapses.has(r.id))) return out
  return out.map((r) => { const l = lapses.get(r.id); return l !== undefined ? { ...r, lapsed: { at: r.at, standing: l } } : r.shape !== OUTCOME ? r : { ...r, standing: m.get(r.id) ?? { counted: false, why: "not_a_grader" } } })
}
const withUse = (out: Row[]): Row[] => {
  if (!out.some((r) => r.shape === ACTIVITY_TEMPLATE)) return out
  const stats = allTemplateOwnStats(rows, seq, seq)
  return out.map((r) => r.shape === ACTIVITY_TEMPLATE ? ({ ...r, own_stats: stats.get(r.id) ?? { n: 0, alpha: 1, beta: 1, rate: 0.5 } } as Row) : r)
}
const BY = ["shape", "ids", "call_ids", "refs_to", "where", "limit"] as const, ONLY_BESIDE = ["after_seq", "has", "latest_by"] as const
const TYPES: Record<string, (v: unknown) => boolean> = {
  shape: (v) => typeof v === "string", refs_to: (v) => typeof v === "string", latest_by: (v) => typeof v === "string", has: (v) => typeof v === "string",
  ids: (v) => Array.isArray(v) && v.every((x) => typeof x === "string"), call_ids: (v) => Array.isArray(v) && v.every((x) => typeof x === "string"), where: (v) => typeof v === "object" && v !== null && !Array.isArray(v),
  after_seq: (v) => typeof v === "number" && Number.isFinite(v), limit: (v) => Number.isInteger(v) && (v as number) > 0,
}
const episodesRead = (q: Query): boolean => q.head !== true && !(typeof q.root === "string" && q.calls === "all") && typeof q.call_id !== "string" && q.episode !== undefined && !Array.isArray(q.calls) && q.roots === "all"
const isOmit = (v: unknown): boolean => typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((fs) => Array.isArray(fs) && fs.every((f) => typeof f === "string"))
export const unnarrowed = (q: Query): string | undefined => {
  const bad = Object.keys(TYPES).filter((k) => (q as Record<string, unknown>)[k] !== undefined && !TYPES[k]((q as Record<string, unknown>)[k]))
  if (bad.length > 0) return `record_read ${bad.map((k) => k === "limit" ? "limit must be a whole number above 0" : `${k} is not ${k === "ids" || k === "call_ids" ? "a list of ids" : k === "where" ? "an object" : k === "after_seq" ? "a number" : "a string"}`).join("; ")}`
  if (q.omit !== undefined && episodesRead(q) && !isOmit(q.omit)) return "record_read omit is not an object of shape to a list of field names"
  if (q.head === true || q.call_id !== undefined || q.episode !== undefined || (q.root !== undefined && q.calls === "all")) return undefined
  return BY.some((k) => q[k] !== undefined && !(k === "where" && Object.keys(q.where ?? {}).length === 0)) ? undefined : `record_read names nothing to narrow by: give one of ${BY.join(", ")} (${ONLY_BESIDE.join(", ")} narrow only beside one of them)`
}
export const serveRead = (q: Query): Row[] | Call[] | ReturnType<typeof episodes> | { at_seq: number } => {
  if (q.head === true) return { at_seq: lastSeq() }
  if (typeof q.root === "string" && q.calls === "all") return rootCalls(q.root, q.output !== false)
  // The walk's transport stamps call_id on every impulse; a query that narrows by shape/limit/ids/refs_to/where
  // is querying WAL rows, not reading one call by id. Only when no narrowing is given does call_id read one call.
  if (typeof q.call_id === "string" && !BY.some((k) => q[k] !== undefined && !(k === "where" && Object.keys(q.where ?? {}).length === 0))) return oneCall(q.call_id)
  if (q.episode !== undefined && Array.isArray(q.calls)) return walkCalls(q.episode, q.calls)
  if (q.episode !== undefined) {
    if (q.roots !== "all") return projected(withStanding(episode(q.episode)))
    const all = episodes(q.episode, q.arm === "beside"), thin = omitting(q.omit, q.episode), after = typeof q.after_seq === "number" ? q.after_seq : undefined
    if (after !== undefined) return { at_seq: lastSeq(), shared: thin(projected(withStanding(all.shared))), roots: all.roots.map((x) => { const sendFull = after <= 0 || x.root.seq > after; return { ...x, delta: !sendFull, rows: thin(projected(withStanding(sendFull ? x.rows : x.rows.filter((r) => r.seq > after)))) } }) }
    return { shared: thin(projected(withStanding(all.shared))), roots: all.roots.map((x) => ({ ...x, rows: thin(projected(withStanding(x.rows))) })) }
  }
  if (q.shape === PERSON_WAIT) { const w = openPersonWaits(rows); return q.limit === undefined ? w : w.slice(-q.limit) }
  if (q.shape === STABILITY) { const st = computeStability(rows); return st === undefined ? [] : [st] }
  if (q.shape === ASK_STATE) {
    const holds = (got: unknown, v: unknown) => (typeof v === "string" && v !== "" && typeof got === "string" && got === v) || (typeof v === "number" && typeof got === "number" && got === v)
    const states = openAskStates().filter((r) => Object.entries(q.where ?? {}).every(([k, v]) => holds(r[k], v)))
    return q.limit === undefined ? states : states.slice(-q.limit)
  }
  const matched = read(q, undefined, q.latest_by === undefined ? q.limit : undefined), kept = q.limit === undefined || q.latest_by === undefined ? matched : matched.slice(-q.limit)
  return withStanding(q.stored === true ? kept : withUse(factsOn(kept)))
}
