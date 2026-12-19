// SPDX-License-Identifier: MIT
import { describe, expect, test } from "bun:test"
import * as F from "../src/fold"
import type { Row } from "../src/store"

const T0 = Date.parse("2099-07-01T00:00:00Z")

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

const seedBase = (add: ReturnType<typeof mkRows>["add"]) => {
  add("arm", "owner", { vessel_id: "walk-vessel", arm: "treated", as_of_seq: 1_000_000 })
  add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 12, w_check: 0.5, prior_count: 4 })
  add("shape_schema", "owner", { target: "request", inputs: [{ shape: "world_changed", ask: true }], schema: { type: "object" } })
  add("shape_schema", "owner", { target: "outcome", inputs: ["world_changed"], context: ["answer", "due"] })
  add("shape_schema", "owner", { target: "answer", inputs: ["world_changed"] })
}

describe("Stage 1 causal closure: abstain, post-deploy gitLand lineage, and concept uses", () => {
  test("[MUST-FAIL] detector outcome with abstain: true refuses as 'abstain' with 0 debit while non-abstain detector outcome still debits", () => {
    const { rows, add, head } = mkRows()
    seedBase(add)

    const ask = add("world_changed", "detector", { what: "passive-rss-tick" })
    const sGrad = add("selection", "walk", { arm: "treated", root: ask.id, a: "call/hn_rss_ingestor", cell: "call/hn_rss_ingestor|world_changed,asker:detector", pool_refs: [ask.id] })
    add("conceptStored", "walk", { selection_ref: sGrad.id, call_id: "c-rss-1", concept_id: "concept_rss_1", input_refs: [ask.id] })
    const abst = add("outcome", "detector", { r: 0, abstain: true, root: ask.id, why: "unconsumed_passive_supersession", input_refs: [ask.id] })

    const h1 = head()
    const gs = F.grades(rows, h1, h1)
    expect(gs).toEqual(F.fresh.grades(rows, h1, h1))
    const abstGrade = gs.find((g) => g.id === abst.id)
    expect(abstGrade).toMatchObject({ ok: false, refused: "abstain" })
    expect(abstGrade!.weights.size).toBe(0)

    const [pGrad] = F.foldFrom(rows, ["call/hn_rss_ingestor|world_changed,asker:detector"], h1, h1)
    expect(pGrad!.alpha).toBe(1)
    expect(pGrad!.beta).toBe(1)
  })

  test("[MUST-FAIL] post-deploy PERSON r=0/r=1 outcomes and producer_regression gaps propagate across the deploy boundary onto walk-landed gitLand chains (even if land_verdict-approved)", () => {
    const { rows, add, head } = mkRows()
    seedBase(add)

    // Episode 1: walk lands a graduated resolver in horizon-vessel (approved by land_verdict)
    const gap1 = add("gap", "detector", { gap_id: "grad-hn", category: "capability_graduation", summary: "graduate hn ingestor" })
    const sDiff = add("selection", "walk", { arm: "treated", root: gap1.id, a: "call/trace_compile_graduated_resolver", cell: "call/trace_compile_graduated_resolver|gap", pool_refs: [gap1.id] })
    const diff = add("gitDiff", "walk", { selection_ref: sDiff.id, repo: "horizon-vessel", shape_name: "hnRssIngestor", input_refs: [gap1.id] })
    const sLand = add("selection", "walk", { arm: "treated", root: gap1.id, a: "call/git_land", cell: "call/git_land|gap", pool_refs: [gap1.id, diff.id] })
    add("hop", "walk", {
      phase: "ended",
      selection_ref: sLand.id,
      input_refs: [gap1.id, diff.id],
      output: { shape: "gitLand", ok: true, pushed: true, repo: "horizon-vessel", head: "aaa111222333" },
    })
    add("outcome", "described", { kind: "land_verdict", r: 1, input_refs: [sLand.id] })
    // Deploy window for horizon-vessel
    add("infra_window", "owner", { vessel_id: "horizon-vessel", git_head: "aaa111222333" })

    const hBefore = head()
    const [pLandBefore, pCompileBefore] = F.foldFrom(rows, [
      "call/git_land|gap",
      "call/trace_compile_graduated_resolver|gap",
    ], hBefore, hBefore)

    // Post-deploy PERSON r=0 outcome on an episode that called the graduated capability
    const ask1 = add("world_changed", "person", { what: "show hn digest" })
    const sUse1 = add("selection", "walk", { arm: "treated", root: ask1.id, a: "call/hnRssIngestor", cell: "call/hnRssIngestor|world_changed,asker:person", pool_refs: [ask1.id] })
    const out1 = add("conceptStored", "walk", { selection_ref: sUse1.id, concept_id: "concept_bad_1", input_refs: [ask1.id] })
    const sAns1 = add("selection", "walk", { arm: "treated", root: ask1.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed,asker:person", pool_refs: [ask1.id, out1.id] })
    const ans1 = add("answer", "described", { selection_ref: sAns1.id, root: ask1.id, input_refs: [ask1.id, out1.id], uses: [out1.id], text: "broken digest" })
    add("outcome", "person", { r: 0, root: ask1.id, input_refs: [ask1.id, ans1.id] })

    // Also open a producer_regression gap against horizon-vessel
    add("gap", "detector", { gap_id: "producer-regression:horizon-vessel:aaa111222333", category: "producer_regression", vessel_id: "horizon-vessel", summary: "bad graduated resolver" })

    const hAfterBad = head()
    const [pLandAfterBad, pCompileAfterBad] = F.foldFrom(rows, [
      "call/git_land|gap",
      "call/trace_compile_graduated_resolver|gap",
    ], hAfterBad, hAfterBad)
    expect(pLandAfterBad!.beta).toBeGreaterThan(pLandBefore!.beta)
    expect(pCompileAfterBad!.beta).toBeGreaterThan(pCompileBefore!.beta)

    // Now post-deploy PERSON r=1 outcome on the graduated capability credits the gitLand chain
    const ask2 = add("world_changed", "person", { what: "show hn digest again" })
    const sUse2 = add("selection", "walk", { arm: "treated", root: ask2.id, a: "call/hnRssIngestor", cell: "call/hnRssIngestor|world_changed,asker:person", pool_refs: [ask2.id] })
    const out2 = add("conceptStored", "walk", { selection_ref: sUse2.id, concept_id: "concept_good_2", input_refs: [ask2.id] })
    const sAns2 = add("selection", "walk", { arm: "treated", root: ask2.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed,asker:person", pool_refs: [ask2.id, out2.id] })
    const ans2 = add("answer", "described", { selection_ref: sAns2.id, root: ask2.id, input_refs: [ask2.id, out2.id], uses: [out2.id], text: "good digest" })
    add("outcome", "person", { r: 1, root: ask2.id, input_refs: [ask2.id, ans2.id] })

    const hAfterGood = head()
    const [pLandAfterGood] = F.foldFrom(rows, ["call/git_land|gap"], hAfterGood, hAfterGood)
    expect(pLandAfterGood!.alpha).toBeGreaterThan(pLandAfterBad!.alpha)
  })

  test("[MUST-FAIL] cross-root concept_id in uses attributes outcome to conceptStored author selection and folds concept|<id> posteriors", () => {
    const { rows, add, head } = mkRows()
    seedBase(add)

    // Root 1 stores a concept
    const ask1 = add("world_changed", "detector", { what: "ingest-article" })
    const sStore = add("selection", "walk", { arm: "treated", root: ask1.id, a: "call/concept_store", cell: "call/concept_store|world_changed,asker:detector", pool_refs: [ask1.id] })
    add("conceptStored", "walk", { selection_ref: sStore.id, concept_id: "concept_useful_42", input_refs: [ask1.id] })

    // Root 2 (person ask) cites concept_useful_42 in answer.uses and receives PERSON r=1
    const ask2 = add("world_changed", "person", { what: "what did we ingest?" })
    const sAns = add("selection", "walk", { arm: "treated", root: ask2.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed,asker:person", pool_refs: [ask2.id] })
    const ans = add("answer", "described", { selection_ref: sAns.id, root: ask2.id, input_refs: [ask2.id, "concept_useful_42"], uses: ["concept_useful_42"], text: "Here is the summary." })
    add("outcome", "person", { r: 1, root: ask2.id, input_refs: [ask2.id, ans.id] })

    const h1 = head()
    const [pStore, pConcept] = F.foldFrom(rows, [
      "call/concept_store|world_changed,asker:detector",
      "concept|concept_useful_42",
    ], h1, h1)
    expect(pStore!.alpha).toBeGreaterThan(1)
    expect(pConcept!.alpha).toBeGreaterThan(1)
    expect(pConcept!.beta).toBe(1)

    // Root 3 (person ask) cites concept_useful_42 and receives PERSON r=0
    const ask3 = add("world_changed", "person", { what: "stale fact?" })
    const sAns3 = add("selection", "walk", { arm: "treated", root: ask3.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed,asker:person", pool_refs: [ask3.id] })
    const ans3 = add("answer", "described", { selection_ref: sAns3.id, root: ask3.id, input_refs: [ask3.id, "concept_useful_42"], uses: ["concept_useful_42"], text: "Wrong info." })
    add("outcome", "person", { r: 0, root: ask3.id, input_refs: [ask3.id, ans3.id] })

    const h2 = head()
    const [pConcept2] = F.foldFrom(rows, ["concept|concept_useful_42"], h2, h2)
    expect(pConcept2!.beta).toBeGreaterThan(1)
  })
})
