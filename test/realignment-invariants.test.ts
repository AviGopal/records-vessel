// SPDX-License-Identifier: MIT
import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { foldFrom, allTemplateOwnStats } from "../src/fold"
import { POSTERIOR_INPUTS, READ_INPUTS } from "../src/summary"
import type { Row } from "../src/store"
import { type Fake, fake, freePort, healthy, run, until } from "./harness"

const mk = (seq: number, shape: string, role: string, extra: Record<string, unknown> = {}): Row => ({
  id: `r${seq}`, seq, shape, role, writer: role === "owner" ? "owner" : role === "person" ? "u1" : "walk-vessel",
  t: new Date(1700000000000 + seq * 1000).toISOString(), input_refs: [], ...extra,
})

describe("realignment invariants in records-vessel", () => {
  test("READ_INPUTS and POSTERIOR_INPUTS expose structured schemas", () => {
    expect(READ_INPUTS.properties).toHaveProperty("shape")
    expect(READ_INPUTS.properties).toHaveProperty("limit")
    expect(POSTERIOR_INPUTS.required).toEqual(["cells", "as_of_seq"])
  })

  test("served_model failover credits the actually served channel rather than the failed primary channel", () => {
    const rows: Row[] = [
      mk(1, "credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.9, depth: 8 }),
      mk(2, "channel", "owner", { id: "ch-primary", calls: [{ pointer: { type: "llm_completion", model: "primary-model" } }] }),
      mk(3, "channel", "owner", { id: "ch-fallback", calls: [{ pointer: { type: "llm_completion", model: "fallback-model" } }] }),
      mk(4, "world_changed", "person", { text: "hello" }),
      mk(5, "selection", "walk", { arm: "treated", root: "r4", a: "produce/answer/ch-primary", cell: "produce/answer/ch-primary|world_changed,asker:person", pool_refs: ["r4"] }),
      mk(6, "answer", "described", { selection_ref: "r5", input_refs: ["r4"], producer: "fallback-model", spend: { model: "fallback-model", fallback_from: "primary-model" } }),
      mk(7, "outcome", "person", { r: 1, input_refs: ["r4", "r6"] }),
    ]
    const [pPrimary, pFallback] = foldFrom(rows, [
      "produce/answer/ch-primary|world_changed,asker:person",
      "produce/answer/ch-fallback|world_changed,asker:person",
    ], 7, 7)
    expect(pFallback!.from).toBe("cell")
    expect(pFallback!.alpha).toBe(2)
    expect(pPrimary!.from).toBe("kind")
  })

  test("allTemplateOwnStats tracks untruncated template runs above prior_count cap (n > 4)", () => {
    const rows: Row[] = [
      mk(1, "credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.9, depth: 8, prior_count: 4 }),
      mk(2, "activity_template", "walk", { id: "tpl-1", sig: { in: ["world_changed"], out: ["answer"] }, calls: [{ shape: "fs_read", pointer: {} }] }),
    ]
    let seq = 3
    for (let i = 0; i < 6; i++) {
      const ask = mk(seq++, "world_changed", "person", { text: `q${i}` })
      const sel = mk(seq++, "selection", "walk", { arm: "treated", root: ask.id, a: "run/tpl-1", cell: "run/tpl-1|world_changed,asker:person", pool_refs: [ask.id] })
      const out = mk(seq++, "answer", "described", { selection_ref: sel.id, input_refs: [ask.id] })
      const ok = mk(seq++, "outcome", "person", { r: 1, input_refs: [ask.id, out.id] })
      rows.push(ask, sel, out, ok)
    }
    const st = allTemplateOwnStats(rows, seq, seq).get("tpl-1")
    expect(st).toBeDefined()
    expect(st!.n).toBe(6)
    expect(st!.alpha).toBe(7)
  })

  let stop: () => void = () => {}
  afterEach(() => { stop(); stop = () => {} })

  const fresh = async () => {
    const NODE_KEY = "node-key-realign"
    const PERSON_KEY = "person-key-realign"
    const discovery: Fake = fake((path) => Response.json(path === "/heartbeat" ? { nextHeartbeatMs: 600000 } : { ok: true }))
    const identity: Fake = fake((_p, body) => body?.impulse?.pointer?.apiKey === PERSON_KEY
      ? Response.json({ success: true, data: { authenticated: true, keyId: "kid-p", ownerKind: "person" } })
      : Response.json({ success: false }, { status: 401 }))
    const dir = mkdtempSync(join(tmpdir(), "records-realign-"))
    const port = freePort()
    const vessel = run("src/index.ts", {
      RECORDS_VESSEL_ID: "records-realign", RECORDS_PORT: String(port), DISCOVERY_URL: discovery.url,
      RECORDS_ENDPOINT: `http://127.0.0.1:${port}`, RECORDS_DATA_DIR: dir, IDENTITY_VESSEL_URL: identity.url, METABOB_API_KEY: NODE_KEY,
    })
    stop = () => { vessel.kill(); discovery.stop(); identity.stop(); rmSync(dir, { recursive: true, force: true }) }
    await healthy(port)
    await until(() => discovery.seen.some((s) => s.path === "/register"), "/register")
    const call = async (key: string, pointer: object) => {
      const r = await fetch(`http://127.0.0.1:${port}/v2/impulses/resolve`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `ApiKey ${key}` }, body: JSON.stringify({ impulse: { pointer } }),
      })
      return (await r.json()) as any
    }
    const write = (key: string, row: object, as?: { writer: string; role: string }) => call(key, { type: "record_write", row, ...(as ?? {}) })
    return { NODE_KEY, PERSON_KEY, call, write }
  }

  test("waitExact returns newest arm row, shared bounds templates/descriptors by arm as_of_seq, and omitted posterior as_of_seq defaults to head", async () => {
    const { NODE_KEY, PERSON_KEY, call, write } = await fresh()
    const owner = { writer: "owner", role: "owner" }
    const walk = { writer: "walk-vessel", role: "walk" }
    const desc = { writer: "described-shape-vessel", role: "described" }

    await write(NODE_KEY, { shape: "arm", vessel_id: "walk-vessel", arm: "treated", as_of_seq: 9007199254740991, input_refs: [] }, owner)
    const ask = await write(PERSON_KEY, { shape: "world_changed", what: "check" })
    const sel = await write(NODE_KEY, { shape: "selection", arm: "treated", root: ask.id, a: "produce/answer", cell: "produce/answer|world_changed,asker:person", pool_refs: [ask.id], input_refs: [ask.id] }, walk)
    const toolOut = await write(NODE_KEY, { shape: "fsReadResult", content: "ok", selection_ref: sel.id, input_refs: [ask.id] }, walk)
    const ans = await write(NODE_KEY, { shape: "answer", text: "done", selection_ref: sel.id, input_refs: [ask.id], uses: [toolOut.id] }, desc)
    await write(PERSON_KEY, { shape: "outcome", r: 1, input_refs: [ans.id] })
    const tpl = await write(NODE_KEY, { shape: "activity_template", selection_ref: sel.id, root: ask.id, input_refs: [ask.id, toolOut.id], sig: { in: ["world_changed"], out: ["fsReadResult"] }, calls: [{ shape: "fs_read", pointer: { path: "README.md" } }] }, walk)
    const descRow = await write(NODE_KEY, { shape: "shape_description", of: "custom_out", description: "coined", selection_ref: sel.id, input_refs: [ask.id] }, desc)

    // With treated arm (as_of_seq = MAX_SEQ), shared admits both earned template and described descriptor
    const epTreated = await call(NODE_KEY, { type: "record_read", episode: "walk-vessel", roots: "all" })
    const treatedSharedIds = epTreated.shared.map((r: any) => r.id)
    expect(treatedSharedIds).toContain(tpl.id)
    expect(treatedSharedIds).toContain(descRow.id)

    // Omitted as_of_seq on posterior defaults to head (not NaN), returning learned context posterior
    const postCtx = await call(NODE_KEY, { type: "posterior", cells: ["context|answer|fsReadResult"] })
    expect(postCtx.posts[0].from).toBe("cell")
    expect(postCtx.posts[0].alpha).toBeGreaterThan(postCtx.posts[0].beta)

    // Flip arm to frozen (as_of_seq: 0): waitExact latches newest arm and shared excludes post-boot templates/descriptors
    const frozenArm = await write(NODE_KEY, { shape: "arm", vessel_id: "walk-vessel", arm: "frozen", as_of_seq: 0, input_refs: [] }, owner)
    const waited = await call(NODE_KEY, { type: "record_wait_exact", shapes: ["arm"], after_seq: 0, where: { vessel_id: "walk-vessel" } })
    expect(waited.id).toBe(frozenArm.id)
    expect(waited.arm).toBe("frozen")
    expect(waited.as_of_seq).toBe(0)

    const epFrozen = await call(NODE_KEY, { type: "record_read", episode: "walk-vessel", roots: "all" })
    const frozenSharedIds = epFrozen.shared.map((r: any) => r.id)
    expect(frozenSharedIds).not.toContain(tpl.id)
    expect(frozenSharedIds).not.toContain(descRow.id)
  })

  test("admittedEarnedTemplates transitively keeps template_ref child templates in shared when >8 newer fresh templates exist", async () => {
    const { NODE_KEY, PERSON_KEY, call, write } = await fresh()
    const owner = { writer: "owner", role: "owner" }
    const walk = { writer: "walk-vessel", role: "walk" }
    const desc = { writer: "described-shape-vessel", role: "described" }

    await write(NODE_KEY, { shape: "arm", vessel_id: "walk-vessel", arm: "treated", as_of_seq: 9007199254740991, input_refs: [] }, owner)
    const ask = await write(PERSON_KEY, { shape: "world_changed", what: "compose" })
    const sel = await write(NODE_KEY, { shape: "selection", arm: "treated", root: ask.id, a: "produce/answer", cell: "produce/answer|world_changed,asker:person", pool_refs: [ask.id], input_refs: [ask.id] }, walk)
    const ans = await write(NODE_KEY, { shape: "answer", text: "ok", selection_ref: sel.id, input_refs: [ask.id] }, desc)
    await write(PERSON_KEY, { shape: "outcome", r: 1, input_refs: [ans.id] })

    const child = await write(NODE_KEY, { shape: "activity_template", selection_ref: sel.id, root: ask.id, input_refs: [ask.id], sig: { in: ["world_changed"], out: ["fileContent"] }, calls: [{ shape: "fs_read", pointer: { path: "a" } }] }, walk)
    for (let i = 0; i < 9; i++) {
      await write(NODE_KEY, { shape: "activity_template", selection_ref: sel.id, root: ask.id, input_refs: [ask.id], sig: { in: ["world_changed"], out: ["fileContent"] }, calls: [{ shape: "fs_read", pointer: { path: `filler-${i}` } }] }, walk)
    }
    const parent = await write(NODE_KEY, { shape: "activity_template", selection_ref: sel.id, root: ask.id, input_refs: [ask.id], sig: { in: ["world_changed"], out: ["fileContent"] }, calls: [{ shape: "activity_template", pointer: { template_ref: child.id } }, { shape: "fs_read", pointer: { path: "b" } }] }, walk)

    const ep = await call(NODE_KEY, { type: "record_read", episode: "walk-vessel", roots: "all" })
    const ids = ep.shared.map((r: any) => r.id)
    expect(ids).toContain(parent.id)
    expect(ids).toContain(child.id)
  })
})
