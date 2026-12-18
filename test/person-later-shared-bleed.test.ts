// SPDX-License-Identifier: MIT
import { describe, expect, test } from "bun:test"
import * as F from "../src/fold"
import type { Row } from "../src/store"

describe("person_later 2-hop overtake isolation", () => {
  test("[MUST-FAIL] a person outcome on episode B does not wipe episode A's earlier detector outcome via shared owner or ancestor ask input_refs", () => {
    let seq = 0
    const T0 = Date.parse("2026-12-18T21:00:00Z")
    const rows: Row[] = []
    const add = (shape: string, role: string, fields: Record<string, unknown> = {}): Row => {
      const r = {
        shape,
        role,
        writer: role,
        id: `${shape}-${++seq}`,
        seq,
        t: new Date(T0 + seq * 1000).toISOString(),
        input_refs: [],
        ...fields,
      } as Row
      rows.push(r)
      return r
    }

    const sharedSchema = add("shape_schema", "owner", {
      target: "answer",
      inputs: ["world_changed"],
      schema: { type: "object" },
    })
    const sharedChannel = add("channel", "owner", { model: "test-model" })
    const ancestorAsk = add("world_changed", "detector", { bound_shape: "feed_a", what: "ancestor discovery ask" })

    const askA = add("world_changed", "detector", {
      bound_shape: "feed_a",
      what: "feed A update",
      input_refs: [ancestorAsk.id],
    })
    const selA = add("selection", "walk", {
      arm: "treated",
      root: askA.id,
      a: "call/tool_a",
      cell: "call/tool_a|world_changed,bound:feed_a,asker:detector",
      pool_refs: [sharedSchema.id, sharedChannel.id, ancestorAsk.id, askA.id],
    })
    const ansA = add("answer", "described", {
      selection_ref: selA.id,
      text: "summary A",
      input_refs: [sharedSchema.id, sharedChannel.id, ancestorAsk.id, askA.id],
    })
    const detA = add("outcome", "detector", {
      r: 1,
      root: askA.id,
      why: "verified_external_evidence",
      input_refs: [askA.id, ansA.id],
      evidence_refs: [ansA.id],
    })

    const askB = add("world_changed", "detector", {
      bound_shape: "feed_b",
      what: "feed B update",
      input_refs: [ancestorAsk.id],
    })
    const selB = add("selection", "walk", {
      arm: "treated",
      root: askB.id,
      a: "call/tool_b",
      cell: "call/tool_b|world_changed,bound:feed_b,asker:detector",
      pool_refs: [sharedSchema.id, sharedChannel.id, ancestorAsk.id, askB.id],
    })
    const ansB = add("answer", "described", {
      selection_ref: selB.id,
      text: "summary B",
      input_refs: [sharedSchema.id, sharedChannel.id, ancestorAsk.id, askB.id],
    })
    const detB = add("outcome", "detector", {
      r: 1,
      root: askB.id,
      why: "verified_external_evidence",
      input_refs: [askB.id, ansB.id],
      evidence_refs: [ansB.id],
    })

    const personB = add("outcome", "person", {
      r: 0,
      why: "missing details on B",
      input_refs: [ansB.id],
      evidence_refs: [ansB.id],
    })

    const gs = F.grades(rows, seq, seq)
    expect(gs.find((g) => g.id === detB.id)).toMatchObject({ ok: false, refused: "person_later" })
    expect(gs.find((g) => g.id === personB.id)).toMatchObject({ ok: true, r: 0 })
    expect(gs.find((g) => g.id === detA.id)).toMatchObject({ ok: true, r: 1 })

    const [postA] = F.foldFrom(rows, [String(selA.cell)], seq, seq)
    expect(postA!.alpha).toBeGreaterThan(1)

    // Even when a person outcome cites askB directly (and askB cites ancestorAsk), detA must remain counted.
    const personOnAskB = add("outcome", "person", {
      r: 0,
      why: "direct ask grade on B",
      input_refs: [askB.id],
    })
    const gs2 = F.grades(rows, seq, seq)
    expect(gs2.find((g) => g.id === detB.id)).toMatchObject({ ok: false, refused: "person_later" })
    expect(gs2.find((g) => g.id === detA.id)).toMatchObject({ ok: true, r: 1 })
    expect(personOnAskB.id).toBeTruthy()
  })
})
