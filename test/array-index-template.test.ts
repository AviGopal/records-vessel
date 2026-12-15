// SPDX-License-Identifier: MIT
import { afterAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const dataDir = mkdtempSync(join(tmpdir(), "records-array-idx-"))
afterAll(() => rmSync(dataDir, { recursive: true, force: true }))

process.env.RECORDS_VESSEL_ID ??= "records-vessel"
process.env.RECORDS_PORT ??= "18799"
process.env.RECORDS_ENDPOINT ??= "http://127.0.0.1:18799"
process.env.RECORDS_DATA_DIR ??= dataDir
process.env.DISCOVERY_URL ??= "http://127.0.0.1:8100"
process.env.IDENTITY_VESSEL_URL ??= "http://127.0.0.1:8100"
process.env.METABOB_API_KEY ??= "mb-test-array-idx"

describe("records-vessel isCleanEarnedTemplate array index placeholders", () => {
  test("[MUST-FAIL] admits numeric array index paths like calls.0.output.data.0 while rejecting malformed placeholders", async () => {
    const { isCleanEarnedTemplate } = await import("../src/store")
    const good = {
      id: "tpl-arr-1", seq: 10, t: "2026-12-13T00:00:00Z", shape: "activity_template", role: "walk", writer: "trace-compiler",
      sig: { in: ["world_changed"], out: ["hnItemResult"] },
      calls: [
        { shape: "hn_topstories", pointer: {} },
        { shape: "hn_item", pointer: { id: "{{ calls.0.output.data.0 }}" } },
      ],
    } as any
    expect(isCleanEarnedTemplate(good)).toBe(true)

    const goodSig = {
      ...good,
      id: "tpl-arr-2",
      calls: [{ shape: "hn_item", pointer: { id: "{{ sig.in[0].items.0.id }}" } }],
    } as any
    expect(isCleanEarnedTemplate(goodSig)).toBe(true)

    const bad = {
      ...good,
      id: "tpl-arr-bad",
      calls: [{ shape: "hn_item", pointer: { id: "{{ calls.0.output.data. }}" } }],
    } as any
    expect(isCleanEarnedTemplate(bad)).toBe(false)
  })

  test("[MUST-FAIL] episode rootRows excludes passive exposure/horizonObservation rows and sibling detector asks while bridging ancestor answer+outcome", async () => {
    const { write, episodes } = await import("../src/store")
    write({ shape: "shape_schema", target: "request", inputs: [{ shape: "world_changed", ask: true }], schema: { type: "object" }, input_refs: [] }, "owner", "owner")
    const personAsk = write({ shape: "world_changed", what: "watch feed", input_refs: [] }, "u1", "person").body as any
    const selP = write({ shape: "selection", a: "call/shape_bind", root: personAsk.id, pool_refs: [personAsk.id], input_refs: [personAsk.id] }, "walk-vessel", "walk").body as any
    const scratchOut = write({ shape: "boundedShellResult", stdout: "scratch", selection_ref: selP.id, root: personAsk.id, input_refs: [personAsk.id] }, "walk-vessel", "walk").body as any
    const ansP = write({ shape: "answer", text: "raw ids only", selection_ref: selP.id, root: personAsk.id, input_refs: [personAsk.id] }, "described-shape-vessel", "described").body as any
    const negOut = write({ shape: "outcome", r: 0, why: "need titles", input_refs: [ansP.id] }, "u1", "person").body as any
    const bs = write({ shape: "boundShape", shape_name: "hz_feed", input_refs: [personAsk.id] }, "horizon-vessel", "detector").body as any
    const detW1 = write({ shape: "world_changed", bound_shape: "hz_feed", what: "tick 1", input_refs: [bs.id, personAsk.id] }, "horizon-vessel", "detector").body as any
    const detW2 = write({ shape: "world_changed", bound_shape: "hz_feed", what: "tick 2", input_refs: [bs.id, personAsk.id] }, "horizon-vessel", "detector").body as any
    const exp = write({ shape: "exposure", shown: [{ id: personAsk.id, shape: "world_changed" }, { id: ansP.id, shape: "answer" }], input_refs: [personAsk.id, ansP.id, detW1.id] }, "u1", "person").body as any
    const hObs = write({ shape: "horizonObservation", bound_shape: "hz_feed", digest: "abc", input_refs: [bs.id] }, "horizon-vessel", "detector").body as any

    const eps = episodes("walk-vessel", true)
    const pEp = eps.roots.find((e) => e.root.id === personAsk.id)
    expect(pEp).toBeDefined()
    expect(pEp!.rows.map((r) => r.id)).not.toContain(exp.id)
    expect(pEp!.rows.map((r) => r.id)).not.toContain(hObs.id)

    const w1Ep = eps.roots.find((e) => e.root.id === detW1.id)
    expect(w1Ep).toBeDefined()
    const w1Ids = w1Ep!.rows.map((r) => r.id)
    expect(w1Ids).toContain(personAsk.id)
    expect(w1Ids).toContain(ansP.id)
    expect(w1Ids).toContain(negOut.id)
    expect(w1Ids).not.toContain(scratchOut.id)
    expect(w1Ids).not.toContain(detW2.id)
    expect(w1Ids).not.toContain(exp.id)
    expect(w1Ids).not.toContain(hObs.id)
  })

  test("[MUST-FAIL] unanswered detector and person asks closed by exogenous r=0 outcome exit openRoots without polluting posteriors", async () => {
    const { write, episodes, rows } = await import("../src/store")
    const { foldFrom } = await import("../src/fold")
    write({ shape: "shape_schema", target: "request", inputs: [{ shape: "world_changed", ask: true }], schema: { type: "object" }, input_refs: [] }, "owner", "owner")
    const detAsk = write({ shape: "world_changed", bound_shape: "hz_feed", what: "outage tick", input_refs: [] }, "horizon-vessel", "detector").body as any
    const personAsk = write({ shape: "world_changed", what: "cancelled ask", input_refs: [] }, "u1", "person").body as any

    const before = episodes("walk-vessel", true).roots.map((e) => e.root.id)
    expect(before).toContain(detAsk.id)
    expect(before).toContain(personAsk.id)

    write({ shape: "outcome", r: 0, root: detAsk.id, why: "superseded_novelty_ask", input_refs: [detAsk.id] }, "horizon-vessel", "detector")
    write({ shape: "outcome", r: 0, root: personAsk.id, why: "cancelled", input_refs: [personAsk.id] }, "u1", "person")

    const after = episodes("walk-vessel", true).roots.map((e) => e.root.id)
    expect(after).not.toContain(detAsk.id)
    expect(after).not.toContain(personAsk.id)

    const head = rows.at(-1)!.seq
    const [p] = foldFrom(rows, ["produce/request/ch1|world_changed,asker:detector"], head, head)
    expect(p?.alpha).toBe(1)
    expect(p?.beta).toBe(1)
  })
})
