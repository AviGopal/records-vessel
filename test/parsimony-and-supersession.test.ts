// SPDX-License-Identifier: MIT
import { describe, expect, test } from "bun:test"
import * as F from "../src/fold"
import type { Row } from "../src/store"

const T0 = Date.parse("2099-06-01T00:00:00Z")

const mkRows = () => {
  let seq = 0
  const rows: Row[] = []
  const add = (shape: string, role: string, fields: Record<string, unknown>, atOffsetMs = seq * 1000): Row => {
    const r = {
      shape,
      role,
      writer: role === "owner" ? "owner" : role === "detector" ? "horizon-vessel" : role === "person" ? "person-1" : "walk-vessel",
      id: `${shape}-${++seq}`,
      seq,
      t: new Date(T0 + atOffsetMs).toISOString(),
      input_refs: [],
      ...fields,
    } as Row
    rows.push(r)
    return r
  }
  return { rows, add, head: () => seq }
}

const seedBase = (add: ReturnType<typeof mkRows>["add"], extraCredits: Record<string, unknown> = {}) => {
  add("arm", "owner", { vessel_id: "walk-vessel", arm: "treated", as_of_seq: 1_000_000 })
  add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 12, w_check: 0.5, prior_count: 4, ...extraCredits })
  add("shape_schema", "owner", { target: "request", inputs: [{ shape: "world_changed", ask: true }], schema: { type: "object" } })
  add("shape_schema", "owner", { target: "outcome", inputs: ["world_changed"], context: ["answer", "due"] })
  add("shape_schema", "owner", { target: "answer", inputs: ["world_changed"] })
}

describe("unanswered detector supersessions and r=1 episode parsimony", () => {
  test("[MUST-FAIL] unanswered detector r 0 outcome on a worked detector ask debits treated non-failed selections proportionally, strips false call-kind halo from uncited side-calls, and refuses untouched/failed-only outage ticks", () => {
    const { rows, add, head } = mkRows()
    seedBase(add)

    // Seed strong call-kind wins so an ungraded call/* would otherwise inherit high alpha from "kind"
    for (let i = 0; i < 6; i++) {
      const w = add("world_changed", "detector", { what: `good-${i}` })
      const s = add("selection", "walk", { arm: "treated", root: w.id, a: "call/fast_fanout", cell: "call/fast_fanout|world_changed,asker:detector", pool_refs: [w.id] })
      const out = add("fanoutResult", "walk", { selection_ref: s.id, call_id: `cf-${i}`, input_refs: [w.id] })
      const sAns = add("selection", "walk", { arm: "treated", root: w.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed,asker:detector", pool_refs: [w.id] })
      const ans = add("answer", "described", { selection_ref: sAns.id, root: w.id, input_refs: [w.id, out.id], uses: [out.id], text: "ok" })
      add("outcome", "detector", { r: 1, root: w.id, input_refs: [w.id, ans.id], evidence_refs: [ans.id] })
    }

    // Worked detector ask: 1x call/fast_fanout + 3x produce/request/ch1 + 3x call/janitor_noop (M = 7), no answer
    const ask = add("world_changed", "detector", { what: "timed-out-feed" })
    const sFast = add("selection", "walk", { arm: "treated", root: ask.id, a: "call/fast_fanout", cell: "call/fast_fanout|world_changed,asker:detector", pool_refs: [ask.id] })
    add("fanoutResult", "walk", { selection_ref: sFast.id, call_id: "cf-to", input_refs: [ask.id] })
    for (let i = 0; i < 3; i++) {
      const sReq = add("selection", "walk", { arm: "treated", root: ask.id, a: "produce/request/ch1", cell: "produce/request/ch1|world_changed,asker:detector", pool_refs: [ask.id] })
      const req = add("request", "described", { selection_ref: sReq.id, root: ask.id, input_refs: [ask.id], pointer: { type: "janitor_noop" } })
      const sJan = add("selection", "walk", { arm: "treated", root: ask.id, a: "call/janitor_noop", cell: "call/janitor_noop|world_changed,asker:detector", from: req.id, pool_refs: [ask.id] })
      add("janitorResult", "walk", { selection_ref: sJan.id, call_id: `cj-${i}`, input_refs: [ask.id] })
    }
    const sup = add("outcome", "detector", { r: 0, root: ask.id, why: "superseded_novelty_ask", input_refs: [ask.id] })

    const h1 = head()
    const gs = F.grades(rows, h1, h1)
    expect(gs).toEqual(F.fresh.grades(rows, h1, h1))
    const supGrade = gs.find((g) => g.id === sup.id)
    expect(supGrade).toMatchObject({ ok: true, r: 0, by: "detector", deadline: false })

    const [pJan, pJanOther, pAns] = F.foldFrom(rows, [
      "call/janitor_noop|world_changed,asker:detector",
      "call/janitor_noop|other_ctx",
      "produce/answer/ch1|world_changed,asker:detector",
    ], h1, h1)
    expect(pJan!.beta).toBeGreaterThan(1.4) // 1 + 3/7 ~= 1.4286
    expect(pJanOther!.from).toBe("move")
    expect(pJanOther!.alpha).toBe(1)
    expect(pJanOther!.beta).toBeGreaterThan(1.4)
    expect(pAns!.beta).toBe(1) // never selected on the timeout

    // Untouched detector ask (0 selections) -> refused as "untreated", 0 cell debits
    const askEmpty = add("world_changed", "detector", { what: "empty-outage" })
    const supEmpty = add("outcome", "detector", { r: 0, root: askEmpty.id, why: "superseded_novelty_ask", input_refs: [askEmpty.id] })
    // Failed-only detector ask (only failed selections) -> refused as "untreated", 0 cell debits
    const askOutage = add("world_changed", "detector", { what: "failed-only-outage" })
    const sFail = add("selection", "walk", { arm: "treated", root: askOutage.id, a: "call/outage_only", cell: "call/outage_only|world_changed,asker:detector", pool_refs: [askOutage.id] })
    add("failure", "walk", { selection_ref: sFail.id, call_id: "cfail-1", status: 503, unserved: "llm_completion", blames: "callee" })
    const supOutage = add("outcome", "detector", { r: 0, root: askOutage.id, why: "superseded_novelty_ask", input_refs: [askOutage.id] })

    // Active person_wait -> refused as "person_wait"
    const askWait = add("world_changed", "detector", { what: "waiting-ask" })
    const sWorkW = add("selection", "walk", { arm: "treated", root: askWait.id, a: "call/wait_worker", cell: "call/wait_worker|world_changed,asker:detector", pool_refs: [askWait.id] })
    const sWaitF = add("selection", "walk", { arm: "treated", root: askWait.id, a: "call/git_land", cell: "call/git_land|world_changed,asker:detector", pool_refs: [askWait.id] })
    add("failure", "walk", { selection_ref: sWaitF.id, call_id: "cw-1", status: 409, waits_for: "person", blames: "callee" })
    const supWait = add("outcome", "detector", { r: 0, root: askWait.id, why: "superseded_novelty_ask", input_refs: [askWait.id] })
    void sWorkW

    // Later person verdict on ask -> overtakes the unanswered detector r=0 ("person_later")
    const askLate = add("world_changed", "detector", { what: "overtaken-ask" })
    add("selection", "walk", { arm: "treated", root: askLate.id, a: "call/overtaken_tool", cell: "call/overtaken_tool|world_changed,asker:detector", pool_refs: [askLate.id] })
    const supLate = add("outcome", "detector", { r: 0, root: askLate.id, why: "superseded_novelty_ask", input_refs: [askLate.id] })
    add("outcome", "person", { r: 1, input_refs: [askLate.id] })

    const h2 = head()
    const gs2 = F.grades(rows, h2, h2)
    expect(gs2.find((g) => g.id === supEmpty.id)).toMatchObject({ ok: false, refused: "untreated" })
    expect(gs2.find((g) => g.id === supOutage.id)).toMatchObject({ ok: false, refused: "untreated" })
    expect(gs2.find((g) => g.id === supWait.id)).toMatchObject({ ok: false, refused: "person_wait" })
    expect(gs2.find((g) => g.id === supLate.id)).toMatchObject({ ok: false, refused: "person_later" })

    expect(gs2.find((g) => g.id === supEmpty.id)!.weights.size).toBe(0)
    expect(gs2.find((g) => g.id === supOutage.id)!.weights.size).toBe(0)
    expect(gs2.find((g) => g.id === supWait.id)!.weights.size).toBe(0)
    expect(gs2.find((g) => g.id === supLate.id)!.weights.size).toBe(0)

    const [pOutage, pWait] = F.foldFrom(rows, [
      "call/outage_only|world_changed,asker:detector",
      "call/wait_worker|world_changed,asker:detector",
    ], h2, h2)
    // Neither cell received any own grade; both remain at coarse "kind" backoff
    expect(pOutage!.from).toBe("kind")
    expect(pWait!.from).toBe("kind")
  })

  test("[MUST-FAIL] unanswered detector r 0 outcome propagates settled failed-root status to contextUseGrades, unconsumedSchemas, childEndedHops, and root: posteriors without leaking selection consumed_refs", () => {
    const { rows, add, head } = mkRows()
    seedBase(add, { w_use_win: 0.25 })

    // Coined schema with a consuming template so unconsumedSchemasOf is active
    const sCoin = add("selection", "walk", { arm: "treated", a: "produce/shape_schema/open/ch1", cell: "produce/shape_schema/open/ch1|gap" })
    add("shape_schema", "described", { selection_ref: sCoin.id, target: "scratch_note", inputs: ["world_changed"], schema: { type: "object", properties: { k: { type: "string" } } } })
    add("activity_template", "walk", { sig: { in: ["scratch_note"], out: ["out"] }, calls: [{ shape: "noop", pointer: { k: "{{ sig.in[0].k }}" } }] })

    // Another unrelated root whose artifact is referenced in the timed-out selection's input_refs
    const otherAsk = add("world_changed", "detector", { what: "other-root" })
    const sOther = add("selection", "walk", { arm: "treated", root: otherAsk.id, a: "call/other_op", cell: "call/other_op|world_changed,asker:detector", pool_refs: [otherAsk.id] })
    const otherArt = add("otherArtifact", "walk", { selection_ref: sOther.id, root: otherAsk.id, input_refs: [otherAsk.id] })

    // Timed-out root with an unconsumed coined schema + a failed parent run with a succeeded child hop + a janitor selection citing otherArt
    const ask = add("world_changed", "detector", { what: "timeout-prop" })
    const sInt = add("selection", "walk", { arm: "treated", root: ask.id, a: "produce/interpolate/world_changed/ch1", cell: "produce/interpolate/world_changed/ch1|world_changed,asker:detector", pool_refs: [ask.id] })
    add("scratch_note", "described", { selection_ref: sInt.id, root: ask.id, k: "unused", input_refs: [ask.id] })

    const tplChild = add("activity_template", "walk", { sig: { in: ["world_changed"], out: ["x"] }, calls: [{ shape: "a", pointer: {} }] })
    const tplParent = add("activity_template", "walk", { sig: { in: ["world_changed"], out: ["x"] }, calls: [{ shape: "activity_template", pointer: { template_ref: tplChild.id } }, { shape: "b", pointer: {} }] })
    const sParent = add("selection", "walk", { arm: "treated", root: ask.id, a: `run/${tplParent.id}`, cell: `run/${tplParent.id}|world_changed,asker:detector`, pool_refs: [ask.id] })
    add("hop", "walk", { phase: "started", kind: "run", call_id: "hc-1", selection_ref: sParent.id, pointer_type: "activity_template", template_ref: tplChild.id })
    add("hop", "walk", { phase: "ended", kind: "run", call_id: "hc-1", selection_ref: sParent.id, pointer_type: "activity_template", template_ref: tplChild.id, output: { ok: true } })
    add("failure", "walk", { selection_ref: sParent.id, call_id: "hb-1", status: 500, blames: "callee" })

    add("selection", "walk", { arm: "treated", root: ask.id, a: "call/janitor_noop", cell: "call/janitor_noop|world_changed,asker:detector", pool_refs: [ask.id], input_refs: [ask.id, otherArt.id, otherAsk.id] })
    add("outcome", "detector", { r: 0, root: ask.id, why: "superseded_novelty_ask", input_refs: [ask.id] })

    const h = head()
    const [pRoot, pOtherRoot] = F.foldFrom(rows, [
      `root:world_changed|asker:detector,id:${ask.id}`,
      `root:world_changed|asker:detector,id:${otherAsk.id}`,
    ], h, h)
    expect(pRoot!.beta).toBeGreaterThan(1)
    expect(pRoot!.beta).toBeGreaterThan(pOtherRoot!.beta)

    const ctxGrades = F.contextUseGrades(rows, h, h)
    expect(ctxGrades.some((g) => g.r === 0 && g.cells.has("context|call/janitor_noop|world_changed"))).toBe(true)
    expect(ctxGrades.some((g) => g.r === 0 && g.cells.has("context|call/other_op|world_changed"))).toBe(false)

    // unconsumedSchemasOf debits scratch_note on the failed timed-out root
    const schStats = F.allSchemaOwnStats(rows, h, h).get("scratch_note")
    expect(schStats?.beta).toBeGreaterThan(1)

    // childEndedHopsOf must NOT award r=1 credit to tplChild on a failed timed-out root
    const childStats = F.allTemplateOwnStats(rows, h, h).get(tplChild.id)
    expect(childStats?.alpha ?? 1).toBe(1)
  })

  test("[MUST-FAIL] r 1 parsimony preserves exact 1.0 and gamma weights on crisp 2-step, 1-exploratory-step, and sequential chain episodes, while discounting excess uncited waste and splitting independent parallel call/run fan-in", () => {
    const { rows, add, head } = mkRows()
    seedBase(add)
    const checkedSels: Row[] = []
    const recordSel = (root: string, a: string, cell: string, extra: Record<string, unknown> = {}) => {
      const pSeq = head()
      const [post] = F.foldFrom(rows, [cell], 1_000_000, pSeq)
      const s = add("selection", "walk", {
        arm: "treated",
        root,
        a,
        cell,
        pool_refs: [root],
        posts_seq: pSeq,
        cands: [{ id: a, root }],
        posts: [{ alpha: post!.alpha, beta: post!.beta }],
        ...extra,
      })
      checkedSels.push(s)
      return s
    }

    // Each sub-case uses a fresh store so byMove/byKind backoff does not mix alpha across scenarios.
    const runCrisp = () => {
      const w = mkRows()
      seedBase(w.add)
      const a = w.add("world_changed", "detector", { what: "crisp" })
      const s = w.add("selection", "walk", { arm: "treated", root: a.id, a: "call/crisp_tool", cell: "call/crisp_tool|w", pool_refs: [a.id] })
      const o = w.add("crispOut", "walk", { selection_ref: s.id, root: a.id, input_refs: [a.id] })
      const sa = w.add("selection", "walk", { arm: "treated", root: a.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|crisp", pool_refs: [a.id] })
      const ans = w.add("answer", "described", { selection_ref: sa.id, root: a.id, input_refs: [a.id, o.id], uses: [o.id], text: "ok" })
      w.add("outcome", "detector", { r: 1, root: a.id, input_refs: [a.id, ans.id], evidence_refs: [ans.id] })
      const h = w.head()
      return F.foldFrom(w.rows, ["produce/answer/ch1|crisp", "call/crisp_tool|w"], h, h)
    }
    const [pAns1, pTool1] = runCrisp()
    expect(pAns1!.alpha).toBeCloseTo(2, 9)
    expect(pTool1!.alpha).toBeCloseTo(1.7, 9)

    // 2. Crisp + 1 unconsumed exploratory call (U = 1, B_1 = 1 -> exact 1-step grace)
    const runExplore1 = () => {
      const w = mkRows()
      seedBase(w.add)
      const a = w.add("world_changed", "detector", { what: "explore1" })
      const sExp = w.add("selection", "walk", { arm: "treated", root: a.id, a: "call/fs_read", cell: "call/fs_read|explore1", pool_refs: [a.id] })
      w.add("fileContent", "walk", { selection_ref: sExp.id, root: a.id, input_refs: [a.id] })
      const s = w.add("selection", "walk", { arm: "treated", root: a.id, a: "call/exp_tool", cell: "call/exp_tool|w", pool_refs: [a.id] })
      const o = w.add("expOut", "walk", { selection_ref: s.id, root: a.id, input_refs: [a.id] })
      const sa = w.add("selection", "walk", { arm: "treated", root: a.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|explore1", pool_refs: [a.id] })
      const ans = w.add("answer", "described", { selection_ref: sa.id, root: a.id, input_refs: [a.id, o.id], uses: [o.id], text: "ok" })
      w.add("outcome", "detector", { r: 1, root: a.id, input_refs: [a.id, ans.id], evidence_refs: [ans.id] })
      const h = w.head()
      return { rows: w.rows, posts: F.foldFrom(w.rows, ["produce/answer/ch1|explore1", "call/exp_tool|w", "call/fs_read|explore1"], h, h), h }
    }
    const exp1 = runExplore1()
    expect(exp1.posts[0]!.alpha).toBeCloseTo(2, 9)
    expect(exp1.posts[1]!.alpha).toBeCloseTo(1.7, 9)
    expect(exp1.posts[2]!.beta).toBe(1)

    // 3. Sequential chain step1 -> step2 -> answer citing BOTH [out1, out2] (B_1 = 1)
    const runSeq = () => {
      const w = mkRows()
      seedBase(w.add)
      const a = w.add("world_changed", "detector", { what: "seq-chain" })
      const st1 = w.add("selection", "walk", { arm: "treated", root: a.id, a: "call/seq_step1", cell: "call/seq_step1|w", pool_refs: [a.id] })
      const so1 = w.add("seqOut1", "walk", { selection_ref: st1.id, root: a.id, input_refs: [a.id] })
      const st2 = w.add("selection", "walk", { arm: "treated", root: a.id, a: "call/seq_step2", cell: "call/seq_step2|w", pool_refs: [a.id], input_refs: [a.id, so1.id] })
      const so2 = w.add("seqOut2", "walk", { selection_ref: st2.id, root: a.id, input_refs: [a.id, so1.id] })
      const sa = w.add("selection", "walk", { arm: "treated", root: a.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|seq", pool_refs: [a.id] })
      const ans = w.add("answer", "described", { selection_ref: sa.id, root: a.id, input_refs: [a.id, so1.id, so2.id], uses: [so1.id, so2.id], text: "ok" })
      w.add("outcome", "detector", { r: 1, root: a.id, input_refs: [a.id, ans.id], evidence_refs: [ans.id] })
      const h = w.head()
      return F.foldFrom(w.rows, ["produce/answer/ch1|seq", "call/seq_step2|w"], h, h)
    }
    const [pAns3, pStep2] = runSeq()
    expect(pAns3!.alpha).toBeCloseTo(2, 9)
    expect(pStep2!.alpha).toBeCloseTo(1.7, 9)

    // 4. Bloated: 4 independent parallel call/run branches cited + 6 uncited side-selections (U = 6, B_1 = 4)
    const a4 = add("world_changed", "detector", { what: "bloated" })
    const parOuts: string[] = []
    for (let i = 0; i < 4; i++) {
      const sp = recordSel(a4.id, `call/par_${i}`, `call/par_${i}|w`)
      const op = add(`parOut${i}`, "walk", { selection_ref: sp.id, root: a4.id, input_refs: [a4.id] })
      parOuts.push(op.id)
    }
    for (let i = 0; i < 6; i++) {
      const su = recordSel(a4.id, `call/waste_${i}`, `call/waste_${i}|w`)
      add(`wasteOut${i}`, "walk", { selection_ref: su.id, root: a4.id, input_refs: [a4.id] })
    }
    const sa4 = recordSel(a4.id, "produce/answer/ch1", "produce/answer/ch1|bloated")
    const ans4 = add("answer", "described", { selection_ref: sa4.id, root: a4.id, input_refs: [a4.id, ...parOuts], uses: parOuts, text: "ok" })
    add("outcome", "detector", { r: 1, root: a4.id, input_refs: [a4.id, ans4.id], evidence_refs: [ans4.id] })

    // 5. Memo parity & V1 verification
    const h = head()
    expect(F.grades(rows, h, h)).toEqual(F.fresh.grades(rows, h, h))

    const [pAns4, pPar0] = F.foldFrom(rows, ["produce/answer/ch1|bloated", "call/par_0|w"], h, h)
    // Bloated: U=6 -> excessUncited=5, B_1=4 -> excessBranches=3, excess=8, epScale=1/3=0.3333
    // answer delta = 0.3333 (< 0.4), each par_i delta = (0.7/4)/3 = 0.05833 (< 0.1)
    expect(pAns4!.alpha - 1).toBeLessThan(0.4)
    expect(pPar0!.alpha - 1).toBeLessThan(0.1)

    // V1 selection exactness
    const v1 = F.verifySelections(rows, checkedSels)
    expect(v1.checked).toBe(checkedSels.length)
    expect(v1.mismatches).toEqual([])
  })

  test("[MUST-FAIL] retired outcome schema (outcomeSchemaOf === undefined) does not treat request/interpolate rows as prior answers or advance prevJudgedSeq", () => {
    const { rows, add, head } = mkRows()
    add("arm", "owner", { vessel_id: "walk-vessel", arm: "treated", as_of_seq: 1_000_000 })
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 12, w_check: 0.5, prior_count: 4 })
    add("shape_schema", "owner", { target: "request", inputs: [{ shape: "world_changed", ask: true }], schema: { type: "object" } })
    add("shape_schema", "owner", { target: "outcome", variant: "", retired: true, inputs: ["world_changed"], schema: { type: "object" } })
    expect(F.outcomeSchemaOf(rows)).toBeUndefined()

    // Case A1: worked detector ask with interpolate + request + janitor_noop (no answer) -> superseded_novelty_ask MUST be ok: true
    const askA = add("world_changed", "detector", { what: "retired-schema-timeout" })
    const sInt = add("selection", "walk", { arm: "treated", root: askA.id, a: "produce/interpolate/world_changed/ch1", cell: "produce/interpolate/world_changed/ch1|w", pool_refs: [askA.id] })
    add("coined_proj", "described", { selection_ref: sInt.id, root: askA.id, input_refs: [askA.id], k: "v" })
    const sReq = add("selection", "walk", { arm: "treated", root: askA.id, a: "produce/request/ch1", cell: "produce/request/ch1|w", pool_refs: [askA.id] })
    const req = add("request", "described", { selection_ref: sReq.id, root: askA.id, input_refs: [askA.id], pointer: { type: "janitor_noop" } })
    add("selection", "walk", { arm: "treated", root: askA.id, a: "call/janitor_noop", cell: "call/janitor_noop|w", from: req.id, pool_refs: [askA.id] })
    const supA = add("outcome", "detector", { r: 0, root: askA.id, why: "superseded_novelty_ask", input_refs: [askA.id] })

    // Case A2: if a genuine shape: "answer" row existed < o.seq, an answer-less outcome citing only ask.id is still refused as "judged"
    const askA2 = add("world_changed", "detector", { what: "has-real-answer" })
    const sAnsA2 = add("selection", "walk", { arm: "treated", root: askA2.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|a2", pool_refs: [askA2.id] })
    add("answer", "described", { selection_ref: sAnsA2.id, root: askA2.id, input_refs: [askA2.id], text: "already answered" })
    const supA2 = add("outcome", "detector", { r: 0, root: askA2.id, why: "superseded_novelty_ask", input_refs: [askA2.id] })

    // Case B: r=1 ask with 1 cited fast_tool + 4x produce/request (shape: "request") + 4x call/waste_noop (uncited) before answer
    // prevJudgedSeq must NOT advance on shape: "request", so uncited = 8 -> excess = 7 -> epScale = 1/(1+1.75) = 4/11 < 0.4
    const askB = add("world_changed", "detector", { what: "retired-schema-bloat" })
    const sFast = add("selection", "walk", { arm: "treated", root: askB.id, a: "call/fast_tool", cell: "call/fast_tool|w", pool_refs: [askB.id] })
    const oFast = add("fastOut", "walk", { selection_ref: sFast.id, root: askB.id, input_refs: [askB.id] })
    for (let i = 0; i < 4; i++) {
      const sr = add("selection", "walk", { arm: "treated", root: askB.id, a: "produce/request/chB", cell: "produce/request/chB|w", pool_refs: [askB.id] })
      const rr = add("request", "described", { selection_ref: sr.id, root: askB.id, input_refs: [askB.id], pointer: { type: "waste_noop" } })
      add("selection", "walk", { arm: "treated", root: askB.id, a: "call/waste_noop", cell: "call/waste_noop|w", from: rr.id, pool_refs: [askB.id] })
    }
    const sAnsB = add("selection", "walk", { arm: "treated", root: askB.id, a: "produce/answer/chB", cell: "produce/answer/chB|w", pool_refs: [askB.id] })
    const ansB = add("answer", "described", { selection_ref: sAnsB.id, root: askB.id, input_refs: [askB.id, oFast.id], uses: [oFast.id], text: "done" })
    add("outcome", "detector", { r: 1, root: askB.id, input_refs: [askB.id, ansB.id], evidence_refs: [ansB.id] })

    const h = head()
    const gs = F.grades(rows, h, h)
    expect(gs.find((g) => g.id === supA.id)).toMatchObject({ ok: true, r: 0, by: "detector", deadline: false })
    expect(gs.find((g) => g.id === supA2.id)).toMatchObject({ ok: false, refused: "judged" })

    const [pJanA, pAnsB] = F.foldFrom(rows, ["call/janitor_noop|w", "produce/answer/chB|w"], h, h)
    expect(pJanA!.beta).toBeGreaterThan(1)
    expect(pAnsB!.alpha - 1).toBeLessThan(0.4)
  })

  test("[MUST-FAIL] superseded_novelty_ask does not multiply backward onto step-1 or trigger BOCPD alpha erasure, while genuine r=0 answers trigger BOCPD and computeUnlockIgIndex scales sparsely", () => {
    const { rows, add, head } = mkRows()
    seedBase(add, { surprise_threshold: 1.5, surprise_decay: 0.5 })

    // 10 settled r=1 wins on step1_fanout -> answer (alpha = 1 + 10 * 0.7 = 8.0)
    for (let i = 0; i < 10; i++) {
      const w = add("world_changed", "detector", { bound_shape: "hz_lobsters", tick: i })
      const s1 = add("selection", "walk", { arm: "treated", root: w.id, a: "call/step1_fanout", cell: "call/step1_fanout|world_changed,bound:hz_lobsters,asker:detector", pool_refs: [w.id] })
      const o1 = add("fanoutOut", "walk", { selection_ref: s1.id, root: w.id, call_id: `f1-${i}`, input_refs: [w.id] })
      const sa = add("selection", "walk", { arm: "treated", root: w.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed,bound:hz_lobsters,asker:detector", pool_refs: [w.id] })
      const ans = add("answer", "described", { selection_ref: sa.id, root: w.id, input_refs: [w.id, o1.id], uses: [o1.id], text: "ok" })
      add("outcome", "detector", { r: 1, root: w.id, why: "verified_external_evidence", input_refs: [w.id, ans.id], evidence_refs: [ans.id] })
    }

    // 8 interrupted superseded_novelty_ask episodes: step1 -> step2 -> janitor_spin (m = 3, chained)
    for (let i = 0; i < 8; i++) {
      const w = add("world_changed", "detector", { bound_shape: "hz_lobsters", tick: 100 + i })
      const s1 = add("selection", "walk", { arm: "treated", root: w.id, a: "call/step1_fanout", cell: "call/step1_fanout|world_changed,bound:hz_lobsters,asker:detector", pool_refs: [w.id] })
      const o1 = add("fanoutOut", "walk", { selection_ref: s1.id, root: w.id, call_id: `fi1-${i}`, input_refs: [w.id] })
      const s2 = add("selection", "walk", { arm: "treated", root: w.id, a: "run/step2_macro", cell: "run/step2_macro|world_changed,bound:hz_lobsters,asker:detector", pool_refs: [w.id], input_refs: [w.id, o1.id] })
      const o2 = add("macroOut", "walk", { selection_ref: s2.id, root: w.id, call_id: `fi2-${i}`, input_refs: [w.id, o1.id] })
      const s3 = add("selection", "walk", { arm: "treated", root: w.id, a: "call/janitor_spin", cell: "call/janitor_spin|world_changed,bound:hz_lobsters,asker:detector", pool_refs: [w.id], input_refs: [w.id, o2.id] })
      add("spinOut", "walk", { selection_ref: s3.id, root: w.id, call_id: `fi3-${i}`, input_refs: [w.id, o2.id] })
      add("outcome", "detector", { r: 0, root: w.id, why: "superseded_novelty_ask", input_refs: [w.id] })
    }

    const h1 = head()
    const [pStep1] = F.foldFrom(rows, ["call/step1_fanout|world_changed,bound:hz_lobsters,asker:detector"], h1, h1)
    expect(pStep1!.alpha).toBeCloseTo(8.0, 6)
    expect(pStep1!.beta).toBeCloseTo(1 + 8 / 6, 6)
    expect(pStep1!.alpha / (pStep1!.alpha + pStep1!.beta)).toBeGreaterThan(0.65)

    // Genuine settled r=0 answers MUST still trigger BOCPD surprise decay
    const b = mkRows()
    seedBase(b.add, { surprise_threshold: 1.5, surprise_decay: 0.5 })
    for (let i = 0; i < 6; i++) {
      const w = b.add("world_changed", "detector", { bound_shape: "hz_dev", tick: i })
      const s1 = b.add("selection", "walk", { arm: "treated", root: w.id, a: "call/broken_tool", cell: "call/broken_tool|world_changed,bound:hz_dev,asker:detector", pool_refs: [w.id] })
      const o1 = b.add("devOut", "walk", { selection_ref: s1.id, root: w.id, call_id: `db-${i}`, input_refs: [w.id] })
      const sa = b.add("selection", "walk", { arm: "treated", root: w.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed,bound:hz_dev,asker:detector", pool_refs: [w.id] })
      const ans = b.add("answer", "described", { selection_ref: sa.id, root: w.id, input_refs: [w.id, o1.id], uses: [o1.id], text: "ok" })
      b.add("outcome", "detector", { r: 1, root: w.id, why: "verified_external_evidence", input_refs: [w.id, ans.id], evidence_refs: [ans.id] })
    }
    for (let i = 0; i < 8; i++) {
      const w = b.add("world_changed", "detector", { bound_shape: "hz_dev", tick: 50 + i })
      const s1 = b.add("selection", "walk", { arm: "treated", root: w.id, a: "call/broken_tool", cell: "call/broken_tool|world_changed,bound:hz_dev,asker:detector", pool_refs: [w.id] })
      const o1 = b.add("devOut", "walk", { selection_ref: s1.id, root: w.id, call_id: `dbf-${i}`, input_refs: [w.id] })
      const sa = b.add("selection", "walk", { arm: "treated", root: w.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed,bound:hz_dev,asker:detector", pool_refs: [w.id] })
      const ans = b.add("answer", "described", { selection_ref: sa.id, root: w.id, input_refs: [w.id, o1.id], uses: [o1.id], text: "stale" })
      b.add("outcome", "detector", { r: 0, root: w.id, why: "no_novel_external_evidence", input_refs: [w.id, ans.id], evidence_refs: [ans.id] })
    }
    const hb = b.head()
    const [pBroken] = F.foldFrom(b.rows, ["call/broken_tool|world_changed,bound:hz_dev,asker:detector"], hb, hb)
    expect(pBroken!.alpha).toBeLessThan(5.0)
    expect(pBroken!.alpha / (pBroken!.alpha + pBroken!.beta)).toBeLessThan(0.45)

    // Sparse computeUnlockIgIndex over 1,500 distinct non-terminal run/* moves completes well under 200ms
    const sp = mkRows()
    seedBase(sp.add)
    const wTerm = sp.add("world_changed", "detector", { tick: 0 })
    const sTerm = sp.add("selection", "walk", { arm: "treated", root: wTerm.id, a: "call/term_op", cell: "call/term_op|w", pool_refs: [wTerm.id] })
    sp.add("outcome", "detector", { r: 1, root: wTerm.id, input_refs: [wTerm.id, sTerm.id] })
    const oTerm = sp.add("termOut", "walk", { selection_ref: sTerm.id, root: wTerm.id, input_refs: [wTerm.id] })
    sp.add("verdict", "person", { r: 1, input_refs: [oTerm.id] })
    for (let i = 0; i < 1500; i++) {
      const w = sp.add("world_changed", "detector", { tick: i + 1 })
      sp.add("selection", "walk", { arm: "treated", root: w.id, a: `run/tpl_${i}`, cell: `run/tpl_${i}|w`, pool_refs: [w.id] })
    }
    const hsp = sp.head()
    const t0 = performance.now()
    const [pSp] = F.foldFrom(sp.rows, ["run/tpl_0|w"], hsp, hsp, { psi: true })
    const elapsed = performance.now() - t0
    expect(pSp).toBeDefined()
    expect(elapsed).toBeLessThan(200)
  })
})
