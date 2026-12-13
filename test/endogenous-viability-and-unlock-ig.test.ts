// SPDX-License-Identifier: MIT
import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { foldFrom, verifySelections } from "../src/fold"
import type { Row } from "../src/store"

const tmpDir = mkdtempSync(join(tmpdir(), "records-test-"))
process.env.RECORDS_DATA_DIR = tmpDir
process.env.RECORDS_VESSEL_ID ??= "records-test"
process.env.RECORDS_PORT ??= "18080"
process.env.DISCOVERY_URL ??= "http://127.0.0.1:18310"
process.env.RECORDS_ENDPOINT ??= "http://127.0.0.1:18080"
process.env.IDENTITY_VESSEL_URL ??= "http://127.0.0.1:18311"
process.env.METABOB_API_KEY ??= "test-key"
const S = await import("../src/store")

afterAll(() => {
  rmSync(tmpDir, { recursive: true, force: true })
})

const mk = (id: string, seq: number, shape: string, role: string, extra: Record<string, unknown> = {}): Row => ({
  id,
  seq,
  t: new Date(1700000000000 + seq * 1000).toISOString(),
  writer: role === "walk" ? "walk-vessel" : role,
  role,
  shape,
  input_refs: [],
  ...extra,
})

const w = (body: Record<string, unknown>, writer: string, role: string): Row => {
  const res = S.write(body, writer, role)
  expect(res.status).toBe(200)
  return res.body as Row
}

describe("Endogenous viability, cross-episode closure, guarded admission, and unlock IG", () => {
  test("isCleanEarnedTemplate and serveRead(episode) admit guarded sig.where and when-branching templates under offer_at: 2", () => {
    const guarded = mk("tpl-g", 1, "activity_template", "walk", {
      sig: { in: ["uiViewState"], out: ["fixDone"], where: [{ "defects.a": true }] },
      calls: [{ shape: "fix_a", pointer: { target: "{{ sig.in[0].target }}" } }],
    })
    expect(S.isCleanEarnedTemplate(guarded)).toBe(true)

    const branching = {
      sig: { in: ["gap"], out: ["fixDone"] },
      calls: [
        { shape: "uiViewState", pointer: { target: "{{ sig.in[0].target }}" } },
        { shape: "fix_a", pointer: { target: "{{ sig.in[0].target }}" }, when: { "calls.0.output.defects.a": true } },
        { shape: "fix_b", pointer: { target: "{{ sig.in[0].target }}" }, when: { "calls.0.output.defects.b": true } },
      ],
    }
    expect(S.isCleanEarnedTemplate(mk("tpl-b", 2, "activity_template", "walk", branching))).toBe(true)
    expect(S.isCleanEarnedTemplate(mk("tpl-bad", 3, "activity_template", "walk", { ...branching, sig: { ...branching.sig, where: ["bad"] } }))).toBe(false)

    const writer = "walk-t1"
    w({ shape: "arm", vessel_id: writer, arm: "treated", as_of_seq: 1_000_000 }, "owner", "owner")
    w({ shape: "credits", target: "activity_template", offer_at: 2 }, "owner", "owner")

    // Closed episode 1: takes branch A
    const g1 = w({ shape: "gap", gap_id: "g:1", status: "open", target: "landing" }, "detector", "detector")
    const s1a = w({ shape: "selection", arm: "treated", a: "call/uiViewState", root: g1.id, cell: "call/uiViewState|gap" }, writer, "walk")
    w({ shape: "hop", phase: "started", kind: "call", call_id: "c1a", selection_ref: s1a.id, pointer_type: "uiViewState" }, writer, "walk")
    w({ shape: "hop", phase: "ended", kind: "call", call_id: "c1a", selection_ref: s1a.id, pointer_type: "uiViewState", output: { target: "landing", defects: { a: true, b: false } } }, writer, "walk")
    const s1b = w({ shape: "selection", arm: "treated", a: "call/fix_a", root: g1.id, cell: "call/fix_a|gap" }, writer, "walk")
    w({ shape: "hop", phase: "started", kind: "call", call_id: "c1b", selection_ref: s1b.id, pointer_type: "fix_a" }, writer, "walk")
    w({ shape: "hop", phase: "ended", kind: "call", call_id: "c1b", selection_ref: s1b.id, pointer_type: "fix_a", output: { shape: "fixDone", ok: true } }, writer, "walk")
    w({ shape: "verdict", r: 1, input_refs: [g1.id] }, "detector", "detector")

    // Closed episode 2: takes branch B
    const g2 = w({ shape: "gap", gap_id: "g:2", status: "open", target: "landing" }, "detector", "detector")
    const s2a = w({ shape: "selection", arm: "treated", a: "call/uiViewState", root: g2.id, cell: "call/uiViewState|gap" }, writer, "walk")
    w({ shape: "hop", phase: "started", kind: "call", call_id: "c2a", selection_ref: s2a.id, pointer_type: "uiViewState" }, writer, "walk")
    w({ shape: "hop", phase: "ended", kind: "call", call_id: "c2a", selection_ref: s2a.id, pointer_type: "uiViewState", output: { target: "landing", defects: { a: false, b: true } } }, writer, "walk")
    const s2b = w({ shape: "selection", arm: "treated", a: "call/fix_b", root: g2.id, cell: "call/fix_b|gap" }, writer, "walk")
    w({ shape: "hop", phase: "started", kind: "call", call_id: "c2b", selection_ref: s2b.id, pointer_type: "fix_b" }, writer, "walk")
    w({ shape: "hop", phase: "ended", kind: "call", call_id: "c2b", selection_ref: s2b.id, pointer_type: "fix_b", output: { shape: "fixDone", ok: true } }, writer, "walk")
    w({ shape: "verdict", r: 1, input_refs: [g2.id] }, "detector", "detector")

    // Compiled branching template
    const tpl = w({ shape: "activity_template", ...branching, selection_ref: s2b.id, root: g1.id, input_refs: [g1.id, g2.id] }, writer, "walk")

    const ep = S.serveRead({ episode: writer, roots: "all" }) as { shared: Row[] }
    expect(ep.shared.some((r) => r.id === tpl.id)).toBe(true)
  })

  test("cross-episode consumption closure admits producer template with zero person rows", () => {
    const writer = "walk-t2"
    w({ shape: "arm", vessel_id: writer, arm: "treated", as_of_seq: 1_000_000 }, "owner", "owner")
    w({ shape: "credits", target: "activity_template", offer_at: 1 }, "owner", "owner")

    const w1 = w({ shape: "world_changed", target: "feed" }, "detector", "detector")
    const s1 = w({ shape: "selection", arm: "treated", a: "call/fetch_feed", root: w1.id, cell: "call/fetch_feed|world_changed" }, writer, "walk")
    w({ shape: "hop", phase: "started", kind: "call", call_id: "c1-t2", selection_ref: s1.id, pointer_type: "fetch_feed" }, writer, "walk")
    w({ shape: "hop", phase: "ended", kind: "call", call_id: "c1-t2", selection_ref: s1.id, pointer_type: "fetch_feed", output: { shape: "feedSnapshot" } }, writer, "walk")
    const p1 = w({ shape: "feedSnapshot", selection_ref: s1.id, call_id: "c1-t2", root: w1.id, items: [1, 2, 3], input_refs: [w1.id] }, writer, "walk")

    const w2 = w({ shape: "world_changed", target: "digest" }, "detector", "detector")
    const s2 = w({ shape: "selection", arm: "treated", a: "call/publish_digest", root: w2.id, cell: "call/publish_digest|world_changed", input_refs: [w2.id, p1.id] }, writer, "walk")
    w({ shape: "hop", phase: "started", kind: "call", call_id: "c2-t2", selection_ref: s2.id, pointer_type: "publish_digest", bound: [{ placeholder: "sig.in[0].items", from: p1.id }] }, writer, "walk")
    w({ shape: "digestRow", selection_ref: s2.id, call_id: "c2-t2", root: w2.id, input_refs: [w2.id, p1.id] }, writer, "walk")

    const tpl = w({
      shape: "activity_template",
      sig: { in: ["world_changed"], out: ["feedSnapshot"] },
      calls: [{ shape: "fetch_feed", pointer: { target: "{{ sig.in[0].target }}" } }],
      selection_ref: s1.id,
      root: w1.id,
      input_refs: [w1.id],
    }, writer, "walk")

    const ep = S.serveRead({ episode: writer, roots: "all" }) as { shared: Row[] }
    expect(ep.shared.some((r) => r.id === tpl.id)).toBe(true)
  })

  test("foldFrom emits endogenous viability-noop debit on unchanged repeated state but zero debits on read-only Q&A", () => {
    const cred = mk("cred-noop", 1, "credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, w_check: 0.5, gamma: 0.7, depth: 8 })
    const noopRows: Row[] = [
      cred,
      mk("r1", 2, "world_changed", "detector", { target: "surface" }),
      mk("s1", 3, "selection", "walk", { arm: "treated", a: "call/uiViewState", root: "r1", cell: "call/uiViewState|world_changed" }),
      mk("u1", 4, "uiViewState", "walk", { selection_ref: "s1", call_id: "c1", root: "r1", defects: { a: true } }),
      mk("s2", 5, "selection", "walk", { arm: "treated", a: "call/fix_wrong", root: "r1", cell: "call/fix_wrong|uiViewState" }),
      mk("s3", 6, "selection", "walk", { arm: "treated", a: "call/uiViewState", root: "r1", cell: "call/uiViewState|uiViewState" }),
      mk("u2", 7, "uiViewState", "walk", { selection_ref: "s3", call_id: "c3", root: "r1", defects: { a: true } }),
      mk("s4", 8, "selection", "walk", { arm: "treated", a: "produce/request/ch1", root: "r1", cell: "produce/request/ch1|uiViewState" }),
      mk("req-none", 9, "request", "described", { selection_ref: "s4", root: "r1", none: "settled", input_refs: ["r1"] }),
    ]
    const [pNoop] = foldFrom(noopRows, ["call/fix_wrong|uiViewState"], 9, 9)
    expect(pNoop!.beta).toBeGreaterThan(1)
    expect(pNoop!.alpha).toBe(1)

    const qaRows: Row[] = [
      cred,
      mk("q1", 2, "question", "person", { text: "status?" }),
      mk("qs1", 3, "selection", "walk", { arm: "treated", a: "call/read_status", root: "q1", cell: "call/read_status|question" }),
      mk("st1", 4, "statusRow", "walk", { selection_ref: "qs1", call_id: "qc1", root: "q1", ok: true }),
      mk("qs2", 5, "selection", "walk", { arm: "treated", a: "produce/answer/ch1", root: "q1", cell: "produce/answer/ch1|statusRow" }),
      mk("ans1", 6, "answer", "described", { selection_ref: "qs2", root: "q1", text: "all good", input_refs: ["q1", "st1"] }),
      mk("qs3", 7, "selection", "walk", { arm: "treated", a: "produce/request/ch1", root: "q1", cell: "produce/request/ch1|answer" }),
      mk("qreq", 8, "request", "described", { selection_ref: "qs3", root: "q1", none: "answered", input_refs: ["q1"] }),
    ]
    const [pQa] = foldFrom(qaRows, ["call/read_status|question"], 8, 8)
    expect(pQa!.beta).toBe(1)
  })

  test("foldFrom({ psi: true }) computes positive causal-unlock ig without mutating alpha/beta (verifySelections = 0 mismatches)", () => {
    const rows: Row[] = []
    let seq = 1
    rows.push(mk("arm-1", seq++, "arm", "owner", { vessel_id: "walk-vessel", arm: "treated", as_of_seq: 1_000_000 }))
    rows.push(mk("cred-ig", seq++, "credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, w_check: 0.5, gamma: 0.7, depth: 8 }))

    // 10 episodes where `act_a` / `act_b` are run WITHOUT `obs` and fail (r = 0)
    for (let i = 0; i < 10; i++) {
      const rid = `ep-${i}`
      rows.push(mk(rid, seq++, "task", "detector", { n: i }))
      const sAct = `s-act-${i}`
      const act = i % 2 === 0 ? "call/act_a" : "call/act_b"
      rows.push(mk(sAct, seq++, "selection", "walk", { arm: "treated", a: act, root: rid, cell: `${act}|task`, cands: [], posts: [], posts_seq: seq - 1 }))
      const ansId = `ans-${i}`
      rows.push(mk(ansId, seq++, "answer", "described", { selection_ref: sAct, root: rid, input_refs: [rid] }))
      rows.push(mk(`out-${i}`, seq++, "outcome", "person", { r: 0, input_refs: [rid, ansId] }))
    }
    // 10 episodes where observer `obs` reveals key `k` (a or b) and unlocks `act_a` (wins when a) / `act_b` (wins when b)
    for (let i = 10; i < 20; i++) {
      const k = i % 2 === 0 ? "a" : "b"
      const rid = `ep-${i}`
      rows.push(mk(rid, seq++, "task", "detector", { n: i }))
      const sObs = `s-obs-${i}`
      rows.push(mk(sObs, seq++, "selection", "walk", { arm: "treated", a: "call/obs", root: rid, cell: "call/obs|task", cands: [], posts: [], posts_seq: seq - 1 }))
      rows.push(mk(`o-row-${i}`, seq++, "obsOut", "walk", { selection_ref: sObs, call_id: `c-obs-${i}`, root: rid, key: k }))
      const sAct = `s-act-${i}`
      const act = k === "a" ? "call/act_a" : "call/act_b"
      rows.push(mk(sAct, seq++, "selection", "walk", { arm: "treated", a: act, root: rid, cell: `${act}|obsOut`, cands: [], posts: [], posts_seq: seq - 1 }))
      const ansId = `ans-${i}`
      rows.push(mk(ansId, seq++, "answer", "described", { selection_ref: sAct, root: rid, input_refs: [rid] }))
      rows.push(mk(`out-${i}`, seq++, "outcome", "person", { r: 1, input_refs: [rid, ansId] }))
    }
    // 10 episodes where null observer `noop_obs` reveals random noise and does NOT improve outcomes (all fail)
    for (let i = 20; i < 30; i++) {
      const rid = `ep-${i}`
      rows.push(mk(rid, seq++, "task", "detector", { n: i }))
      const sNoop = `s-noop-${i}`
      rows.push(mk(sNoop, seq++, "selection", "walk", { arm: "treated", a: "call/noop_obs", root: rid, cell: "call/noop_obs|task", cands: [], posts: [], posts_seq: seq - 1 }))
      rows.push(mk(`n-row-${i}`, seq++, "noopOut", "walk", { selection_ref: sNoop, call_id: `c-noop-${i}`, root: rid, noise: i % 2 }))
      const sAct = `s-act-${i}`
      rows.push(mk(sAct, seq++, "selection", "walk", { arm: "treated", a: "call/act_a", root: rid, cell: "call/act_a|noopOut", cands: [], posts: [], posts_seq: seq - 1 }))
      const ansId = `ans-${i}`
      rows.push(mk(ansId, seq++, "answer", "described", { selection_ref: sAct, root: rid, input_refs: [rid] }))
      rows.push(mk(`out-${i}`, seq++, "outcome", "person", { r: 0, input_refs: [rid, ansId] }))
    }

    const head = seq - 1
    const checkCells = ["call/obs|task", "call/noop_obs|task"]
    const withPsi = foldFrom(rows, checkCells, head, head, { psi: true })
    const withoutPsi = foldFrom(rows, checkCells, head, head)
    expect(withPsi[0]!.alpha).toBe(withoutPsi[0]!.alpha)
    expect(withPsi[0]!.beta).toBe(withoutPsi[0]!.beta)
    expect(withPsi[0]!.ig ?? 0).toBeGreaterThan(0)
    expect(withPsi[1]!.ig ?? 0).toBe(0)

    // Verify V1 selection exactness: record a selection with exact folded posts (at as_of_seq=1_000_000, atSeq=head)
    const foldedV1 = foldFrom(rows, checkCells, 1_000_000, head, { psi: true })
    const selCheck = mk("sel-v1", seq++, "selection", "walk", {
      arm: "treated",
      a: "call/obs",
      root: "ep-0",
      cell: checkCells[0],
      cands: checkCells.map((c) => ({ id: c.split("|")[0], kind: "call", root: "ep-0", ctx: "task" })),
      posts: foldedV1.map((p) => ({ alpha: p.alpha, beta: p.beta, ...(p.ig !== undefined ? { ig: p.ig } : {}) })),
      posts_seq: head,
    })
    const v1 = verifySelections([...rows, selCheck], [selCheck])
    expect(v1.checked).toBe(1)
    expect(v1.mismatches).toHaveLength(0)
  })
})
