// SPDX-License-Identifier: MIT
// Phase 3 A5: records-vessel is a pure append-only store + fold; it emits ZERO synchronous
// self_check / graduation / topology-expansion gap rows on writes while preserving earned()
// Law 4 replay, offer_at, stability.keeps_up, and admittedEarnedTemplates() gating.
import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Row } from "../src/store"

const WALK = "walk-self-check-cut"
const cleanups: Array<() => void> = []
afterEach(() => { while (cleanups.length > 0) cleanups.pop()!() })

const loadFreshStore = async () => {
  const dir = mkdtempSync(join(tmpdir(), "records-no-self-check-"))
  const keys = ["RECORDS_VESSEL_ID", "RECORDS_PORT", "DISCOVERY_URL", "RECORDS_ENDPOINT", "RECORDS_DATA_DIR", "IDENTITY_VESSEL_URL", "METABOB_API_KEY"] as const
  const prev = Object.fromEntries(keys.map((k) => [k, process.env[k]]))
  Object.assign(process.env, {
    RECORDS_VESSEL_ID: "records-test", RECORDS_PORT: "1", DISCOVERY_URL: "http://127.0.0.1:1",
    RECORDS_ENDPOINT: "http://127.0.0.1:1", RECORDS_DATA_DIR: dir, IDENTITY_VESSEL_URL: "http://127.0.0.1:1", METABOB_API_KEY: "test-key",
  })
  cleanups.push(() => {
    for (const k of keys) if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]
    rmSync(dir, { recursive: true, force: true })
  })
  return import(`../src/store?t=${Date.now()}-${Math.random()}`) as Promise<typeof import("../src/store")>
}

describe("A5: zero synchronous in-store self_check emission while preserving earned() and admittedEarnedTemplates()", () => {
  test("[MUST-FAIL] records-vessel writes zero synchronous self_check gap rows on unmoved failed selections", async () => {
    const S = await loadFreshStore()
    const before = S.rows.length
    const ask1 = S.write({ shape: "world_changed", what: "first" }, "p1", "person").body as Row
    const sel1 = S.write({
      shape: "selection", arm: "treated", root: ask1.id, a: "call/fs_edit", cell: "call/fs_edit|world_changed",
      posts_seq: 1, cands: [{ id: "call/fs_edit", root: ask1.id, ctx: "world_changed" }], posts: [{ alpha: 2, beta: 1, from: "cell" }],
    }, WALK, "walk").body as Row
    S.write({ shape: "failure", selection_ref: sel1.id, call_id: "c1", status: 400, body: "bad edit" }, WALK, "walk")
    // Next offer with unchanged posterior (what legacy synchronous self-check flagged as unmoved)
    const ask2 = S.write({ shape: "world_changed", what: "second" }, "p1", "person").body as Row
    S.write({
      shape: "selection", arm: "treated", root: ask2.id, a: "call/fs_edit", cell: "call/fs_edit|world_changed",
      posts_seq: sel1.seq + 2, cands: [{ id: "call/fs_edit", root: ask2.id, ctx: "world_changed" }], posts: [{ alpha: 2, beta: 1, from: "cell" }],
    }, WALK, "walk")

    const selfCheckGaps = S.rows.slice(before).filter((r) => r.shape === "gap")
    expect(selfCheckGaps).toEqual([])
  })

  test("[MUST-FAIL] earned() Law 4 replay + admittedEarnedTemplates() + retired exclusion + isViewWriteBack stay intact", async () => {
    const S = await loadFreshStore()
    // View write-back guard remains enforced
    expect(S.isViewWriteBack({ shape: "gap", read_as_fact: { hold_fact: "h1" } })).toBe(true)
    expect(S.write({ shape: "gap", read_as_fact: { hold_fact: "h1" } }, "det", "detector").status).toBe(400)

    // Earned template replaying a closed person ask is admitted; retired and un-replayed templates are excluded
    const ask = S.write({ shape: "world_changed", what: "fix" }, "p1", "person").body as Row
    const sel = S.write({ shape: "selection", arm: "treated", a: "call/git_diff", cell: "call/git_diff", root: ask.id, pool_refs: [ask.id] }, WALK, "walk").body as Row
    S.write({ shape: "hop", phase: "started", kind: "call", call_id: "h1", pointer_type: "git_diff", selection_ref: sel.id }, WALK, "walk")
    S.write({ shape: "hop", phase: "ended", kind: "call", call_id: "h1", selection_ref: sel.id }, WALK, "walk")
    const ans = S.write({ shape: "answer", text: "done", input_refs: [ask.id], selection_ref: sel.id }, "d1", "described").body as Row
    S.write({ shape: "outcome", r: 1, input_refs: [ans.id] }, "p1", "person")

    const goodTpl = S.write({
      shape: "activity_template", sig: { in: ["world_changed"], out: ["gitDiff"] },
      calls: [{ shape: "git_diff", pointer: { cwd: "{{ sig.in[0].cwd }}" } }], selection_ref: sel.id,
    }, "d1", "described").body as Row
    const retiredTpl = S.write({
      shape: "activity_template", retired: true, sig: { in: ["world_changed"], out: ["gitDiff2"] },
      calls: [{ shape: "git_diff", pointer: {} }], selection_ref: sel.id,
    }, "d1", "described").body as Row
    const unplayedTpl = S.write({
      shape: "activity_template", sig: { in: ["world_changed"], out: ["other"] },
      calls: [{ shape: "fs_edit", pointer: {} }], selection_ref: sel.id,
    }, "d1", "described").body as Row

    const sharedIds = new Set(S.episodes(WALK).shared.filter((r) => r.shape === "activity_template").map((r) => r.id))
    expect(sharedIds.has(goodTpl.id)).toBe(true)
    expect(sharedIds.has(retiredTpl.id)).toBe(false)
    expect(sharedIds.has(unplayedTpl.id)).toBe(false)
  })
})
