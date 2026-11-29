// SPDX-License-Identifier: MIT
import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Row } from "../src/store"
import { computeStability, foldFrom, gapClosures, gapClosuresScan, gapObservations, tally, fresh } from "../src/fold"
import { topologyExpansionGapsOf } from "../src/self-check"
import { fake, freePort, healthy, run, until } from "./harness"

const T = mkdtempSync(join(tmpdir(), "wave11-rec-"))
afterAll(() => rmSync(T, { recursive: true, force: true }))

let seq = 0
const row = (shape: string, role: string, rest: Record<string, unknown> = {}, tOffsetMs = 0): Row => {
  seq += 1
  return {
    shape,
    id: `${shape}-${seq}`,
    seq,
    t: new Date(Date.now() + tOffsetMs).toISOString(),
    writer: role === "owner" ? "owner" : role === "detector" ? "pull-sync" : "walk-vessel",
    role,
    input_refs: [],
    ...rest,
  } as unknown as Row
}

describe("Wave 11D: w_use_win, gapObservations, verdict calibration, stability, and transport exclusion", () => {
  test("[MUST-FAIL] w_use_win: 0 zeroes out r=1 use-win posterior inflation while keeping r=0 unused debits", () => {
    seq = 0
    const credits = row("credits", "owner", {
      target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 12, w_check: 0.5, promise_window: 3, w_use_win: 0,
    })
    const otherSchema = row("shape_schema", "owner", { target: "other", inputs: ["answer"] })
    const gap = row("gap", "detector", { gap_id: "g-use", status: "open" })
    const s1 = row("selection", "walk", { arm: "treated", root: gap.id, a: "produce/answer/ch1", cell: "produce/answer|asker:detector,age:0", input_refs: [gap.id] })
    const ans = row("answer", "described", { selection_ref: s1.id, root: gap.id, input_refs: [gap.id], text: "used" })
    const sConsumed = row("selection", "walk", { arm: "treated", root: gap.id, a: "produce/other/ch1", cell: "produce/other|asker:detector,age:0", input_refs: [ans.id] })
    const otherOut = row("other", "described", { selection_ref: sConsumed.id, root: gap.id, input_refs: [ans.id] })
    const sUnused = row("selection", "walk", { arm: "treated", root: gap.id, a: "produce/unused_mv/ch1", cell: "produce/unused_mv|asker:detector,age:0", input_refs: [gap.id] })
    const uRow = row("hint_x", "described", { selection_ref: sUnused.id, root: gap.id, input_refs: [gap.id] })
    const f1 = row("selection", "walk", { arm: "treated", root: gap.id, a: "wait-for", cell: "wait-for|1", frontier: { id: uRow.id }, calls: ["fs_read"] })
    const f2 = row("selection", "walk", { arm: "treated", root: gap.id, a: "wait-for", cell: "wait-for|2" })
    const f3 = row("selection", "walk", { arm: "treated", root: gap.id, a: "wait-for", cell: "wait-for|3" })
    const all = [credits, otherSchema, gap, s1, ans, sConsumed, otherOut, sUnused, uRow, f1, f2, f3]
    const [pWin] = foldFrom(all, [String(s1.cell)], seq, seq)
    const [pUnused] = foldFrom(all, [String(sUnused.cell)], seq, seq)
    // w_use_win: 0 suppresses r=1 win on s1.cell (alpha stays 1), while unused sUnused is still debited (beta = 1.5).
    expect(pWin.alpha).toBe(1)
    expect(pUnused.beta).toBe(1.5)
  })

  test("[MUST-FAIL] counterfactual gapObservations originates w_close credit, calibrates land_verdict, debits B4 repeats, and populates tally", () => {
    seq = 0
    const credits = row("credits", "owner", {
      target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 12, w_check: 0.5, promise_window: 3, w_use_win: 0,
    })
    const gap = row("gap", "detector", { gap_id: "g-obs", status: "open", repo: "demo" })
    const sEdit = row("selection", "walk", { arm: "treated", root: gap.id, a: "call/fs_edit", cell: "call/fs_edit|asker:detector,age:0", input_refs: [gap.id] })
    const sVerdict = row("selection", "walk", { arm: "treated", root: gap.id, a: "produce/land_verdict/gap/ch1", cell: "produce/land_verdict|asker:detector,age:0", input_refs: [gap.id] })
    const lv = row("land_verdict", "described", { selection_ref: sVerdict.id, root: gap.id, tree: "t".repeat(40), r: 1, input_refs: [gap.id] })
    const sLand = row("selection", "walk", { arm: "treated", root: gap.id, a: "call/git_land", cell: "call/git_land|asker:detector,age:0", input_refs: [gap.id] })
    const hLandS = row("hop", "walk", { phase: "started", kind: "call", call_id: "c-land-1", pointer_type: "git_land", selection_ref: sLand.id })
    const hLandE = row("hop", "walk", {
      phase: "ended", kind: "call", call_id: "c-land-1", selection_ref: sLand.id,
      output: { shape: "gitLand", repo: "demo", head: "c".repeat(40), tree: "t".repeat(40), call_id: "c-land-1" },
    })
    const makeRecheck = (n: number) => {
      const sel = row("selection", "walk", { arm: "treated", root: gap.id, a: "call/gap_recheck", cell: "call/gap_recheck|asker:detector,age:0", input_refs: [gap.id] })
      const hs = row("hop", "walk", { phase: "started", kind: "call", call_id: `c-rc-${n}`, pointer_type: "gap_recheck", selection_ref: sel.id })
      const he = row("hop", "walk", {
        phase: "ended", kind: "call", call_id: `c-rc-${n}`, selection_ref: sel.id,
        output: {
          shape: "gapObservation", gap_id: "g-obs", repo: "demo", call_id: `c-rc-${n}`, land_call_id: "c-land-1",
          base: "b".repeat(40), commit: "c".repeat(40),
          on_branch: true, range_is_walks: true, before: "failed", after: "passed", check_files_untouched: true, named: ["x"],
        },
      })
      return [sel, hs, he]
    }
    const r1 = makeRecheck(1)
    const r2 = makeRecheck(2)
    const r3 = makeRecheck(3)
    const all = [credits, gap, sEdit, sVerdict, lv, sLand, hLandS, hLandE, ...r1, ...r2, ...r3]

    const obs = gapObservations(all, seq, seq)
    expect(obs.filter((g) => g.by === "detector" && g.ok && g.r === 1).length).toBe(1)
    expect(obs.filter((g) => g.by === "recheck" && g.r === 0).length).toBe(2)
    expect(fresh.gapObservations(all, seq, seq).length).toBe(obs.length)

    const [pEdit, pLand, pVerdict, pRecheck] = foldFrom(all, [String(sEdit.cell), String(sLand.cell), String(sVerdict.cell), String(r1[0].cell)], seq, seq)
    expect(pEdit.alpha).toBe(2) // 1 + 1.0 * w_close
    expect(pLand.alpha).toBe(2) // 1 + 1.0 * w_close
    expect(pVerdict.alpha).toBe(1.5) // 1 + 0.5 calibrated r=1 land_verdict (graders excluded from maker chain)
    expect(pRecheck.alpha).toBe(2) // credited on first recheck
    expect(pRecheck.beta).toBe(3) // 1 + 2 repeat debits (r2, r3)

    const tl = tally(all, seq, seq)
    expect(tl.counted.detector).toBe(1)
    expect(tl.written.detector).toBe(1)

    // Wrong r=1 land_verdict when gap_recheck sees after: "failed" must debit sVerdict (beta = 1.5).
    const gFail = row("gap", "detector", { gap_id: "g-fail-obs", status: "open", repo: "demo" })
    const svBad = row("selection", "walk", { arm: "treated", root: gFail.id, a: "produce/land_verdict/gap/ch1", cell: "produce/land_verdict|wrong", input_refs: [gFail.id] })
    const lvBad = row("land_verdict", "described", { selection_ref: svBad.id, root: gFail.id, tree: "z".repeat(40), r: 1, input_refs: [gFail.id] })
    const sLandBad = row("selection", "walk", { arm: "treated", root: gFail.id, a: "call/git_land", cell: "call/git_land|wrong", input_refs: [gFail.id] })
    const hLandBadS = row("hop", "walk", { phase: "started", kind: "call", call_id: "c-land-bad", pointer_type: "git_land", selection_ref: sLandBad.id })
    const hLandBadE = row("hop", "walk", { phase: "ended", kind: "call", call_id: "c-land-bad", selection_ref: sLandBad.id, output: { shape: "gitLand", repo: "demo", head: "d".repeat(40), tree: "z".repeat(40), call_id: "c-land-bad" } })
    const sRcBad = row("selection", "walk", { arm: "treated", root: gFail.id, a: "call/gap_recheck", cell: "call/gap_recheck|wrong", input_refs: [gFail.id] })
    const hRcBadS = row("hop", "walk", { phase: "started", kind: "call", call_id: "c-rc-bad", pointer_type: "gap_recheck", selection_ref: sRcBad.id })
    const hRcBadE = row("hop", "walk", {
      phase: "ended", kind: "call", call_id: "c-rc-bad", selection_ref: sRcBad.id,
      output: { shape: "gapObservation", gap_id: "g-fail-obs", repo: "demo", call_id: "c-rc-bad", land_call_id: "c-land-bad", base: "b".repeat(40), commit: "d".repeat(40), on_branch: true, range_is_walks: true, before: "failed", after: "failed", check_files_untouched: true, named: ["x"] },
    })
    const allBad = [credits, gFail, svBad, lvBad, sLandBad, hLandBadS, hLandBadE, sRcBad, hRcBadS, hRcBadE]
    const [pBadVerdict] = foldFrom(allBad, [String(svBad.cell)], seq, seq)
    expect(pBadVerdict.beta).toBe(1.5)
    expect(gapObservations(allBad, seq, seq).some((g) => g.ok && g.r === 0 && g.by === "detector")).toBe(true)

    // Gap verified by gap_recheck while open and later closed by detector earns w_close ONCE (not 2 * w_close).
    const gOnce = row("gap", "detector", { gap_id: "g-once", status: "open", repo: "demo" })
    const sOnceEdit = row("selection", "walk", { arm: "treated", root: gOnce.id, a: "call/fs_edit", cell: "call/fs_edit|once", input_refs: [gOnce.id] })
    const sOnceLand = row("selection", "walk", { arm: "treated", root: gOnce.id, a: "call/git_land", cell: "call/git_land|once", input_refs: [gOnce.id] })
    const hOnceLandS = row("hop", "walk", { phase: "started", kind: "call", call_id: "c-once-land", pointer_type: "git_land", selection_ref: sOnceLand.id })
    const hOnceLandE = row("hop", "walk", {
      phase: "ended", kind: "call", call_id: "c-once-land", selection_ref: sOnceLand.id,
      output: { shape: "gitLand", repo: "demo", head: "e".repeat(40), tree: "u".repeat(40), call_id: "c-once-land" },
    })
    const sOnceRc = row("selection", "walk", { arm: "treated", root: gOnce.id, a: "call/gap_recheck", cell: "call/gap_recheck|once", input_refs: [gOnce.id] })
    const hOnceRcS = row("hop", "walk", { phase: "started", kind: "call", call_id: "c-once-rc", pointer_type: "gap_recheck", selection_ref: sOnceRc.id })
    const hOnceRcE = row("hop", "walk", {
      phase: "ended", kind: "call", call_id: "c-once-rc", selection_ref: sOnceRc.id,
      output: { shape: "gapObservation", gap_id: "g-once", repo: "demo", call_id: "c-once-rc", land_call_id: "c-once-land", base: "b".repeat(40), commit: "e".repeat(40), on_branch: true, range_is_walks: true, before: "failed", after: "passed", check_files_untouched: true, named: ["x"] },
    })
    const gOnceClosed = row("gap", "detector", { gap_id: "g-once", status: "closed", repo: "demo" })
    const gapRule = row("credits", "owner", { target: "gap", by_call: "git_land" })
    const onceAll = [gapRule, credits, gOnce, sOnceEdit, sOnceLand, hOnceLandS, hOnceLandE, sOnceRc, hOnceRcS, hOnceRcE, gOnceClosed]
    expect(gapClosures(onceAll, seq, seq).length).toBe(gapClosuresScan(onceAll, seq, seq).length)
    const [pOnceEdit] = foldFrom(onceAll, [String(sOnceEdit.cell)], seq, seq)
    expect(pOnceEdit.alpha).toBe(2) // 1 + 1*w_close, NOT 3 (2*w_close)

    // Transient not_runnable gap_recheck does NOT poison seenPair or debit valid retry.
    const gRetry = row("gap", "detector", { gap_id: "g-retry", status: "open", repo: "demo" })
    const sRtEdit = row("selection", "walk", { arm: "treated", root: gRetry.id, a: "call/fs_edit", cell: "call/fs_edit|retry", input_refs: [gRetry.id] })
    const sRtLand = row("selection", "walk", { arm: "treated", root: gRetry.id, a: "call/git_land", cell: "call/git_land|retry", input_refs: [gRetry.id] })
    const hRtLandS = row("hop", "walk", { phase: "started", kind: "call", call_id: "c-rt-land", pointer_type: "git_land", selection_ref: sRtLand.id })
    const hRtLandE = row("hop", "walk", {
      phase: "ended", kind: "call", call_id: "c-rt-land", selection_ref: sRtLand.id,
      output: { shape: "gitLand", repo: "demo", head: "f".repeat(40), tree: "v".repeat(40), call_id: "c-rt-land" },
    })
    const sRt1 = row("selection", "walk", { arm: "treated", root: gRetry.id, a: "call/gap_recheck", cell: "call/gap_recheck|retry", input_refs: [gRetry.id] })
    const hRt1S = row("hop", "walk", { phase: "started", kind: "call", call_id: "c-rt-1", pointer_type: "gap_recheck", selection_ref: sRt1.id })
    const hRt1E = row("hop", "walk", {
      phase: "ended", kind: "call", call_id: "c-rt-1", selection_ref: sRt1.id,
      output: { shape: "gapObservation", gap_id: "g-retry", repo: "demo", call_id: "c-rt-1", land_call_id: "c-rt-land", base: "b".repeat(40), commit: "f".repeat(40), on_branch: true, range_is_walks: true, before: "failed", after: "not_runnable", check_files_untouched: true, named: ["x"] },
    })
    const sRt2 = row("selection", "walk", { arm: "treated", root: gRetry.id, a: "call/gap_recheck", cell: "call/gap_recheck|retry", input_refs: [gRetry.id] })
    const hRt2S = row("hop", "walk", { phase: "started", kind: "call", call_id: "c-rt-2", pointer_type: "gap_recheck", selection_ref: sRt2.id })
    const hRt2E = row("hop", "walk", {
      phase: "ended", kind: "call", call_id: "c-rt-2", selection_ref: sRt2.id,
      output: { shape: "gapObservation", gap_id: "g-retry", repo: "demo", call_id: "c-rt-2", land_call_id: "c-rt-land", base: "b".repeat(40), commit: "f".repeat(40), on_branch: true, range_is_walks: true, before: "failed", after: "passed", check_files_untouched: true, named: ["x"] },
    })
    const rtAll = [credits, gRetry, sRtEdit, sRtLand, hRtLandS, hRtLandE, sRt1, hRt1S, hRt1E, sRt2, hRt2S, hRt2E]
    const [pRtEdit, pRtRc] = foldFrom(rtAll, [String(sRtEdit.cell), String(sRt2.cell)], seq, seq)
    expect(pRtEdit.alpha).toBe(2)
    expect(pRtRc.alpha).toBe(2)
    expect(pRtRc.beta).toBe(1)

    // w_check: 0 with w_use_win: 0.25 must keep 0.25 win weight (not collapse 0 * 0.25 = 0).
    const cZeroCheck = row("credits", "owner", {
      target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 12, w_check: 0, promise_window: 3, w_use_win: 0.25,
    })
    const oSch = row("shape_schema", "owner", { target: "other", inputs: ["answer"] })
    const gZ = row("gap", "detector", { gap_id: "g-zw", status: "open" })
    const sz1 = row("selection", "walk", { arm: "treated", root: gZ.id, a: "produce/answer/ch1", cell: "produce/answer|zw", input_refs: [gZ.id] })
    const az = row("answer", "described", { selection_ref: sz1.id, root: gZ.id, input_refs: [gZ.id] })
    const sz2 = row("selection", "walk", { arm: "treated", root: gZ.id, a: "produce/other/ch1", cell: "produce/other|zw", input_refs: [az.id] })
    const oz = row("other", "described", { selection_ref: sz2.id, root: gZ.id, input_refs: [az.id] })
    const [pZw] = foldFrom([cZeroCheck, oSch, gZ, sz1, az, sz2, oz], [String(sz1.cell)], seq, seq)
    expect(pZw.alpha).toBe(1.25)
  })

  test("[MUST-FAIL] computeStability counts depth>=1 travelling credit into cells_reached and excludes self-cell/lapses", () => {
    seq = 0
    const stRule = row("credits", "owner", { target: "stability", window_s: 3600 }, -1000)
    const credits = row("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 12 }, -1000)
    const ask = row("world_changed", "person", { what: "do x" }, -500)
    const s1 = row("selection", "walk", { arm: "treated", root: ask.id, a: "produce/draft/ch1", cell: "produce/draft|p", input_refs: [ask.id] }, -400)
    const draft = row("draft", "described", { selection_ref: s1.id, root: ask.id, input_refs: [ask.id] }, -350)
    const s2 = row("selection", "walk", { arm: "treated", root: ask.id, a: "produce/answer/ch1", cell: "produce/answer|p", input_refs: [draft.id] }, -300)
    const ans = row("answer", "described", { selection_ref: s2.id, root: ask.id, input_refs: [draft.id], uses: [draft.id] }, -250)
    const s2Schema = row("shape_schema", "owner", { target: "answer", inputs: ["draft"] }, -1000)
    const verdict = row("outcome", "person", { r: 1, root: ask.id, input_refs: [ans.id] }, -100)
    const all = [stRule, credits, s2Schema, ask, s1, draft, s2, ans, verdict]
    const st = computeStability(all, Date.now())
    expect(st).toBeDefined()
    expect(st!.cells_new).toBe(2)
    // Only s1 ("produce/draft|p") received travelling credit at depth >= 1; s2 is depth 0 (judged cell).
    expect(st!.cells_reached).toBe(1)
    expect(st!.keeps_up).toBe(false)

    // gapObservation with an old gap row (opened outside window_s) whose gap_recheck hop landed inside window_s
    // must count upstream sEdit.cell while excluding depth-0 landSel.cell and origin sRecheck.cell.
    const nowMs = Date.now()
    const gOld = row("gap", "detector", { gap_id: "g-old-win", status: "open", repo: "demo" }, -7_200_000)
    const sOldEdit = row("selection", "walk", { arm: "treated", root: gOld.id, a: "call/fs_edit", cell: "call/fs_edit|old", input_refs: [gOld.id] }, -3_000_000)
    const sOldLand = row("selection", "walk", { arm: "treated", root: gOld.id, a: "call/git_land", cell: "call/git_land|old", input_refs: [gOld.id] }, -2_000_000)
    const hOldLandS = row("hop", "walk", { phase: "started", kind: "call", call_id: "c-old-land", pointer_type: "git_land", selection_ref: sOldLand.id }, -2_000_000)
    const hOldLandE = row("hop", "walk", {
      phase: "ended", kind: "call", call_id: "c-old-land", selection_ref: sOldLand.id,
      output: { shape: "gitLand", repo: "demo", head: "h".repeat(40), tree: "t".repeat(40), call_id: "c-old-land" },
    }, -2_000_000)
    const sOldRc = row("selection", "walk", { arm: "treated", root: gOld.id, a: "call/gap_recheck", cell: "call/gap_recheck|old", input_refs: [gOld.id] }, -60_000)
    const hOldRcS = row("hop", "walk", { phase: "started", kind: "call", call_id: "c-old-rc", pointer_type: "gap_recheck", selection_ref: sOldRc.id }, -60_000)
    const hOldRcE = row("hop", "walk", {
      phase: "ended", kind: "call", call_id: "c-old-rc", selection_ref: sOldRc.id,
      output: { shape: "gapObservation", gap_id: "g-old-win", repo: "demo", call_id: "c-old-rc", land_call_id: "c-old-land", base: "b".repeat(40), commit: "h".repeat(40), on_branch: true, range_is_walks: true, before: "failed", after: "passed", check_files_untouched: true, named: ["x"] },
    }, -60_000)
    const stOldGap = computeStability([stRule, credits, gOld, sOldEdit, sOldLand, hOldLandS, hOldLandE, sOldRc, hOldRcS, hOldRcE], nowMs)
    expect(stOldGap).toBeDefined()
    expect(stOldGap!.cells_reached).toBe(1) // sOldEdit only; sOldLand (depth-0 judged) and sOldRc (origin) excluded
  })

  test("[MUST-FAIL] topologyExpansionGapsOf excludes channel transport shapes (llm_completion) from unserved shape demand", () => {
    seq = 0
    const ch = row("channel", "owner", { calls: [{ pointer: { type: "llm_completion", model: "google/gemini-3.8-flash" } }] })
    const g1 = row("world_changed", "person", { what: "a" })
    const g2 = row("world_changed", "person", { what: "b" })
    const g3 = row("world_changed", "person", { what: "c" })
    const f1 = row("failure", "walk", { root: g1.id, unserved: "llm_completion" })
    const f2 = row("failure", "walk", { root: g2.id, unserved: "llm_completion" })
    const f3 = row("failure", "walk", { root: g3.id, unserved: "llm_completion" })
    const d1 = row("failure", "walk", { root: g1.id, unserved: "custom_missing_shape" })
    const d2 = row("failure", "walk", { root: g2.id, unserved: "custom_missing_shape" })
    const d3 = row("failure", "walk", { root: g3.id, unserved: "custom_missing_shape" })
    const gaps = topologyExpansionGapsOf([ch, g1, g2, g3, f1, f2, f3, d1, d2, d3], undefined, 0)
    expect(gaps.some((g) => String(g.gap_id).includes("llm_completion"))).toBe(false)
    expect(gaps.some((g) => g.gap_id === "topology-expansion:shape:custom_missing_shape")).toBe(true)
  })

  test("[MUST-FAIL] records HTTP server enforces authorship guards on stability (all callers) and gapObservation/hop/selection/failure (non-self)", async () => {
    const dir = mkdtempSync(join(T, "srv-"))
    const port = freePort()
    const nodeKey = "node-key-w11"
    const personKey = "person-key-w11"
    const discovery = fake((path) => {
      if (path === "/heartbeat") return Response.json({ nextHeartbeatMs: 600000 })
      return Response.json({ ok: true })
    })
    const identity = fake((_path, body) => {
      const p = body?.impulse?.pointer ?? {}
      if (p.type === "apiKey") {
        if (p.apiKey === nodeKey) return Response.json({ success: true, data: { authenticated: true, keyId: "kid-node", orgId: "org1" } })
        if (p.apiKey === personKey) return Response.json({ success: true, data: { authenticated: true, keyId: "kid-person", orgId: "org1", ownerKind: "person", userId: "u1" } })
      }
      return Response.json({ success: false }, { status: 401 })
    })
    const vessel = run("src/index.ts", {
      RECORDS_VESSEL_ID: "records-w11-test",
      RECORDS_PORT: String(port),
      DISCOVERY_URL: discovery.url,
      RECORDS_ENDPOINT: `http://127.0.0.1:${port}`,
      RECORDS_DATA_DIR: dir,
      IDENTITY_VESSEL_URL: identity.url,
      METABOB_API_KEY: nodeKey,
    })
    try {
      await healthy(port)
      await until(() => discovery.seen.some((s) => s.path === "/register"), "/register")
      const post = (key: string, pointer: Record<string, unknown>) =>
        fetch(`http://127.0.0.1:${port}/v2/impulses/resolve`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `ApiKey ${key}` },
          body: JSON.stringify({ impulse: { pointer } }),
        })
      const rStNode = await post(nodeKey, { type: "record_write", writer: "records", role: "records", row: { shape: "stability", keeps_up: true } })
      expect(rStNode.status).toBe(400)
      const rObsDesc = await post(nodeKey, { type: "record_write", writer: "walk", role: "described", row: { shape: "gapObservation" } })
      expect(rObsDesc.status).toBe(403)
      const rHopPerson = await post(personKey, { type: "record_write", row: { shape: "hop" } })
      expect(rHopPerson.status).toBe(403)
      const rSelPerson = await post(personKey, { type: "record_write", row: { shape: "selection" } })
      expect(rSelPerson.status).toBe(403)
      const rObsPerson = await post(personKey, { type: "record_write", row: { shape: "gapObservation" } })
      expect(rObsPerson.status).toBe(403)
      const rFailPerson = await post(personKey, { type: "record_write", row: { shape: "failure" } })
      expect(rFailPerson.status).toBe(403)

      // Failed gap_recheck (after: "failed") must NOT verify-close the episode in episodes("walk") / shared templates.
      const wr = async (role: string, rowBody: Record<string, unknown>) => {
        const res = await post(nodeKey, { type: "record_write", writer: role === "owner" ? "owner" : role === "detector" ? "pull-sync" : "walk-vessel", role, row: rowBody })
        expect(res.status).toBe(200)
        return await res.json() as Record<string, any>
      }
      await wr("owner", { shape: "credits", target: "gap", by_call: "git_land", input_refs: [] })
      await wr("owner", { shape: "credits", target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 12, input_refs: [] })
      const gf = await wr("detector", { shape: "gap", gap_id: "g-http-fail-ep", status: "open", repo: "demo", input_refs: [] })
      const sCommit = await wr("walk", { shape: "selection", arm: "treated", root: gf.id, a: "call/git_commit", cell: "call/git_commit|h", input_refs: [gf.id] })
      await wr("walk", { shape: "hop", phase: "started", kind: "call", call_id: "c-http-cm", pointer_type: "git_commit", selection_ref: sCommit.id, input_refs: [sCommit.id] })
      await wr("walk", { shape: "hop", phase: "ended", kind: "call", call_id: "c-http-cm", selection_ref: sCommit.id, output: { ok: true }, input_refs: [sCommit.id] })
      const sLand = await wr("walk", { shape: "selection", arm: "treated", root: gf.id, a: "call/git_land", cell: "call/git_land|h", input_refs: [gf.id] })
      await wr("walk", { shape: "hop", phase: "started", kind: "call", call_id: "c-http-land", pointer_type: "git_land", selection_ref: sLand.id, input_refs: [sLand.id] })
      await wr("walk", { shape: "hop", phase: "ended", kind: "call", call_id: "c-http-land", selection_ref: sLand.id, output: { shape: "gitLand", repo: "demo", head: "a".repeat(40), tree: "b".repeat(40), call_id: "c-http-land" }, input_refs: [sLand.id] })
      const sRc = await wr("walk", { shape: "selection", arm: "treated", root: gf.id, a: "call/gap_recheck", cell: "call/gap_recheck|h", input_refs: [gf.id] })
      await wr("walk", { shape: "hop", phase: "started", kind: "call", call_id: "c-http-rc", pointer_type: "gap_recheck", selection_ref: sRc.id, input_refs: [sRc.id] })
      await wr("walk", { shape: "hop", phase: "ended", kind: "call", call_id: "c-http-rc", selection_ref: sRc.id, output: { shape: "gapObservation", gap_id: "g-http-fail-ep", repo: "demo", call_id: "c-http-rc", land_call_id: "c-http-land", base: "b".repeat(40), commit: "a".repeat(40), on_branch: true, range_is_walks: true, before: "failed", after: "failed", check_files_untouched: true, named: ["x"] }, input_refs: [sRc.id] })
      const sExt = await wr("walk", { shape: "selection", arm: "treated", root: gf.id, a: "produce/activity_template/ch1", cell: "produce/activity_template|h", input_refs: [gf.id] })
      const tplBad = await wr("described", { shape: "activity_template", selection_ref: sExt.id, root: gf.id, sig: { in: ["gap"], out: ["gitCommitResult"] }, calls: [{ shape: "git_commit", pointer: { cwd: "{{ sig.in[0].repo }}", message: "x" } }], input_refs: [gf.id] })
      await wr("detector", { shape: "gap", gap_id: "g-http-fail-ep", status: "closed", repo: "demo", closed_reason: "manual", input_refs: [] })

      const epRes = await post(nodeKey, { type: "record_read", episode: "walk-vessel", roots: "all" })
      expect(epRes.status).toBe(200)
      const epBody = await epRes.json() as { shared: Array<{ id: string }>; roots: Array<{ root: { id: string } }> }
      expect(epBody.shared.some((r) => r.id === tplBad.id)).toBe(false)
      expect(epBody.roots.some((e) => e.root.id === gf.id)).toBe(false)
    } finally {
      vessel.kill()
      discovery.stop()
      identity.stop()
    }
  })
})
