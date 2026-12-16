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

  test("[MUST-FAIL] post-infra_window walk_failure recurrence and post_deploy_falsified graduation emit durability r=0 debits without false pre-deploy debits", () => {
    const { rows, add } = mkRows()
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.5, depth: 8, durability_window_s: 3600 })

    // 1. walk_failure commit on walk-vessel passes gap_recheck; pre-deploy open row does NOT debit, post-deploy last_seq > installSeq DOES debit without an intermediate closed row
    const gWf = add("gap", "detector", { gap_id: "walk-failure:stall-1", status: "open", category: "walk_failure", repo: "walk-vessel" }, 0)
    const sEdit = add("selection", "walk", { arm: "treated", root: gWf.id, a: "call/fs_edit", cell: "call/fs_edit|wf" }, 1000)
    const rEdit = add("fileEditResult", "walk", { selection_ref: sEdit.id, call_id: "ce-wf" }, 2000)
    const sLand = add("selection", "walk", { arm: "treated", root: gWf.id, a: "call/git_land", cell: "call/git_land|wf" }, 3000)
    add("hop", "walk", { phase: "started", kind: "call", call_id: "cl-wf", pointer_type: "git_land", selection_ref: sLand.id, bound: [rEdit.id] }, 4000)
    add("hop", "walk", { phase: "ended", kind: "call", call_id: "cl-wf", selection_ref: sLand.id, output: { shape: "gitLand", repo: "walk-vessel", head: "4440a22935c8", tree: "t-wf" } }, 5000)
    const sRc = add("selection", "walk", { arm: "treated", root: gWf.id, a: "call/gap_recheck", cell: "call/gap_recheck|wf" }, 6000)
    add("hop", "walk", { phase: "started", kind: "call", call_id: "rc-wf", pointer_type: "gap_recheck", selection_ref: sRc.id }, 7000)
    add("hop", "walk", { phase: "ended", kind: "call", call_id: "rc-wf", selection_ref: sRc.id, output: { shape: "gapObservation", gap_id: "walk-failure:stall-1", land_call_id: "cl-wf", commit: "4440a22935c8", on_branch: true, range_is_walks: true, before: "failed", after: "passed", check_files_untouched: true } }, 8000)
    // Pre-deploy recurrence before infra_window: must NOT falsely debit
    add("gap", "detector", { gap_id: "walk-failure:stall-1", status: "open", category: "walk_failure", repo: "walk-vessel", last_seq: 9 }, 9000)
    const iwWf = add("infra_window", "owner", { window_id: "iw-wf-1", from_seq: 9, to_seq: 10, statuses: [0], installed: [{ repo: "walk-vessel", commit: "4440a22935c8", vessel: "walk" }] }, 10000)
    const preHead = rows[rows.length - 1]!.seq
    expect(F.gapObservations(rows, preHead, preHead).some((g) => g.key.startsWith("durability|"))).toBe(false)

    // Post-deploy recurrence with last_seq > iwWf.seq and NO intermediate status: "closed" row -> emits durability r=0 debit
    add("gap", "detector", { gap_id: "walk-failure:stall-1", status: "open", category: "walk_failure", repo: "walk-vessel", last_seq: iwWf.seq + 5 }, 20000)
    const postHead = rows[rows.length - 1]!.seq
    const obsWf = F.gapObservations(rows, postHead, postHead)
    expect(obsWf).toEqual(F.fresh.gapObservations(rows, postHead, postHead))
    expect(obsWf.some((g) => g.key.startsWith("durability|") && g.r === 0)).toBe(true)
    const [pLandWf, pEditWf] = F.foldFrom(rows, ["call/git_land|wf", "call/fs_edit|wf"], postHead, postHead)
    expect(pLandWf!.beta).toBeCloseTo(2, 9)
    expect(pEditWf!.beta).toBeCloseTo(1.5, 9)

    // 2. resolver_graduation reopened with post_deploy_falsified: true after > 3600s still emits durability r=0 debit
    const g2 = mkRows()
    g2.add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.5, depth: 8, durability_window_s: 3600 })
    const gGrad = g2.add("gap", "detector", { gap_id: "graduation:tpl-unused", status: "open", category: "resolver_graduation", repo: "horizon-vessel" }, 30000)
    const sLandG = g2.add("selection", "walk", { arm: "treated", root: gGrad.id, a: "call/git_land", cell: "call/git_land|grad" }, 31000)
    g2.add("hop", "walk", { phase: "started", kind: "call", call_id: "cl-grad", pointer_type: "git_land", selection_ref: sLandG.id }, 32000)
    g2.add("hop", "walk", { phase: "ended", kind: "call", call_id: "cl-grad", selection_ref: sLandG.id, output: { shape: "gitLand", repo: "horizon-vessel", head: "deadbeef1234", tree: "t-grad" } }, 33000)
    const sRcG = g2.add("selection", "walk", { arm: "treated", root: gGrad.id, a: "call/gap_recheck", cell: "call/gap_recheck|grad" }, 34000)
    g2.add("hop", "walk", { phase: "started", kind: "call", call_id: "rc-grad", pointer_type: "gap_recheck", selection_ref: sRcG.id }, 35000)
    g2.add("hop", "walk", { phase: "ended", kind: "call", call_id: "rc-grad", selection_ref: sRcG.id, output: { shape: "gapObservation", gap_id: "graduation:tpl-unused", land_call_id: "cl-grad", commit: "deadbeef1234", on_branch: true, range_is_walks: true, before: "failed", after: "passed", check_files_untouched: true } }, 36000)
    g2.add("gap", "detector", { gap_id: "graduation:tpl-unused", status: "closed", category: "resolver_graduation", closed_reason: "counterfactual_gap_recheck_passed", repo: "horizon-vessel" }, 37000)
    g2.add("infra_window", "owner", { window_id: "iw-hz-1", from_seq: 9, to_seq: 10, statuses: [0], installed: [{ repo: "horizon-vessel", commit: "deadbeef1234", vessel: "horizon" }] }, 40000)
    // 5400s later (> durability_window_s = 3600), detector flags post_deploy_falsified: true -> still debits
    g2.add("gap", "detector", { gap_id: "graduation:tpl-unused", status: "open", category: "resolver_graduation", repo: "horizon-vessel", post_deploy_falsified: true }, 5_440_000)
    const finalHead = g2.rows[g2.rows.length - 1]!.seq
    const [pLandGrad] = F.foldFrom(g2.rows, ["call/git_land|grad"], finalHead, finalHead)
    expect(pLandGrad!.beta).toBeCloseTo(2, 9)
  })
})
