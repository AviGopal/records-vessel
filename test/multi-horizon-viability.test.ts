// SPDX-License-Identifier: MIT
import { describe, expect, test } from "bun:test"
import * as F from "../src/fold"
import type { Row } from "../src/store"

const T0 = Date.parse("2099-05-01T00:00:00Z")

function mkRows() {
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
  return { rows, add }
}

describe("continuous multi-horizon process viability & detector outcome grading", () => {
  test("[MUST-FAIL] detector outcome { r: 1 } on external novelty ask credits the chain and yields to a later person r: 0 override", () => {
    const { rows, add } = mkRows()
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 8 })
    const ask = add("world_changed", "detector", { what: "External feed updated" })
    const sTool = add("selection", "walk", { arm: "treated", root: ask.id, a: "call/ext_feed", cell: "call/ext_feed|world_changed", pool_refs: [ask.id] })
    const toolOut = add("extFeedResult", "walk", { selection_ref: sTool.id, input_refs: [ask.id], data: "v2" })
    const sAns = add("selection", "walk", { arm: "treated", root: ask.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|world_changed", pool_refs: [ask.id] })
    const ans = add("answer", "described", { selection_ref: sAns.id, input_refs: [ask.id, toolOut.id], uses: [toolOut.id], text: "Summarized v2" })
    add("outcome", "detector", { r: 1, input_refs: [ask.id, ans.id], evidence_refs: [ans.id] })

    const head1 = rows[rows.length - 1]!.seq
    const [pAns1, pTool1] = F.foldFrom(rows, ["produce/answer/ch1|world_changed", "call/ext_feed|world_changed"], head1, head1)
    expect(pAns1!.from).toBe("cell")
    expect(pAns1!.alpha).toBe(2)
    expect(pTool1!.alpha).toBeCloseTo(1.7, 9)

    // A later person r: 0 verdict overrides the detector outcome
    add("outcome", "person", { r: 0, input_refs: [ask.id, ans.id], evidence_refs: [ans.id] })
    const head2 = rows[rows.length - 1]!.seq
    const st2 = F.standing(rows, head2, head2)
    expect(st2.some((g) => g.by === "detector" && g.ok)).toBe(false)
    expect(st2.some((g) => g.by === "person" && g.ok && g.r === 0)).toBe(true)
    const [pAns2] = F.foldFrom(rows, ["produce/answer/ch1|world_changed"], head2, head2)
    expect(pAns2!.alpha).toBe(1)
    expect(pAns2!.beta).toBe(2)
  })

  test("[MUST-FAIL] ungraded ask with verified gitLand { pushed: true } earns short-horizon viability credit, flipping to r: 0 if a regression gap opens within durability_window_s", () => {
    const { rows, add } = mkRows()
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, w_use_win: 0.5, gamma: 0.5, depth: 8, durability_window_s: 3600 })
    const ask = add("world_changed", "operator", { what: "Declare web_search in shape-inputs.ts" })
    const sEdit = add("selection", "walk", { arm: "treated", root: ask.id, a: "call/fs_edit", cell: "call/fs_edit|ask", pool_refs: [ask.id] })
    const edited = add("fileEditResult", "walk", { selection_ref: sEdit.id, call_id: "ce1", ok: true, input_refs: [ask.id] })
    const sLand = add("selection", "walk", { arm: "treated", root: ask.id, a: "call/git_land", cell: "call/git_land|ask", frontier: { id: edited.id }, pool_refs: [ask.id] })
    add("hop", "walk", { phase: "started", kind: "call", call_id: "cl1", pointer_type: "git_land", selection_ref: sLand.id })
    add("hop", "walk", { phase: "ended", kind: "call", call_id: "cl1", selection_ref: sLand.id, output: { shape: "gitLand", repo: "local-tools-vessel", head: "a".repeat(40), tree: "t1", pushed: true } })

    const head1 = rows[rows.length - 1]!.seq
    const [pLand1, pEdit1] = F.foldFrom(rows, ["call/git_land|ask", "call/fs_edit|ask"], head1, head1)
    expect(pLand1!.alpha).toBeCloseTo(1.5, 9)
    expect(pEdit1!.alpha).toBeCloseTo(1.25, 9)

    // Medium-horizon regression: failing_test gap opens on local-tools-vessel within durability_window_s -> flips to r: 0 debit
    add("gap", "detector", { gap_id: "g-reg-1", status: "open", repo: "local-tools-vessel", category: "failing_test" }, 600_000)
    const head2 = rows[rows.length - 1]!.seq
    const [pLand2, pEdit2] = F.foldFrom(rows, ["call/git_land|ask", "call/fs_edit|ask"], head2, head2)
    expect(pLand2!.alpha).toBe(1)
    expect(pLand2!.beta).toBeCloseTo(2, 9)
    expect(pEdit2!.beta).toBeCloseTo(1.5, 9)
  })

  test("[MUST-FAIL] cross-root downstream consumption credits producing cell via leafOnly viability-reuse without poisoning coarse buckets", () => {
    const { rows, add } = mkRows()
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, w_use_win: 0.25, gamma: 0.7, depth: 8 })
    const ask1 = add("world_changed", "operator", { what: "research topic" })
    const sProd = add("selection", "walk", { arm: "treated", root: ask1.id, a: "call/web_search", cell: "call/web_search|ask1", pool_refs: [ask1.id] })
    const art = add("webSearchResult", "walk", { selection_ref: sProd.id, input_refs: [ask1.id], results: ["cite"] })

    const ask2 = add("world_changed", "operator", { what: "follow up" })
    const sCons = add("selection", "walk", { arm: "treated", root: ask2.id, a: "produce/answer/ch1", cell: "produce/answer/ch1|ask2", pool_refs: [ask2.id] })
    add("answer", "described", { selection_ref: sCons.id, input_refs: [ask2.id, art.id], uses: [art.id], text: "used search cite" })

    const head = rows[rows.length - 1]!.seq
    const [pProd, pSibling] = F.foldFrom(rows, ["call/web_search|ask1", "call/web_search|other"], head, head)
    expect(pProd!.from).toBe("cell")
    expect(pProd!.alpha).toBeCloseTo(1.25, 9)
    // leafOnly: sibling cell under the same move does not inherit cross-root reuse credit
    expect(pSibling!.from).toBe("none")
    expect(pSibling!.alpha).toBe(1)
  })
})
