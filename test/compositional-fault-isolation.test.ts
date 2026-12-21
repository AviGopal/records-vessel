// SPDX-License-Identifier: MIT
import { describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

describe("Compositional fault isolation & per-schema confidence lifecycle", () => {
  test("[MUST-FAIL] succeeded nested template_ref takes 0 mechanical debit when downstream step fails, and accrues own stats across nested runs", async () => {
    const F = await import("../src/fold")
    type Row = import("../src/store").Row
    const rows: Row[] = []
    let seq = 0
    const add = (shape: string, role: string, extra: Record<string, unknown> = {}): Row => {
      const r: Row = {
        shape,
        role,
        writer: role === "owner" ? "owner" : role === "person" ? "person" : "walk-vessel",
        id: `r-${++seq}`,
        seq,
        t: new Date(1_700_000_000_000 + seq * 1000).toISOString(),
        input_refs: [],
        ...extra,
      }
      rows.push(r)
      return r
    }

    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 12, w_check: 0.5, w_use_win: 0.2 })
    const tplChild = add("activity_template", "walk", { sig: { in: ["world_changed"], out: ["fileContent"] }, calls: [{ shape: "fs_read", pointer: { path: "/a" } }] })
    const tplParent = add("activity_template", "walk", {
      sig: { in: ["world_changed"], out: ["fileContent"] },
      calls: [
        { shape: "activity_template", pointer: { template_ref: tplChild.id } },
        { shape: "fs_read", pointer: { path: "/missing" } },
      ],
    })

    // Episode 1: parent runs child (ENDS cleanly) then fails mechanically at step 2
    const w1 = add("world_changed", "person", { what: "task 1" })
    const s1 = add("selection", "walk", { arm: "treated", root: w1.id, a: `run/${tplParent.id}`, cell: `run/${tplParent.id}|world_changed`, pool_refs: [w1.id] })
    add("hop", "walk", { phase: "started", kind: "run", call_id: "c-child-1", selection_ref: s1.id, pointer_type: "activity_template", template_ref: tplChild.id })
    add("hop", "walk", { phase: "ended", kind: "run", call_id: "c-child-1", selection_ref: s1.id, pointer_type: "activity_template", template_ref: tplChild.id, output: { ok: true } })
    add("hop", "walk", { phase: "started", kind: "run", call_id: "c-step2-1", selection_ref: s1.id, pointer_type: "fs_read" })
    add("failure", "walk", { call_id: "c-step2-1", selection_ref: s1.id, status: 404, blames: "request", body: "not found" })

    const statsAfterFail = F.allTemplateOwnStats(rows, seq, seq)
    const childStat1 = statsAfterFail.get(tplChild.id)!
    const parentStat1 = statsAfterFail.get(tplParent.id)!
    expect(parentStat1.beta).toBeGreaterThan(1.5)
    expect(childStat1.beta).toBe(1) // zero mechanical debit on succeeded child hop!
    expect(childStat1.alpha).toBeGreaterThan(1) // credited for clean nested hop completion

    // Episode 2: parent runs child and both succeed -> outcome r=1 credits both parent and nested child
    const w2 = add("world_changed", "person", { what: "task 2" })
    const s2 = add("selection", "walk", { arm: "treated", root: w2.id, a: `run/${tplParent.id}`, cell: `run/${tplParent.id}|world_changed`, pool_refs: [w2.id] })
    add("hop", "walk", { phase: "started", kind: "run", call_id: "c-child-2", selection_ref: s2.id, pointer_type: "activity_template", template_ref: tplChild.id })
    add("hop", "walk", { phase: "ended", kind: "run", call_id: "c-child-2", selection_ref: s2.id, pointer_type: "activity_template", template_ref: tplChild.id, output: { ok: true } })
    const out2 = add("fileContent", "walk", { selection_ref: s2.id, call_id: "c-step2-2", input_refs: [w2.id] })
    const sAns2 = add("selection", "walk", { arm: "treated", root: w2.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|fileContent", pool_refs: [w2.id] })
    const ans2 = add("answer", "described", { selection_ref: sAns2.id, text: "done", uses: [out2.id], input_refs: [w2.id, out2.id] })
    add("outcome", "person", { r: 1, input_refs: [ans2.id] })

    const statsAfterWin = F.allTemplateOwnStats(rows, seq, seq)
    expect(statsAfterWin.get(tplChild.id)!.alpha).toBeGreaterThan(childStat1.alpha)
    expect(statsAfterWin.get(tplChild.id)!.n).toBeGreaterThanOrEqual(2)
  })

  test("[MUST-FAIL] outcome r=0 applies inverse-precision blame so high-confidence building blocks stay stable while unproven seams absorb blame (0 V1 mismatches)", async () => {
    const F = await import("../src/fold")
    type Row = import("../src/store").Row
    const rows: Row[] = []
    let seq = 0
    const add = (shape: string, role: string, extra: Record<string, unknown> = {}): Row => {
      const r: Row = {
        shape,
        role,
        writer: role === "owner" ? "owner" : role === "person" ? "person" : "walk-vessel",
        id: `ip-${++seq}`,
        seq,
        t: new Date(1_700_000_000_000 + seq * 1000).toISOString(),
        input_refs: [],
        ...extra,
      }
      rows.push(r)
      return r
    }

    add("arm", "owner", { vessel_id: "walk-vessel", arm: "treated", as_of_seq: 999999 })
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 12, w_check: 0.5, w_use_win: 0 })
    const tplProven = add("activity_template", "walk", { sig: { in: ["world_changed"], out: ["obsA"] }, calls: [{ shape: "probe_a", pointer: {} }] })

    // Build high confidence on tplProven over 10 independent winning episodes
    for (let i = 0; i < 10; i++) {
      const w = add("world_changed", "person", { what: `win ${i}` })
      const sRun = add("selection", "walk", { arm: "treated", root: w.id, a: `run/${tplProven.id}`, cell: `run/${tplProven.id}|world_changed`, pool_refs: [w.id] })
      const obs = add("obsA", "walk", { selection_ref: sRun.id, call_id: `ca-${i}`, input_refs: [w.id] })
      const sAns = add("selection", "walk", { arm: "treated", root: w.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|obsA", pool_refs: [w.id] })
      const ans = add("answer", "described", { selection_ref: sAns.id, text: "ok", uses: [obs.id], input_refs: [w.id, obs.id] })
      add("outcome", "person", { r: 1, input_refs: [ans.id] })
    }

    const [beforeProven] = F.foldFrom(rows, [`run/${tplProven.id}|world_changed`], seq, seq)
    expect(beforeProven.alpha).toBeCloseTo(1 + 10 * 0.7, 5)
    expect(beforeProven.beta).toBeCloseTo(1, 5)

    // Compose proven building block + brand-new unproven call/new_step, then reject with outcome r=0
    const wNew = add("world_changed", "person", { what: "composed task" })
    const sRunNew = add("selection", "walk", {
      arm: "treated",
      root: wNew.id,
      a: `run/${tplProven.id}`,
      cell: `run/${tplProven.id}|world_changed`,
      cands: [{ id: `run/${tplProven.id}`, root: wNew.id }],
      posts: [{ alpha: beforeProven.alpha, beta: beforeProven.beta }],
      posts_seq: seq,
      pool_refs: [wNew.id],
    })
    const obsA = add("obsA", "walk", { selection_ref: sRunNew.id, call_id: "ca-new", input_refs: [wNew.id] })
    const sNewStep = add("selection", "walk", { arm: "treated", root: wNew.id, a: "call/new_step", cell: "call/new_step|obsA", pool_refs: [wNew.id], input_refs: [wNew.id, obsA.id] })
    const obsB = add("obsB", "walk", { selection_ref: sNewStep.id, call_id: "cb-new", input_refs: [wNew.id, obsA.id] })
    const sAnsNew = add("selection", "walk", { arm: "treated", root: wNew.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|obsB", pool_refs: [wNew.id] })
    const ansNew = add("answer", "described", { selection_ref: sAnsNew.id, text: "wrong new seam", uses: [obsB.id], input_refs: [wNew.id, obsB.id] })
    add("outcome", "person", { r: 0, input_refs: [ansNew.id] })

    const [afterProven, afterNewStep] = F.foldFrom(rows, [`run/${tplProven.id}|world_changed`, "call/new_step|obsA"], seq, seq)
    const provenBetaDelta = afterProven.beta - beforeProven.beta
    const newStepBetaDelta = afterNewStep.beta - 1
    expect(newStepBetaDelta).toBeCloseTo(1, 5)
    expect(provenBetaDelta).toBeLessThan(0.25)
    expect(afterProven.alpha / (afterProven.alpha + afterProven.beta)).toBeGreaterThan(0.85)

    // Verify V1 deterministic refold has 0 mismatches
    const v1 = F.verifySelections(rows, [sRunNew])
    expect(v1.checked).toBe(1)
    expect(v1.mismatches).toEqual([])
  })

  test("[MUST-FAIL] per-schema confidence tracks wins/losses, supersedes replaces old schema, and collapsed schemas prune out of shared()", async () => {
    const dir = mkdtempSync(join(tmpdir(), "records-fault-iso-"))
    const script = `
      import * as store from "./src/store";
      import * as F from "./src/fold";
      store.write({ shape: "arm", vessel_id: "walk-vessel", arm: "treated", as_of_seq: 999999, input_refs: [] }, "owner", "owner");
      store.write({ shape: "credits", target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 12, w_check: 0.5, w_use_win: 0.2, input_refs: [] }, "owner", "owner");
      const sCoin = store.write({ shape: "selection", arm: "treated", a: "produce/shape_schema/open/ch1", cell: "produce/shape_schema/open/ch1|gap", pool_refs: [], input_refs: [] }, "walk-vessel", "walk").body;
      store.write({ shape: "shape_schema", target: "broad_s", selection_ref: sCoin.id, inputs: ["world_changed"], schema: { type: "object", properties: { a: { type: "string" } } }, input_refs: [] }, "described-shape-vessel", "described");
      store.write({ shape: "shape_schema", target: "narrow_s", supersedes: "broad_s", selection_ref: sCoin.id, inputs: ["world_changed"], schema: { type: "object", properties: { a: { type: "string" } } }, input_refs: [] }, "described-shape-vessel", "described");
      store.write({ shape: "shape_schema", target: "noisy_s", selection_ref: sCoin.id, inputs: ["world_changed"], schema: { type: "object", properties: { b: { type: "string" } } }, input_refs: [] }, "described-shape-vessel", "described");
      store.write({ shape: "activity_template", sig: { in: ["noisy_s"], out: ["fileContent"] }, calls: [{ shape: "fs_read", pointer: { path: "{{ sig.in[0].b }}" } }], selection_ref: sCoin.id, input_refs: [] }, "walk-vessel", "walk");
      for (let i = 0; i < 8; i++) {
        const w = store.write({ shape: "world_changed", what: "ep " + i, input_refs: [] }, "person", "person").body;
        const sInt = store.write({ shape: "selection", arm: "treated", root: w.id, a: "produce/interpolate/world_changed/ch1", cell: "produce/interpolate/world_changed/ch1|world_changed", pool_refs: [w.id], input_refs: [] }, "walk-vessel", "walk").body;
        store.write({ shape: "noisy_s", b: "junk", selection_ref: sInt.id, root: w.id, input_refs: [w.id] }, "described-shape-vessel", "described");
        const sAns = store.write({ shape: "selection", arm: "treated", root: w.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed", pool_refs: [w.id], input_refs: [] }, "walk-vessel", "walk").body;
        const ans = store.write({ shape: "answer", text: "done", selection_ref: sAns.id, root: w.id, input_refs: [w.id] }, "described-shape-vessel", "described").body;
        store.write({ shape: "outcome", r: 1, input_refs: [ans.id] }, "person", "person");
      }
      const schemaStats = F.allSchemaOwnStats(store.rows, store.lastSeq(), store.lastSeq());
      const wWin = store.write({ shape: "world_changed", what: "tpl-win", kind: "ui", input_refs: [] }, "person", "person").body;
      const sCall = store.write({ shape: "selection", arm: "treated", root: wWin.id, a: "call/fs_read", cell: "call/fs_read|world_changed", pool_refs: [wWin.id], input_refs: [] }, "walk-vessel", "walk").body;
      store.write({ shape: "hop", call_id: "c-fs-1", phase: "started", kind: "call", selection_ref: sCall.id, pointer_type: "fs_read", input_refs: [sCall.id] }, "walk-vessel", "walk");
      store.write({ shape: "hop", call_id: "c-fs-1", phase: "ended", kind: "call", selection_ref: sCall.id, pointer_type: "fs_read", output: { shape: "fileContent", content: "ok" }, input_refs: [sCall.id] }, "walk-vessel", "walk");
      const sAnsT = store.write({ shape: "selection", arm: "treated", root: wWin.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed", pool_refs: [wWin.id], input_refs: [] }, "walk-vessel", "walk").body;
      const ansT = store.write({ shape: "answer", text: "ok", selection_ref: sAnsT.id, root: wWin.id, input_refs: [wWin.id] }, "described-shape-vessel", "described").body;
      store.write({ shape: "outcome", r: 1, input_refs: [ansT.id] }, "person", "person");
      const tBroad = store.write({ shape: "activity_template", sig: { in: ["world_changed"], out: ["fileContent"] }, calls: [{ shape: "fs_read", pointer: { path: "a.ts" } }], selection_ref: sCoin.id, root: wWin.id, input_refs: [wWin.id] }, "walk-vessel", "walk").body;
      const tWrap = store.write({ shape: "activity_template", sig: { in: ["world_changed"], out: ["fileContent"] }, calls: [{ shape: "activity_template", pointer: { template_ref: tBroad.id } }], selection_ref: sCoin.id, root: wWin.id, input_refs: [wWin.id] }, "walk-vessel", "walk").body;
      const tNarrow = store.write({ shape: "activity_template", supersedes: [tBroad.id], sig: { in: ["world_changed"], out: ["fileContent"], where: [{ kind: "ui" }] }, calls: [{ shape: "fs_read", pointer: { path: "a.ts" } }], selection_ref: sCoin.id, root: wWin.id, input_refs: [wWin.id] }, "walk-vessel", "walk").body;
      const ep = store.episodes("walk-vessel");
      const sharedSchemaTargets = ep.shared.filter((r) => r.shape === "shape_schema" && r.role === "described").map((r) => String(r.target));
      const sharedTplIds = ep.shared.filter((r) => r.shape === "activity_template").map((r) => r.id);
      console.log(JSON.stringify({ noisy: schemaStats.get("noisy_s"), sharedSchemaTargets, sharedTplIds, tBroadId: tBroad.id, tWrapId: tWrap.id, tNarrowId: tNarrow.id }));
    `
    try {
      const proc = Bun.spawn([process.execPath, "-e", script], {
        cwd: join(import.meta.dir, ".."),
        env: {
          ...process.env,
          RECORDS_DATA_DIR: dir,
          RECORDS_VESSEL_ID: "records-test",
          RECORDS_PORT: "1",
          DISCOVERY_URL: "http://127.0.0.1:1",
          RECORDS_ENDPOINT: "http://127.0.0.1:1",
          IDENTITY_VESSEL_URL: "http://127.0.0.1:1",
          METABOB_API_KEY: "test-key",
        },
        stdout: "pipe",
        stderr: "pipe",
      })
      const outText = await new Response(proc.stdout).text()
      const errText = await new Response(proc.stderr).text()
      const rc = await proc.exited
      expect({ rc, errText }).toEqual({ rc: 0, errText: "" })
      const lastLine = outText.trim().split(/\r?\n/).at(-1) ?? "{}"
      const parsed = JSON.parse(lastLine) as { noisy?: { n: number; beta: number }; sharedSchemaTargets: string[]; sharedTplIds: string[]; tBroadId: string; tWrapId: string; tNarrowId: string }
      expect(parsed.noisy?.n).toBe(8)
      expect(parsed.noisy!.beta).toBeGreaterThan(4)
      expect(parsed.sharedSchemaTargets).toContain("narrow_s")
      expect(parsed.sharedSchemaTargets).not.toContain("broad_s")
      expect(parsed.sharedSchemaTargets).not.toContain("noisy_s")
      expect(parsed.sharedTplIds).toContain(parsed.tNarrowId)
      expect(parsed.sharedTplIds).not.toContain(parsed.tBroadId)
      expect(parsed.sharedTplIds).not.toContain(parsed.tWrapId)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("psi does not leak across distinct moves of the same kind, and unobserved run/<tpl> inherits call-kind prior", async () => {
    const F = await import("../src/fold")
    type Row = import("../src/store").Row
    const rows: Row[] = []
    let seq = 0
    const add = (shape: string, role: string, extra: Record<string, unknown> = {}): Row => {
      seq += 1
      const r = {
        id: `r-${seq}`,
        seq,
        t: new Date(1700000000000 + seq * 1000).toISOString(),
        shape,
        role,
        writer: role === "owner" ? "owner" : role === "person" ? "u1" : "walk-vessel",
        input_refs: [],
        ...extra,
      } as unknown as Row
      rows.push(r)
      return r
    }
    add("arm", "owner", { vessel_id: "walk-vessel", arm: "treated", as_of_seq: 999999 })
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 12, prior_count: 4 })
    for (let ep = 1; ep <= 3; ep++) {
      const w = add("world_changed", "person", { what: `dish ${ep}` })
      const sCall = add("selection", "walk", { arm: "treated", root: w.id, a: "call/chop", cell: "call/chop|request,asker:person", pool_refs: [w.id] })
      const out = add("chopped", "walk", { root: w.id, selection_ref: sCall.id, call_id: `c-${ep}`, input_refs: [w.id] })
      const sAns = add("selection", "walk", { arm: "treated", root: w.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|chopped,world_changed,asker:person", pool_refs: [w.id] })
      const ans = add("answer", "described", { root: w.id, selection_ref: sAns.id, text: "ready", input_refs: [w.id, out.id], uses: [out.id] })
      add("outcome", "person", { r: 1, input_refs: [w.id, ans.id] })
    }
    const [pInterp, pRun] = F.foldFrom(
      rows,
      ["produce/interpolate/world_changed/ch1|world_changed,asker:person", "run/tpl-1|coord,asker:person"],
      seq,
      seq,
      { psi: true },
    )
    // Unobserved produce/interpolate must NOT inherit produce/answer's psi["answer"]
    expect(pInterp!.psi).toEqual({})
    // First-ever run/<tpl> inherits call-kind reliability when no run/* has history yet
    expect(pRun!.from).toBe("kind")
    expect(pRun!.alpha).toBeGreaterThan(2)
    expect(pRun!.beta).toBe(1)
    expect(pRun!.psi).toEqual({})
  })

  test("[MUST-FAIL] pre-consumer incubation grace, constituent-step prior for unobserved run/<tpl>, and ms duration index", async () => {
    const F = await import("../src/fold")
    type Row = import("../src/store").Row
    const rows: Row[] = []
    let seq = 0
    let clockMs = 1_700_000_000_000
    const add = (shape: string, role: string, extra: Record<string, unknown> = {}, dtMs = 1000): Row => {
      seq += 1
      clockMs += dtMs
      const r = {
        id: `m-${seq}`,
        seq,
        t: new Date(clockMs).toISOString(),
        shape,
        role,
        writer: role === "owner" ? "owner" : role === "person" ? "u1" : "walk-vessel",
        input_refs: [],
        ...extra,
      } as unknown as Row
      rows.push(r)
      return r
    }

    add("arm", "owner", { vessel_id: "walk-vessel", arm: "treated", as_of_seq: 999999 })
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 12, w_check: 0.5, w_use_win: 0.2, prior_count: 4 })
    add("shape_schema", "owner", { target: "outcome", variant: "", retired: true, description: "Retired bootstrap schema.", schema: { type: "object" }, inputs: [{ shape: "owner_template_seed" }] })
    expect(F.outcomeSchemaOf(rows)).toBeUndefined()
    const chFast = add("channel", "owner", { calls: [{ pointer: { type: "llm_completion", model: "fast" } }] })
    const chSlow = add("channel", "owner", { calls: [{ pointer: { type: "llm_completion", model: "slow" } }] })
    const sCoin = add("selection", "walk", { arm: "treated", a: `produce/shape_schema/open/${chFast.id}`, cell: `produce/shape_schema/open/${chFast.id}|gap`, pool_refs: [] })
    add("shape_schema", "described", { target: "coord_s", selection_ref: sCoin.id, inputs: ["world_changed"], schema: { type: "object", properties: { k: { type: "string" } } } })

    // 1. Pre-consumer incubation grace: coord_s emitted before any template/schema consumes it incurs 0 unconsumed-proj debit
    const wInc = add("world_changed", "person", { what: "ep 1" })
    const sInt1 = add("selection", "walk", { arm: "treated", root: wInc.id, a: `produce/interpolate/world_changed/${chFast.id}`, cell: `produce/interpolate/world_changed/${chFast.id}|world_changed,asker:person`, pool_refs: [wInc.id] })
    add("hop", "walk", { phase: "started", kind: "produce", call_id: "c-fast-1", selection_ref: sInt1.id, pointer_type: "interpolate" }, 100)
    add("coord_s", "described", { root: wInc.id, selection_ref: sInt1.id, k: "v1", input_refs: [wInc.id] }, 100)
    add("hop", "walk", { phase: "ended", kind: "produce", call_id: "c-fast-1", selection_ref: sInt1.id, output: {} }, 7900) // dt = 8000ms

    // Also record slow channel hop duration (135000ms) on produce/request
    const sReqSlow = add("selection", "walk", { arm: "treated", root: wInc.id, a: `produce/request/${chSlow.id}`, cell: `produce/request/${chSlow.id}|world_changed,asker:person`, pool_refs: [wInc.id] })
    add("hop", "walk", { phase: "started", kind: "produce", call_id: "c-slow-1", selection_ref: sReqSlow.id, pointer_type: "request" }, 100)
    add("hop", "walk", { phase: "ended", kind: "produce", call_id: "c-slow-1", selection_ref: sReqSlow.id, output: {} }, 135000)

    // Good tool wins 4x while unrelated bad tool fails 4x
    for (let i = 0; i < 4; i++) {
      const wg = add("world_changed", "person", { what: `good ${i}` })
      const sg = add("selection", "walk", { arm: "treated", root: wg.id, a: "call/good_tool", cell: "call/good_tool|request,asker:person", pool_refs: [wg.id] })
      const og = add("goodOut", "walk", { root: wg.id, selection_ref: sg.id, call_id: `cg-${i}`, input_refs: [wg.id] })
      const sa = add("selection", "walk", { arm: "treated", root: wg.id, a: `produce/answer/${chFast.id}`, cell: `produce/answer/${chFast.id}|goodOut,asker:person`, pool_refs: [wg.id] })
      const ans = add("answer", "described", { root: wg.id, selection_ref: sa.id, text: "ok", uses: [og.id], input_refs: [wg.id, og.id] })
      add("outcome", "person", { r: 1, input_refs: [wg.id, ans.id] })

      const sb = add("selection", "walk", { arm: "treated", root: wg.id, a: "call/bad_tool", cell: "call/bad_tool|request,asker:person", pool_refs: [wg.id] })
      add("failure", "walk", { selection_ref: sb.id, call_id: `cb-${i}`, status: 422, blames: "request" })
    }
    const sAnsInc = add("selection", "walk", { arm: "treated", root: wInc.id, a: `produce/answer/${chFast.id}`, cell: `produce/answer/${chFast.id}|world_changed,asker:person`, pool_refs: [wInc.id] })
    const ansInc = add("answer", "described", { root: wInc.id, selection_ref: sAnsInc.id, text: "done", input_refs: [wInc.id] })
    add("outcome", "person", { r: 1, input_refs: [wInc.id, ansInc.id] })

    expect(F.allSchemaOwnStats(rows, seq, seq).get("coord_s")).toBeUndefined()

    // 2. Once a template consuming coord_s exists:
    //    (a) unobserved run/<tpl> inherits constituent call/good_tool (uncontaminated by call/bad_tool!)
    //    (b) subsequent unconsumed coord_s DOES incur unconsumed-proj debit
    const tpl = add("activity_template", "walk", { sig: { in: ["coord_s"], out: ["goodOut"] }, calls: [{ shape: "good_tool", pointer: { k: "{{ sig.in[0].k }}" } }] })
    const [pRunTpl, pFastReq, pSlowAns] = F.foldFrom(
      rows,
      [`run/${tpl.id}|coord_s,asker:person`, `produce/request/${chFast.id}|world_changed,asker:person`, `produce/answer/${chSlow.id}|world_changed,asker:person`],
      seq,
      seq,
      { psi: true },
    )
    expect(pRunTpl!.from).toBe("kind")
    expect(pRunTpl!.alpha).toBeGreaterThan(3)
    expect(pRunTpl!.beta).toBe(1)
    // 3. Duration ms transfers via byChannel across produce/* moves, and is omitted when asOf === 0
    expect(pFastReq!.ms).toBe(8000)
    expect(pSlowAns!.ms).toBe(135000)
    const [pFrozen] = F.foldFrom(rows, [`produce/request/${chFast.id}|world_changed,asker:person`], 0, seq, { psi: true })
    expect(pFrozen!.ms).toBeUndefined()

    const wPost = add("world_changed", "person", { what: "ep post tpl" })
    const sInt2 = add("selection", "walk", { arm: "treated", root: wPost.id, a: `produce/interpolate/world_changed/${chFast.id}`, cell: `produce/interpolate/world_changed/${chFast.id}|world_changed,asker:person`, pool_refs: [wPost.id] })
    add("coord_s", "described", { root: wPost.id, selection_ref: sInt2.id, k: "unused", input_refs: [wPost.id] })
    const sAns2 = add("selection", "walk", { arm: "treated", root: wPost.id, a: `produce/answer/${chFast.id}`, cell: `produce/answer/${chFast.id}|world_changed,asker:person`, pool_refs: [wPost.id] })
    const ans2 = add("answer", "described", { root: wPost.id, selection_ref: sAns2.id, text: "done", input_refs: [wPost.id] })
    add("outcome", "person", { r: 1, input_refs: [wPost.id, ans2.id] })
    const postStat = F.allSchemaOwnStats(rows, seq, seq).get("coord_s")
    expect(postStat?.n).toBe(1)
    expect(postStat!.beta).toBeGreaterThan(1)

    // 4. Declined produce/interpolate hop with output { declined: true, shape: "interpolate" } must NOT pollute psi, ms, or inherit byKind("produce")
    const wDecl = add("world_changed", "person", { what: "unrelated ask" })
    const sDecl = add("selection", "walk", { arm: "treated", root: wDecl.id, a: `produce/interpolate/world_changed/${chSlow.id}`, cell: `produce/interpolate/world_changed/${chSlow.id}|world_changed,asker:person`, pool_refs: [wDecl.id] })
    add("hop", "walk", { phase: "started", kind: "produce", call_id: "c-decl-1", selection_ref: sDecl.id, pointer_type: "interpolate" }, 100)
    add("hop", "walk", { phase: "ended", kind: "produce", call_id: "c-decl-1", selection_ref: sDecl.id, output: { declined: true, shape: "interpolate", why: "empty items" } }, 900)
    const [pDecl] = F.foldFrom(rows, [`produce/interpolate/world_changed/${chSlow.id}|world_changed,asker:person`], seq, seq, { psi: true })
    expect(pDecl!.psi).toEqual({})
    expect(pDecl!.from).toBe("none")
    expect(pDecl!.alpha).toBe(1)
    expect(pDecl!.beta).toBe(1)
    expect(pDecl!.ms).toBe(135000)
  })

  test("[MUST-FAIL] isValidOpenSchema rejects invalid legacy targets/inputs and r=0 / post-grace unconsumed schemas retire via negative lift", async () => {
    const { isValidOpenSchema } = await import("../src/asks")
    const F = await import("../src/fold")
    expect(isValidOpenSchema({ shape: "shape_schema", target: "llm_completion", inputs: ["world_changed"] })).toBe(false)
    expect(isValidOpenSchema({ shape: "shape_schema", target: "hop_execution_lane", inputs: ["hop"] })).toBe(false)
    expect(isValidOpenSchema({ shape: "shape_schema", target: "selection_strand_digest", inputs: ["selection"] })).toBe(false)
    expect(isValidOpenSchema({ shape: "shape_schema", target: "unscoped_triage", inputs: [{ shape: "gap" }] })).toBe(false)
    expect(isValidOpenSchema({ shape: "shape_schema", target: "hex_lane", inputs: ["6aa83b8971f493d126807fb2613e0c9b926320b55a67e6d85e39761e10fbb2bf"] })).toBe(false)
    expect(isValidOpenSchema({ shape: "shape_schema", target: "dead_end_proj", inputs: ["world_changed"] })).toBe(true)

    let seq = 0
    const rows: any[] = []
    const add = (shape: string, role: string, extra: Record<string, unknown> = {}) => {
      const r = { shape, id: `de-${++seq}`, seq, t: new Date(1_700_000_000_000 + seq * 1000).toISOString(), writer: role === "person" ? "kid-p" : role === "walk" ? "walk-vessel" : "owner", role, input_refs: [], ...extra }
      rows.push(r)
      return r
    }
    add("arm", "owner", { vessel_id: "walk-vessel", arm: "treated", as_of_seq: 999999 })
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 12, w_check: 0.5, w_use_win: 0.2, prior_count: 4 })
    add("shape_schema", "owner", { target: "outcome", variant: "", retired: true, description: "Retired bootstrap schema.", schema: { type: "object" }, inputs: [{ shape: "owner_template_seed" }] })
    expect(F.outcomeSchemaOf(rows)).toBeUndefined()
    const ch = add("channel", "owner", { calls: [{ pointer: { type: "llm_completion", model: "m1" } }] })
    const sCoin = add("selection", "walk", { arm: "treated", a: `produce/shape_schema/open/${ch.id}`, cell: `produce/shape_schema/open/${ch.id}|gap`, pool_refs: [] })
    add("shape_schema", "described", { target: "dead_end_proj", selection_ref: sCoin.id, inputs: ["world_changed"], schema: { type: "object", properties: { k: { type: "string" } } } })
    for (let i = 0; i < 8; i++) {
      const w = add("world_changed", "person", { what: `bad ${i}` })
      const sInt = add("selection", "walk", { arm: "treated", root: w.id, a: `produce/interpolate/world_changed/${ch.id}`, cell: `produce/interpolate/world_changed/${ch.id}|world_changed,asker:person`, pool_refs: [w.id] })
      add("dead_end_proj", "described", { root: w.id, selection_ref: sInt.id, k: "unused", input_refs: [w.id] })
      const sAns = add("selection", "walk", { arm: "treated", root: w.id, a: `produce/answer/${ch.id}`, cell: `produce/answer/${ch.id}|world_changed,asker:person`, pool_refs: [w.id] })
      const ans = add("answer", "described", { root: w.id, selection_ref: sAns.id, text: "wrong", input_refs: [w.id] })
      add("outcome", "person", { r: 0, input_refs: [w.id, ans.id] })
    }
    const stat = F.allSchemaOwnStats(rows, seq, seq).get("dead_end_proj")
    expect(stat).toBeDefined()
    expect(stat!.n).toBeGreaterThanOrEqual(6)
    const tot = stat!.alpha + stat!.beta, p = stat!.alpha / tot
    expect(p + 1.28155 * Math.sqrt((p * (1 - p)) / (tot + 1)) < 0.40).toBe(true)
  })
})
