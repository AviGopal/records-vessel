// SPDX-License-Identifier: MIT
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fold, foldFrom, verifySelections } from "../src/fold"
import type { Row } from "../src/store"

let seq = 0
const row = (shape: string, role: string, fields: Record<string, unknown>, id?: string): Row => {
  seq += 1
  return { shape, role, writer: role, id: id ?? `${shape}-${seq}`, seq, t: new Date(1_700_000_000_000 + seq * 1000).toISOString(), input_refs: [], ...fields } as Row
}

describe("records-vessel empirical usd fold, probeVerdict concept attribution, and skipping fresh template pruning", () => {
  let dir = ""
  let store: typeof import("../src/store")

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "records-usd-probe-"))
    Object.assign(process.env, {
      RECORDS_DATA_DIR: dir,
      RECORDS_VESSEL_ID: "records-test",
      RECORDS_PORT: "1",
      DISCOVERY_URL: "http://discovery.test",
      RECORDS_ENDPOINT: "http://records.test",
      IDENTITY_VESSEL_URL: "http://identity.test",
      METABOB_API_KEY: "test-key",
    })
    store = await import("../src/store")
  })
  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  test("[MUST-FAIL] foldFrom({ psi: true }) folds usd for $0 calls/runs and paid produces while preserving V1=0", () => {
    seq = 0
    const rows: Row[] = []
    const add = (shape: string, role: string, fields: Record<string, unknown>, id?: string) => { const r = row(shape, role, fields, id); rows.push(r); return r }
    add("arm", "owner", { vessel_id: "walk", arm: "treated", as_of_seq: 1e9 })
    const ch = add("channel", "owner", { calls: [{ pointer: { type: "llm_completion", model: "m-paid" } }] }, "ch-paid")
    const ask = add("world_changed", "person", { what: "check" })

    // 1. $0 deterministic call
    const sCall = add("selection", "walk", { arm: "treated", a: "call/target_inspect", cell: "call/target_inspect|world_changed,asker:person", root: ask.id, cands: [{ id: "call/target_inspect", root: ask.id }], posts: [{ alpha: 1, beta: 1 }], posts_seq: seq })
    add("hop", "walk", { phase: "started", kind: "call", call_id: "c1", selection_ref: sCall.id, pointer_type: "target_inspect" })
    add("hop", "walk", { phase: "ended", kind: "call", call_id: "c1", selection_ref: sCall.id, pointer_type: "target_inspect", output: { shape: "targetDescriptor", ok: true } })

    // 2. Paid produce with spend.cost_usd on described row
    const sProd1 = add("selection", "walk", { arm: "treated", a: `produce/request/${ch.id}`, cell: `produce/request/${ch.id}|world_changed,asker:person`, root: ask.id, cands: [{ id: `produce/request/${ch.id}`, root: ask.id }], posts: [{ alpha: 1, beta: 1 }], posts_seq: seq })
    add("hop", "walk", { phase: "started", kind: "produce", call_id: "c2", selection_ref: sProd1.id, pointer_type: "request" })
    add("request", "described", { selection_ref: sProd1.id, call_id: "c2", spend: { model: "m-paid", cost_usd: 0.004 }, input_refs: [ask.id] })
    add("hop", "walk", { phase: "ended", kind: "produce", call_id: "c2", selection_ref: sProd1.id, pointer_type: "request", output: { ok: true } })

    // 3. Declined produce with spend.cost_usd on ended hop output
    const sProd2 = add("selection", "walk", { arm: "treated", a: `produce/request/${ch.id}`, cell: `produce/request/${ch.id}|world_changed,asker:person`, root: ask.id })
    add("hop", "walk", { phase: "started", kind: "produce", call_id: "c3", selection_ref: sProd2.id, pointer_type: "request" })
    add("hop", "walk", { phase: "ended", kind: "produce", call_id: "c3", selection_ref: sProd2.id, pointer_type: "request", output: { declined: true, spend: { model: "m-paid", cost_usd: 0.002 } } })

    const tplZero = add("activity_template", "walk", { sig: { in: ["world_changed"], out: ["targetDescriptor"] }, calls: [{ shape: "untried_call", pointer: {} }] }, "tpl-zero")
    const withPsi = foldFrom(rows, ["call/target_inspect|world_changed,asker:person", `produce/request/${ch.id}|world_changed,asker:person`, `produce/answer/${ch.id}|world_changed,asker:person`, "wait-for|idle", "call/untried_call|world_changed,asker:person", `run/${tplZero.id}|world_changed,asker:person`], 1e9, 1e9, { psi: true })
    expect(withPsi[0]?.usd).toBe(0)
    expect(withPsi[1]?.usd).toBe(0.003) // average of 0.004 and 0.002
    expect(withPsi[2]?.usd).toBe(0.003) // channel-level fallback
    expect(withPsi[3]?.usd).toBe(0) // $0 wait-for reservation arm
    expect(withPsi[4]?.usd).toBe(0) // untried deterministic call/*
    expect(withPsi[5]?.usd).toBe(0) // untried deterministic run/* without via_ref

    // Without psi, usd is omitted and V1 verifySelections has 0 mismatches
    const withoutPsi = foldFrom(rows, ["call/target_inspect|world_changed,asker:person"], 1e9, 1e9)
    expect("usd" in (withoutPsi[0] ?? {})).toBe(false)
    expect(fold(rows, ["call/target_inspect|world_changed,asker:person"], 1e9, 1e9)[0]).toEqual({ cell: "call/target_inspect|world_changed,asker:person", alpha: 1, beta: 1 })
    const v1 = verifySelections(rows, [sCall, sProd1])
    expect(v1.mismatches).toEqual([])
    expect(v1.checked).toBe(2)
  })

  test("[MUST-FAIL] unified detector outcome on probeExpectation credits call/target_expect, upstream produce/request, and uses concepts without closing a person ask", () => {
    const w = (r: Record<string, unknown>, writer: string, role: string) => store.write(r, writer, role).body as Row
    w({ shape: "credits", target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.5, depth: 4 }, "owner", "owner")
    w({ shape: "arm", vessel_id: "walk-pv", arm: "treated", as_of_seq: 1e9 }, "owner", "owner")
    w({ shape: "shape_schema", target: "request", inputs: [{ shape: "world_changed", ask: true }] }, "owner", "owner")

    const ask = w({ shape: "world_changed", what: "check remote service" }, "u1", "person")
    const sReq = w({ shape: "selection", arm: "treated", a: "produce/request/ch1", cell: "produce/request/ch1|world_changed,asker:person", root: ask.id, pool_refs: [ask.id] }, "walk-pv", "walk")
    const req = w({ shape: "request", selection_ref: sReq.id, root: ask.id, pointer: { type: "target_expect", path: "parity", op: "eq", expected: "odd" }, uses: ["concept_abc123"], input_refs: [ask.id, "concept_abc123"] }, "described", "described")
    const sExp = w({ shape: "selection", arm: "treated", a: "call/target_expect", cell: "call/target_expect|request,asker:person", root: ask.id, from: req.id, pool_refs: [ask.id], input_refs: [ask.id, req.id] }, "walk-pv", "walk")
    const pe = w({ shape: "probeExpectation", selection_ref: sExp.id, call_id: "ce1", path: "parity", op: "eq", expected: "odd", input_refs: [ask.id, req.id] }, "walk-pv", "walk")

    // Detector settles probeExpectation with unified shape:"outcome" r=1, citing ONLY [pe.id] (never person ask id!)
    w({ shape: "outcome", r: 1, expectation_ref: pe.id, matched: true, input_refs: [pe.id] }, "horizon-vessel", "detector")

    const posts = foldFrom(store.rows, ["call/target_expect|request,asker:person", "produce/request/ch1|world_changed,asker:person", "concept|concept_abc123"], 1e9, 1e9)
    expect(posts[0]!.alpha).toBeGreaterThan(1)
    expect(posts[1]!.alpha).toBeGreaterThan(1)
    expect(posts[2]!.alpha).toBeGreaterThan(1)

    // Person ask MUST still be open in episodes
    const ep = store.episodes("walk-pv")
    expect(ep.roots.some((r) => r.root.id === ask.id)).toBe(true)
  })

  test("[MUST-FAIL] shared() prunes broken earned templates (including alpha > 1) after >= 4 post-run skip failures and re-admits after detector served recovery", () => {
    const w = (r: Record<string, unknown>, writer: string, role: string) => store.write(r, writer, role).body as Row
    w({ shape: "arm", vessel_id: "walk-skip", arm: "treated", as_of_seq: 1e9 }, "owner", "owner")
    w({ shape: "shape_schema", target: "request", inputs: [{ shape: "world_changed", ask: true }] }, "owner", "owner")
    w({ shape: "shape_schema", target: "answer", inputs: ["world_changed"] }, "owner", "owner")

    // Verified closed episode so earned() admits the template
    const ask0 = w({ shape: "world_changed", what: "seed" }, "u1", "person")
    const sCall0 = w({ shape: "selection", arm: "treated", a: "call/retired_era_c_tool", cell: "call/retired_era_c_tool|world_changed,asker:person", root: ask0.id, pool_refs: [ask0.id] }, "walk-skip", "walk")
    w({ shape: "hop", phase: "started", kind: "call", call_id: "c0", selection_ref: sCall0.id, pointer_type: "retired_era_c_tool" }, "walk-skip", "walk")
    w({ shape: "hop", phase: "ended", kind: "call", call_id: "c0", selection_ref: sCall0.id, pointer_type: "retired_era_c_tool", output: { ok: true } }, "walk-skip", "walk")
    const sAns0 = w({ shape: "selection", arm: "treated", a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed,asker:person", root: ask0.id, pool_refs: [ask0.id] }, "walk-skip", "walk")
    const ans0 = w({ shape: "answer", selection_ref: sAns0.id, root: ask0.id, text: "done", input_refs: [ask0.id] }, "described", "described")
    w({ shape: "outcome", r: 1, input_refs: [ask0.id, ans0.id] }, "u1", "person")

    const sTpl = w({ shape: "selection", arm: "treated", a: "produce/activity_template/ch1", cell: "produce/activity_template/ch1|outcome,asker:person", root: ask0.id, pool_refs: [ask0.id] }, "walk-skip", "walk")
    const tpl = w({ shape: "activity_template", selection_ref: sTpl.id, root: ask0.id, sig: { in: ["world_changed"], out: ["x"] }, calls: [{ shape: "retired_era_c_tool", pointer: {} }], input_refs: [ask0.id] }, "described", "described")

    // Give tpl an alpha > 1 win before its tool breaks so we verify alpha > 1 templates also quarantine!
    const askWin = w({ shape: "world_changed", what: "win-ep" }, "u1", "person")
    const sRun = w({ shape: "selection", arm: "treated", a: `run/${tpl.id}`, cell: `run/${tpl.id}|world_changed,asker:person`, root: askWin.id, pool_refs: [askWin.id] }, "walk-skip", "walk")
    w({ shape: "hop", phase: "started", kind: "call", call_id: "cw", selection_ref: sRun.id, pointer_type: "retired_era_c_tool" }, "walk-skip", "walk")
    w({ shape: "hop", phase: "ended", kind: "call", call_id: "cw", selection_ref: sRun.id, pointer_type: "retired_era_c_tool", output: { shape: "x", ok: true } }, "walk-skip", "walk")
    const outX = w({ shape: "x", selection_ref: sRun.id, call_id: "cw", ok: true, input_refs: [askWin.id] }, "walk-skip", "walk")
    w({ shape: "outcome", r: 1, event_ref: outX.id, input_refs: [askWin.id, outX.id] }, "u1", "person")

    expect(store.episodes("walk-skip").shared.some((r) => r.id === tpl.id)).toBe(true)

    // 4 distinct episodes skip this alpha > 1 template after its last successful run -> pruned from shared
    for (let i = 1; i <= 4; i++) {
      const a = w({ shape: "world_changed", what: `ep-${i}` }, "u1", "person")
      const s = w({ shape: "selection", arm: "treated", a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed,asker:person", root: a.id, pool_refs: [a.id] }, "walk-skip", "walk")
      w({ shape: "failure", kind: "skip", template_ref: tpl.id, selection_ref: s.id, unserved: ["retired_era_c_tool"], input_refs: [s.id, tpl.id] }, "walk-skip", "walk")
    }
    expect(store.episodes("walk-skip").shared.some((r) => r.id === tpl.id)).toBe(false)

    // Detector recovery row for retired_era_c_tool re-admits the template
    w({ shape: "capabilityObservation", served: "retired_era_c_tool" }, "horizon-vessel", "detector")
    expect(store.episodes("walk-skip").shared.some((r) => r.id === tpl.id)).toBe(true)
  })
})
