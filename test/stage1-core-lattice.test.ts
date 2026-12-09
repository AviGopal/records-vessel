// SPDX-License-Identifier: MIT
import { describe, expect, test } from "bun:test"
import { foldFrom, landGrades, liveOf, reached, verifySelections, indexOf } from "../src/fold"
import type { Row } from "../src/store"

let seq = 0
const mk = (shape: string, role: string, extra: Record<string, unknown> = {}): Row =>
  ({ shape, role, writer: role, id: `${shape}-${++seq}`, seq, t: new Date(1_700_000_000_000 + seq * 1000).toISOString(), input_refs: [], ...extra }) as Row

describe("Stage 1 core lattice invariants in records-vessel", () => {
  test("[MUST-FAIL] @vessel backoff and spread contamination guard (SUBSTRATE_AS_MDP §4.2)", () => {
    seq = 0
    const rows: Row[] = [mk("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.9, depth: 8 })]
    const ask = mk("z_ask", "person", { payload: "p" }); rows.push(ask)
    // spoke-good: 6 wins via detector verdict on its output
    for (let i = 0; i < 6; i++) {
      const s = mk("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_op@spoke-good", cell: "call/z_op@spoke-good|asker:person" })
      const out = mk("z_res", "walk", { selection_ref: s.id, call_id: `cg-${i}`, ok: true, tree: `tg-${i}`, input_refs: [ask.id] })
      const v = mk("z_verdict", "person", { r: 1, tree: `tg-${i}`, input_refs: [ask.id, out.id] })
      rows.push(s, out, v)
    }
    // spoke-noisy: 6 losses via request-blamed failures
    for (let i = 0; i < 6; i++) {
      const s = mk("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_op@spoke-noisy", cell: "call/z_op@spoke-noisy|asker:person" })
      const f = mk("failure", "walk", { selection_ref: s.id, status: 422, blames: "request" })
      rows.push(s, f)
    }
    // Same vessel new context inherits from @vessel level
    const [sameVessel] = foldFrom(rows, ["call/z_op@spoke-good|asker:person,z_ctx"], 1e9, 1e9)
    expect(sameVessel!.from).toBe("vessel")
    expect(sameVessel!.alpha).toBeGreaterThan(5)
    // Brand-new replica spoke-backup sees spread = 1.0 > 0.4 across spoke-good & spoke-noisy -> must NOT inherit poisoned move/asker average
    const [newReplica] = foldFrom(rows, ["call/z_op@spoke-backup|asker:person"], 1e9, 1e9)
    expect(newReplica!.from).toBe("none")
    expect(newReplica!.alpha).toBe(1)
    expect(newReplica!.beta).toBe(1)
  })

  test("[MUST-FAIL] observer calibration exposes observer:<shape>|<actor>@<vessel> and down-weights noisy observer", () => {
    seq = 0
    const rows: Row[] = [mk("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.9, depth: 8 })]
    const ask = mk("z_ask", "person", { q: 1 }); rows.push(ask)
    // 4 items where detector says r=0, noisy observer says r=1, good observer says r=0
    for (let i = 0; i < 4; i++) {
      const s = mk("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_op", cell: `call/z_op|i${i}` })
      const out = mk("z_out", "walk", { selection_ref: s.id, tree: `t${i}`, input_refs: [ask.id] })
      const det = mk("z_sensor", "detector", { r: 0, input_refs: [out.id] })
      const pGood = mk("z_judge", "person", { r: 0, user_id: "u_good", vessel_id: "surf-1", tree: `t${i}`, input_refs: [ask.id, out.id] })
      const pBad = mk("z_judge", "person", { r: 1, user_id: "u_noisy", vessel_id: "surf-2", tree: `t${i}`, input_refs: [ask.id, out.id] })
      rows.push(s, out, det, pGood, pBad)
    }
    const [calGood, calBad] = foldFrom(rows, ["observer:z_judge|u_good@surf-1", "observer:z_judge|u_noisy@surf-2"], 1e9, 1e9)
    expect(calGood!.alpha).toBe(5)
    expect(calGood!.beta).toBe(1)
    expect(calBad!.alpha).toBe(1)
    expect(calBad!.beta).toBe(5)
    // On a new item judged ONLY by u_noisy (r=1), its weight is down-weighted to 2*(1+0)/(2+4) = 1/3
    const sNew = mk("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_fresh", cell: "call/z_fresh|fresh" })
    const outNew = mk("z_out", "walk", { selection_ref: sNew.id, tree: "t_fresh", input_refs: [ask.id] })
    const pBadNew = mk("z_judge", "person", { r: 1, user_id: "u_noisy", vessel_id: "surf-2", tree: "t_fresh", input_refs: [ask.id, outNew.id] })
    rows.push(sNew, outNew, pBadNew)
    const [pFresh] = foldFrom(rows, ["call/z_fresh|fresh"], 1e9, 1e9)
    expect(pFresh!.alpha).toBeCloseTo(1 + 2 / 6, 6)
  })

  test("[MUST-FAIL] Law 1 pure outcome fold: unsettled outputs keep prior (alpha=1, beta=1) with zero mid-episode proxy farming or same-shape superseding debit", () => {
    seq = 0
    const rows: Row[] = [mk("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, w_check: 0.5, w_use_win: 0.25, gamma: 0.9, depth: 8 })]
    const ask = mk("z_ask", "person", {}); rows.push(ask)
    const sReq = mk("selection", "walk", { arm: "treated", root: ask.id, a: "produce/request/ch1", cell: "produce/request|a" })
    const req = mk("request", "described", { selection_ref: sReq.id, root: ask.id, input_refs: [ask.id], pointer: { type: "z_tool" } })
    const sCall1 = mk("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_tool", cell: "call/z_tool|a", from: req.id })
    const wOut1 = mk("z_tool_res", "walk", { selection_ref: sCall1.id, root: ask.id, input_refs: [ask.id] })
    const sCall2 = mk("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_tool", cell: "call/z_tool|b", from: req.id })
    const wOut2 = mk("z_tool_res", "walk", { selection_ref: sCall2.id, root: ask.id, input_refs: [ask.id] })
    const sNext = mk("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_next", cell: "call/z_next|a", input_refs: [wOut2.id] })
    rows.push(sReq, req, sCall1, wOut1, sCall2, wOut2, sNext)
    const [pReq, pCall1, pCall2] = foldFrom(rows, ["produce/request|a", "call/z_tool|a", "call/z_tool|b"], 1e9, 1e9)
    expect(pReq).toMatchObject({ alpha: 1, beta: 1 })
    expect(pCall1).toMatchObject({ alpha: 1, beta: 1 })
    expect(pCall2).toMatchObject({ alpha: 1, beta: 1 })
  })

  test("[MUST-FAIL] true input_refs lineage on call/* propagates credit past sel.from", () => {
    seq = 0
    const rows: Row[] = [mk("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.5, depth: 6 })]
    const ask = mk("z_ask", "person", {}); rows.push(ask)
    const s1 = mk("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_a", cell: "call/z_a|x" })
    const o1 = mk("z_a_out", "walk", { selection_ref: s1.id, input_refs: [ask.id] })
    const req = mk("request", "described", { selection_ref: "none", input_refs: [ask.id] })
    const s2 = mk("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_b", cell: "call/z_b|x", from: req.id, input_refs: [o1.id] })
    rows.push(s1, o1, req, s2)
    const r = reached(indexOf(rows), s2.id, { w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.5, depth: 6 }, { by: "person", r: 1 })
    expect(r.get(s1.id)).toBe(0.5)
  })

  test("[MUST-FAIL] 10k-row incremental liveOf parity and <25ms append-fold latency", () => {
    seq = 0
    const rows: Row[] = [
      mk("arm", "owner", { vessel_id: "walk", arm: "treated", as_of_seq: 1e9 }),
      mk("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.8, depth: 8 }),
    ]
    const ask = mk("z_ask", "person", {}); rows.push(ask)
    for (let i = 0; i < 10_000; i++) {
      rows.push(mk("z_noise", "walk", { root: ask.id, idx: i }))
    }
    // Warm incremental index
    liveOf(rows)
    const t0 = performance.now()
    const s = mk("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_fast", cell: "call/z_fast|x" })
    const f = mk("failure", "walk", { selection_ref: s.id, status: 422, blames: "request" })
    rows.push(s, f)
    const posts = foldFrom(rows, ["call/z_fast|x"], 1e9, seq)
    const elapsed = performance.now() - t0
    expect(posts[0]!.beta).toBe(2)
    expect(elapsed).toBeLessThan(25)
    // Verify parity against a brand-new cloned array (cold fold)
    const cold = foldFrom([...rows], ["call/z_fast|x"], 1e9, seq)
    expect(cold[0]).toEqual(posts[0])
    const at = seq
    const sCheck = mk("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_fast", cell: "call/z_fast|x", cands: [{ id: "call/z_fast", root: ask.id }], posts: [{ alpha: posts[0]!.alpha, beta: posts[0]!.beta }], posts_seq: at })
    rows.push(sCheck)
    expect(verifySelections(rows, [sCheck]).mismatches).toEqual([])
  })

  test("[MUST-FAIL] incremental head psiFrom matches cold psiFrom bit-for-bit across multi-step appends", () => {
    const rows: Row[] = [mk("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.9, depth: 8 })]
    const ask = mk("z_ask", "detector", {}); rows.push(ask)
    const s1 = mk("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_a", cell: "call/z_a|z_ask", input_refs: [ask.id] })
    const o1 = mk("z_mid", "walk", { selection_ref: s1.id, input_refs: [ask.id] })
    rows.push(s1, o1)
    const inc1 = foldFrom(rows, ["call/z_a|z_ask"], 1e9, seq, { psi: true })
    expect(inc1[0]!.psi).toEqual(foldFrom([...rows], ["call/z_a|z_ask"], 1e9, seq, { psi: true })[0]!.psi)
    const s2 = mk("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_b", cell: "call/z_b|z_mid", input_refs: [o1.id] })
    const o2 = mk("z_done", "walk", { selection_ref: s2.id, input_refs: [o1.id] })
    rows.push(s2, o2)
    const inc2 = foldFrom(rows, ["call/z_a|z_ask", "call/z_b|z_mid"], 1e9, seq, { psi: true })
    const cold2 = foldFrom([...rows], ["call/z_a|z_ask", "call/z_b|z_mid"], 1e9, seq, { psi: true })
    expect(inc2[0]!.psi).toEqual(cold2[0]!.psi)
    expect(inc2[1]!.psi).toEqual(cold2[1]!.psi)
    expect(inc2[0]!.psi?.z_done).toBeCloseTo(0.9, 6)
  })

  test("[MUST-FAIL] serveRead episode after_seq returns delta rows and preserves full-read shape when omitted", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs")
    const { tmpdir } = await import("node:os")
    const { join } = await import("node:path")
    const dir = mkdtempSync(join(tmpdir(), "records-delta-"))
    const prevEnv = { ...process.env }
    Object.assign(process.env, {
      RECORDS_DATA_DIR: dir,
      RECORDS_VESSEL_ID: process.env.RECORDS_VESSEL_ID ?? "records-test",
      RECORDS_PORT: process.env.RECORDS_PORT ?? "1",
      DISCOVERY_URL: process.env.DISCOVERY_URL ?? "http://discovery.test",
      RECORDS_ENDPOINT: process.env.RECORDS_ENDPOINT ?? "http://records.test",
      IDENTITY_VESSEL_URL: process.env.IDENTITY_VESSEL_URL ?? "http://identity.test",
      METABOB_API_KEY: process.env.METABOB_API_KEY ?? "k-test",
    })
    try {
      const store = await import(`../src/store.ts?delta=${Date.now()}`)
      const ask = store.write({ shape: "z_ask" }, "u1", "person").body as Row
      const full = store.serveRead({ episode: "walk-vessel", roots: "all" }) as { at_seq?: number; roots: Array<{ root: Row; rows: Row[]; delta?: boolean }> }
      expect(full.at_seq).toBeUndefined()
      expect(full.roots.some((x) => x.root.id === ask.id && x.delta === undefined)).toBe(true)

      const first = store.serveRead({ episode: "walk-vessel", roots: "all", after_seq: 0 }) as { at_seq: number; roots: Array<{ root: Row; rows: Row[]; delta?: boolean }> }
      expect(first.at_seq).toBe(ask.seq)
      expect(first.roots.find((x) => x.root.id === ask.id)?.delta).toBe(false)
      expect(first.roots.find((x) => x.root.id === ask.id)?.rows.length).toBe(1)

      const note = store.write({ shape: "selection", arm: "treated", root: ask.id, a: "call/z_a", cell: "call/z_a|x", pool_refs: [ask.id] }, "walk-vessel", "walk").body as Row
      const delta = store.serveRead({ episode: "walk-vessel", roots: "all", after_seq: first.at_seq }) as { at_seq: number; roots: Array<{ root: Row; rows: Row[]; delta?: boolean }> }
      expect(delta.at_seq).toBe(note.seq)
      const dRoot = delta.roots.find((x) => x.root.id === ask.id)!
      expect(dRoot.delta).toBe(true)
      expect(dRoot.rows.map((r) => r.id)).toEqual([note.id])
    } finally {
      for (const k of ["RECORDS_DATA_DIR", "RECORDS_VESSEL_ID", "RECORDS_PORT", "DISCOVERY_URL", "RECORDS_ENDPOINT", "IDENTITY_VESSEL_URL", "METABOB_API_KEY"]) {
        if (prevEnv[k] === undefined) delete process.env[k]
        else process.env[k] = prevEnv[k]
      }
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("[MUST-FAIL] independent detector artifact verdicts credit multi-hop chains, override noisy person, and flip computeStability keeps_up on reuse", async () => {
    const { computeStability } = await import("../src/fold")
    seq = 0
    const now = Date.now()
    const mkT = (shape: string, role: string, extra: Record<string, unknown> = {}): Row =>
      ({ shape, role, writer: role, id: `${shape}-${++seq}`, seq, t: new Date(now - 5000 + seq * 10).toISOString(), input_refs: [], ...extra }) as Row
    const rows: Row[] = [
      mkT("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.9, depth: 8 }),
      mkT("credits", "owner", { target: "stability", window_s: 3600 }),
    ]
    for (let i = 0; i < 3; i++) {
      const ask = mkT("z_ask", "detector", { k: i })
      const s1 = mkT("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_s1@good", cell: "call/z_s1@good|z_ask", input_refs: [ask.id] })
      const r1 = mkT("z_r1", "walk", { selection_ref: s1.id, input_refs: [ask.id] })
      const s2 = mkT("selection", "walk", { arm: "treated", root: ask.id, a: "call/z_s2", cell: "call/z_s2|z_r1", input_refs: [r1.id] })
      const r2 = mkT("z_r2", "walk", { selection_ref: s2.id, input_refs: [r1.id] })
      const det = mkT("z_sensor_ok", "detector", { r: 1, input_refs: [ask.id, r2.id] })
      rows.push(ask, s1, r1, s2, r2, det)
      if (i === 0) {
        const st1 = computeStability(rows, now)
        expect(st1?.cells_reached).toBe(1)
        expect(st1?.keeps_up).toBe(false)
      }
    }
    const [p1, p2] = foldFrom(rows, ["call/z_s1@good|z_ask", "call/z_s2|z_r1"], 1e9, seq)
    expect(p1!.alpha).toBeCloseTo(1 + 3 * 0.9, 5)
    expect(p2!.alpha).toBeCloseTo(4, 5)
    const st3 = computeStability(rows, now)
    expect(st3?.cells_reached).toBe(3)
    expect(st3?.keeps_up).toBe(true)

    const { isCleanEarnedTemplate } = await import("../src/store")
    expect(isCleanEarnedTemplate({ shape: "activity_template", id: "t-vacuous", seq: 99, t: "", writer: "d", role: "described", input_refs: [], sig: { in: [], out: ["z_out"] }, calls: [{ shape: "z_op", pointer: {} }] })).toBe(false)
  })

  test("[MUST-FAIL] settled-root unconsumed RUN/<tpl> debit and described shape_schema + hop.bound.from lineage", () => {
    seq = 0
    const rows: Row[] = [mk("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, w_check: 0.5, w_use_win: 0.25, gamma: 0.8, depth: 8 })]
    const ask = mk("world_changed", "person", { what: "inspect file" }); rows.push(ask)
    const sRun = mk("selection", "walk", { arm: "treated", root: ask.id, a: "run/tpl-gov", cell: "run/tpl-gov|world_changed,asker:person", pool_refs: [ask.id] })
    const outGov = mk("recordSummary", "walk", { selection_ref: sRun.id, call_id: "c-gov", input_refs: [ask.id] })
    const sCall = mk("selection", "walk", { arm: "treated", root: ask.id, a: "call/fs_read", cell: "call/fs_read|world_changed,asker:person", pool_refs: [ask.id] })
    const outFile = mk("fileContent", "walk", { selection_ref: sCall.id, call_id: "c-file", input_refs: [ask.id] })
    const sAns = mk("selection", "walk", { arm: "treated", root: ask.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed,asker:person", pool_refs: [ask.id] })
    const ans = mk("answer", "described", { selection_ref: sAns.id, root: ask.id, text: "ok", input_refs: [ask.id, outGov.id, outFile.id], uses: [outFile.id] })
    rows.push(sRun, outGov, sCall, outFile, sAns, ans)

    // Once person settles with r=1, unconsumed RUN/<tpl> gets 0 alpha credit and 0 beta debit, while consumed call/* gets r=1 credit
    const outcome = mk("outcome", "person", { r: 1, input_refs: [ask.id, ans.id] })
    rows.push(outcome)
    const [pUnconsumedRun, pConsumedCall] = foldFrom(rows, [String(sRun.cell), String(sCall.cell)], 1e9, 1e9)
    expect(pUnconsumedRun!.beta).toBe(1)
    expect(pConsumedCall!.alpha).toBeCloseTo(1.8, 6)
    expect(pConsumedCall!.beta).toBe(1)

    // Described shape_schema registers inputs and hop.bound.from credits PRODUCED projection row along reached()
    const sCoin = mk("selection", "walk", { arm: "treated", root: "g-top", a: "produce/shape_schema/open/ch1", cell: "produce/shape_schema/open/ch1|gap" })
    const projSchema = mk("shape_schema", "described", { selection_ref: sCoin.id, target: "inquiry_proj", inputs: ["world_changed"], schema: { type: "object", properties: { p: { type: "string" } } } })
    const ask2 = mk("world_changed", "person", { what: "inspect /a" })
    const sProj = mk("selection", "walk", { arm: "treated", root: ask2.id, a: "produce/inquiry_proj/ch1", cell: "produce/inquiry_proj/ch1|world_changed", pool_refs: [ask2.id] })
    const projRow = mk("inquiry_proj", "described", { selection_ref: sProj.id, root: ask2.id, p: "/a", input_refs: [ask2.id] })
    const sTpl = mk("selection", "walk", { arm: "treated", root: ask2.id, a: "run/tpl-arch", cell: "run/tpl-arch|inquiry_proj", pool_refs: [ask2.id] })
    const hopBound = mk("hop", "walk", { phase: "started", kind: "run", call_id: "c-b", selection_ref: sTpl.id, bound: [{ placeholder: "sig.in[0].p", from: projRow.id }] })
    rows.push(sCoin, projSchema, ask2, sProj, projRow, sTpl, hopBound)
    const reach = reached(indexOf(rows), sTpl.id, { w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.8, depth: 8 }, { by: "person", r: 1 })
    expect(reach.get(sProj.id)).toBe(0.8)
  })

  test("[MUST-FAIL] multi-fileContent RUN/<tpl> takes 0 beta debit on r=1 win even when intermediate outputs are uncited, plus run/call context grades and composed earned()", async () => {
    seq = 0
    const rows: Row[] = [mk("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, w_check: 0.5, w_use_win: 0.25, gamma: 0.8, depth: 8 })]
    const ask = mk("world_changed", "person", { what: "read version" }); rows.push(ask)
    const sProj = mk("selection", "walk", { arm: "treated", root: ask.id, a: "produce/proj_a/ch1", cell: "produce/proj_a/ch1|world_changed,asker:person", pool_refs: [ask.id] })
    const proj = mk("proj_a", "described", { selection_ref: sProj.id, root: ask.id, path: "/a", input_refs: [ask.id] })
    const sRun = mk("selection", "walk", { arm: "treated", root: ask.id, a: "run/tpl-wide", cell: "run/tpl-wide|world_changed,asker:person", pool_refs: [ask.id] })
    const o1 = mk("fileContent", "walk", { selection_ref: sRun.id, call_id: "c1", input_refs: [ask.id] })
    const o2 = mk("fileContent", "walk", { selection_ref: sRun.id, call_id: "c2", input_refs: [ask.id] })
    const o3 = mk("fileContent", "walk", { selection_ref: sRun.id, call_id: "c3", input_refs: [ask.id] })
    const o4 = mk("fileContent", "walk", { selection_ref: sRun.id, call_id: "c4", input_refs: [ask.id] })
    const sAns = mk("selection", "walk", { arm: "treated", root: ask.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed,asker:person", pool_refs: [ask.id] })
    const ans = mk("answer", "described", { selection_ref: sAns.id, root: ask.id, text: "v1", input_refs: [ask.id, o1.id, o2.id, o3.id, o4.id], uses: [o1.id] })
    const outcome = mk("outcome", "person", { r: 1, input_refs: [ask.id, ans.id] })
    rows.push(sProj, proj, sRun, o1, o2, o3, o4, sAns, ans, outcome)

    const [pRunWide, pProj] = foldFrom(rows, [String(sRun.cell), String(sProj.cell)], 1e9, 1e9)
    expect(pRunWide!.alpha).toBeCloseTo(1.8, 6)
    expect(pRunWide!.beta).toBe(1)
    expect(pProj!.beta).toBe(1)

    // run/tpl-wide context grade recorded for differentiating tokens
    const [ctxStar, ctxTok] = foldFrom(rows, ["context|run/tpl-wide|*", "context|run/tpl-wide|world_changed"], 1e9, 1e9)
    expect(ctxStar!.from).toBe("cell")
    expect(ctxStar!.alpha).toBeGreaterThan(1.5)
    expect(ctxTok!.from).toBe("cell")
    expect(ctxTok!.alpha).toBeGreaterThan(1.5)

    // Composed template_ref parent passes earned() under offer_at: 2 by expanding child leaf call shapes
    const { mkdtempSync, rmSync } = await import("node:fs")
    const { tmpdir } = await import("node:os")
    const { join } = await import("node:path")
    const dir = mkdtempSync(join(tmpdir(), "records-comp-"))
    const prevEnv = { ...process.env }
    Object.assign(process.env, {
      RECORDS_DATA_DIR: dir,
      RECORDS_VESSEL_ID: process.env.RECORDS_VESSEL_ID ?? "records-test",
      RECORDS_PORT: process.env.RECORDS_PORT ?? "1",
      DISCOVERY_URL: process.env.DISCOVERY_URL ?? "http://discovery.test",
      RECORDS_ENDPOINT: process.env.RECORDS_ENDPOINT ?? "http://records.test",
      IDENTITY_VESSEL_URL: process.env.IDENTITY_VESSEL_URL ?? "http://identity.test",
      METABOB_API_KEY: process.env.METABOB_API_KEY ?? "k-test",
    })
    try {
      const store = await import(`../src/store.ts?comp=${Date.now()}`)
      store.write({ shape: "credits", target: "activity_template", offer_at: 2 }, "owner", "owner")
      const runEp = (idx: number) => {
        const a = store.write({ shape: "world_changed", what: `ep-${idx}` }, "u1", "person").body as Row
        const s = store.write({ shape: "selection", arm: "treated", root: a.id, a: "run/ephemeral", cell: "run/ephemeral|world_changed", pool_refs: [a.id] }, "walk-vessel", "walk").body as Row
        store.write({ shape: "hop", phase: "started", kind: "run", call_id: `c1-${idx}`, selection_ref: s.id, pointer_type: "record_read" }, "walk-vessel", "walk")
        store.write({ shape: "hop", phase: "ended", kind: "run", call_id: `c1-${idx}`, selection_ref: s.id, output: { shape: "recordReadResult" } }, "walk-vessel", "walk")
        store.write({ shape: "hop", phase: "started", kind: "run", call_id: `c2-${idx}`, selection_ref: s.id, pointer_type: "target_inspect" }, "walk-vessel", "walk")
        store.write({ shape: "hop", phase: "ended", kind: "run", call_id: `c2-${idx}`, selection_ref: s.id, output: { shape: "targetDescriptor" } }, "walk-vessel", "walk")
        const ans = store.write({ shape: "answer", root: a.id, selection_ref: s.id, text: "ok", input_refs: [a.id] }, "d1", "described").body as Row
        store.write({ shape: "outcome", r: 1, input_refs: [a.id, ans.id] }, "u1", "person")
        return { a, s }
      }
      const ep1 = runEp(1), ep2 = runEp(2)
      const child = store.write({ shape: "activity_template", selection_ref: ep1.s.id, root: ep1.a.id, input_refs: [ep1.a.id, ep2.a.id], sig: { in: ["world_changed"], out: ["recordReadResult"] }, calls: [{ shape: "record_read", pointer: { shape: "rhythm" } }] }, "walk-vessel", "walk").body as Row
      const parent = store.write({ shape: "activity_template", selection_ref: ep2.s.id, root: ep2.a.id, input_refs: [ep1.a.id, ep2.a.id], sig: { in: ["world_changed"], out: ["recordReadResult", "targetDescriptor"] }, calls: [{ shape: "activity_template", pointer: { template_ref: child.id } }, { shape: "target_inspect", pointer: { url: "http://127.0.0.1:8520/health" } }] }, "walk-vessel", "walk").body as Row
      const ep = store.serveRead({ episode: "walk-vessel", roots: "all" }) as { shared: Row[] }
      expect(ep.shared.some((r) => r.id === parent.id)).toBe(true)
    } finally {
      for (const k of ["RECORDS_DATA_DIR", "RECORDS_VESSEL_ID", "RECORDS_PORT", "DISCOVERY_URL", "RECORDS_ENDPOINT", "IDENTITY_VESSEL_URL", "METABOB_API_KEY"]) {
        if (prevEnv[k] === undefined) delete process.env[k]
        else process.env[k] = prevEnv[k]
      }
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
