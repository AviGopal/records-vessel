// SPDX-License-Identifier: MIT
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Fake, exitsNaming, fake, freePort, healthy, run, until } from "./harness"

const NODE_KEY = "node-key-for-test"
const PERSON_KEY = "person-key-for-test"
const OPERATOR_KEY = "operator-key-for-test"
const KINDLESS_KEY = "kindless-key-for-test"
const UNCLASSIFIED_KEY = "unclassified-key-for-test"
const PEER_KEY = "peer-key-for-test"
const DOWN_KEY = "identity-cannot-answer-for-test"
const REMARKED_KEY = "remarked-key-for-test"
let remarked = "operator" // the class identity gives REMARKED_KEY now: a test changes it between writes

let discovery: Fake
let identity: Fake
let dir: string
let port: number
let vessel: ReturnType<typeof run>

const env = (): Record<string, string> => ({
  RECORDS_VESSEL_ID: "records-test",
  RECORDS_PORT: String(port),
  DISCOVERY_URL: discovery.url,
  RECORDS_ENDPOINT: `http://127.0.0.1:${port}`,
  RECORDS_DATA_DIR: dir,
  IDENTITY_VESSEL_URL: identity.url,
  METABOB_API_KEY: NODE_KEY,
})

const call = async (key: string, pointer: object) => {
  const r = await fetch(`http://127.0.0.1:${port}/v2/impulses/resolve`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `ApiKey ${key}` },
    body: JSON.stringify({ impulse: { pointer } }),
  })
  return { status: r.status, body: (await r.json()) as any }
}

const write = (key: string, row: object, as?: { writer: string; role: string }) =>
  call(key, { type: "record_write", row, ...(as ?? {}) })

beforeAll(async () => {
  discovery = fake((path) => Response.json(path === "/heartbeat" ? { nextHeartbeatMs: 600000 } : { ok: true }))
  identity = fake((_path, body) => {
    const k = body?.impulse?.pointer?.apiKey
    if (k === PERSON_KEY) return Response.json({ success: true, data: { authenticated: true, keyId: "kid-person", ownerKind: "person" } })
    if (k === OPERATOR_KEY) return Response.json({ success: true, data: { authenticated: true, keyId: "kid-operator", ownerKind: "operator" } })
    if (k === KINDLESS_KEY) return Response.json({ success: true, data: { authenticated: true, keyId: "kid-kindless" } })
    if (k === UNCLASSIFIED_KEY) return Response.json({ success: true, data: { authenticated: true, keyId: "kid-unclassified", ownerKind: "unclassified" } })
    if (k === PEER_KEY) return Response.json({ success: true, data: { authenticated: true, keyId: "kid-peer", ownerKind: "peer" } })
    if (k === DOWN_KEY) return new Response("identity is down", { status: 503 })
    if (k === REMARKED_KEY) return Response.json({ success: true, data: { authenticated: true, keyId: "kid-remarked", ownerKind: remarked } })
    return Response.json({ success: false }, { status: 401 })
  })
  dir = mkdtempSync(join(tmpdir(), "records-test-"))
  port = freePort()
  vessel = run("src/index.ts", env())
  await healthy(port)
  await until(() => discovery.seen.some((s) => s.path === "/register"), "/register")
})

afterAll(() => {
  vessel?.kill()
  discovery?.stop()
  identity?.stop()
  rmSync(dir, { recursive: true, force: true })
})

describe("records vessel", () => {
  test("/health answers 200 with the vessel id only", async () => {
    const r = await fetch(`http://127.0.0.1:${port}/health`)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ vessel: "records-test" })
  })

  test("registers its shapes with discovery under the node key, with no forward time limit", () => {
    const reg = discovery.seen.find((s) => s.path === "/register")
    expect(reg?.auth).toBe(`ApiKey ${NODE_KEY}`)
    const body = reg?.body as { shapes: string[]; resolve_timeout_ms: number; endpoint: string }
    expect(body.shapes).toEqual(expect.arrayContaining(["record_write", "record_read", "record_wait", "posterior"]))
    expect(body.resolve_timeout_ms).toBe(2147483647)
  })

  test("node-self writes under the writer and role it declares, without asking identity", async () => {
    const before = identity.seen.length
    const r = await write(NODE_KEY, { shape: "note", text: "a" }, { writer: "walk-test", role: "walk" })
    expect(r.status).toBe(200)
    expect(r.body.writer).toBe("walk-test")
    expect(r.body.role).toBe("walk")
    expect(identity.seen.length).toBe(before)
  })

  test("node-self must declare writer and role", async () => {
    expect((await write(NODE_KEY, { shape: "note" })).status).toBe(400)
  })

  test("another key is validated by identity and written as a person under its key id", async () => {
    const r = await write(PERSON_KEY, { shape: "note", text: "b" }, { writer: "walk-test", role: "owner" })
    expect(r.status).toBe(200)
    expect(r.body.writer).toBe("kid-person")
    expect(r.body.role).toBe("person")
  })

  test("[MUST-FAIL] the node key cannot write a person row: a person row is only ever stamped from a person's key", async () => {
    const forged = await write(NODE_KEY, { shape: "outcome", r: 1 }, { writer: "kid-person", role: "person" })
    expect(forged.status).toBe(403)
    const real = await write(PERSON_KEY, { shape: "outcome", r: 1 })
    expect(real.status).toBe(200)
    expect(real.body.role).toBe("person")
    expect(real.body.writer).toBe("kid-person")
  })

  test("[MUST-FAIL] a gap row is written only under the node's own key: a person key gets 403, and nothing is written", async () => {
    const before = (await call(NODE_KEY, { type: "record_read", shape: "gap" })).body.length
    const refused = await write(PERSON_KEY, { shape: "gap", gap_id: "g1", status: "open", summary: "x" })
    expect(refused.status).toBe(403)
    expect((await call(NODE_KEY, { type: "record_read", shape: "gap" })).body.length).toBe(before)
    const ok = await write(NODE_KEY, { shape: "gap", gap_id: "g1", status: "open", summary: "x" }, { writer: "pull-sync", role: "detector" })
    expect(ok.status).toBe(200)
    expect(ok.body.role).toBe("detector")
  })

  test("[MUST-FAIL] a key identity marks as a person's writes as a person, one it marks an operator's as an operator, any other unmarked", async () => {
    const as = async (key: string) => ((await write(key, { shape: "note", text: key })).body as { role?: string; writer?: string })
    expect(await as(PERSON_KEY)).toMatchObject({ role: "person", writer: "kid-person" })
    expect(await as(OPERATOR_KEY)).toMatchObject({ role: "operator", writer: "kid-operator" })
    // identity said nothing, or marked it neither a person's nor an operator's: written, but unmarked (no ask)
    expect(await as(KINDLESS_KEY)).toMatchObject({ role: "unmarked", writer: "kid-kindless" })
    expect(await as(UNCLASSIFIED_KEY)).toMatchObject({ role: "unmarked", writer: "kid-unclassified" })
    expect(await as(PEER_KEY)).toMatchObject({ role: "unmarked", writer: "kid-peer" })
    // identity unable to answer: nothing written, never as a person; the caller is told to ask again later, not refused
    const down = await write(DOWN_KEY, { shape: "note", text: "x" })
    expect(down.status).toBe(503)
  })

  test("[MUST-FAIL] a mark identity gives or takes back counts from the next write, not the next restart", async () => {
    const as = async () => ((await write(REMARKED_KEY, { shape: "note", text: remarked })).body as { role?: string })
    remarked = "operator"
    expect(await as()).toMatchObject({ role: "operator" })
    remarked = "person"
    expect(await as()).toMatchObject({ role: "person" })
    remarked = "operator"
    expect(await as()).toMatchObject({ role: "operator" })
  })

  test("a key identity rejects gets 401", async () => {
    expect((await write("not-a-key", { shape: "note" })).status).toBe(401)
  })

  test("owner shapes take owner rows only", async () => {
    expect((await write(PERSON_KEY, { shape: "channel", calls: [] })).status).toBe(403)
    expect((await write(NODE_KEY, { shape: "channel", calls: [] }, { writer: "walk-test", role: "walk" })).status).toBe(403)
    expect((await write(NODE_KEY, { shape: "channel", calls: [] }, { writer: "owner", role: "owner" })).status).toBe(200)
  })

  test("a described row must cite an existing selection", async () => {
    const as = { writer: "described-test", role: "described" }
    expect((await write(NODE_KEY, { shape: "answer", selection_ref: "missing" }, as)).status).toBe(403)
    const sel = await write(NODE_KEY, { shape: "selection", arm: "treated", cell: "c" }, { writer: "walk-test", role: "walk" })
    expect((await write(NODE_KEY, { shape: "answer", selection_ref: sel.body.id }, as)).status).toBe(200)
  })

  test("[MUST-FAIL] latest_by answers the latest row of each value, before where: a gap closed since shows nothing", async () => {
    const det = { writer: "pull-sync", role: "detector" }
    const gap = (gap_id: string, status: string) => write(NODE_KEY, { shape: "gap", gap_id, status, summary: "s" }, det)
    await gap("lb-closed", "open")
    await gap("lb-closed", "open")
    await gap("lb-closed", "closed")
    await gap("lb-open", "open")
    const newest = (await gap("lb-open", "open")).body
    const got = (await call(NODE_KEY, { type: "record_read", shape: "gap", latest_by: "gap_id", where: { status: "open" } })).body as Array<{ id: string; gap_id: string }>
    const mine = got.filter((r) => String(r.gap_id).startsWith("lb-"))
    expect(mine.map((r) => [r.gap_id, r.id])).toEqual([["lb-open", newest.id]])
    // without latest_by the read is as before: every open row of both gaps
    const all = (await call(NODE_KEY, { type: "record_read", shape: "gap", where: { status: "open" } })).body as Array<{ gap_id: string }>
    expect(all.filter((r) => String(r.gap_id).startsWith("lb-")).length).toBe(4)
  })

  test("rows are appended to the data dir and read back in seq order", async () => {
    const lines = readFileSync(join(dir, "rows"), "utf-8").trim().split("\n").map((l) => JSON.parse(l))
    expect(lines.length).toBeGreaterThan(0)
    const read = await call(NODE_KEY, { type: "record_read", shape: "note" })
    expect(read.status).toBe(200)
    const seqs = (read.body as Array<{ seq: number }>).map((r) => r.seq)
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b))
  })

  test("record_lapsed lists each request's first past deadline that no grade judged, answered by the walk or not", async () => {
    const walk = { writer: "walk-test", role: "walk" }
    const desc = { writer: "described-test", role: "described" }
    const ask = (await write(PERSON_KEY, { shape: "world_changed", what: "q" })).body
    const ask2 = (await write(PERSON_KEY, { shape: "world_changed", what: "q2" })).body
    const sel = (await write(NODE_KEY, { shape: "selection", arm: "treated", cell: "c" }, walk)).body
    const due = (within_ms: number, req: string) => write(NODE_KEY, { shape: "due", within_ms, selection_ref: sel.id, input_refs: [req] }, desc)
    const lapsedDue = (await due(1, ask.id)).body
    await due(3_600_000, ask.id)
    const answeredDue = (await due(1, ask2.id)).body
    await write(NODE_KEY, { shape: "answer", text: "a", selection_ref: sel.id, input_refs: [ask2.id] }, desc)
    const gradedDue = (await due(1, ask.id)).body
    await write(PERSON_KEY, { shape: "world_changed", what: "guessed" })
    await write(NODE_KEY, { shape: "due", at: Date.now() - 86_400_000, selection_ref: sel.id, input_refs: [ask.id] }, desc)
    await Bun.sleep(20)
    await write(NODE_KEY, { shape: "outcome", r: 0, selection_ref: sel.id, input_refs: [ask.id, gradedDue.id], evidence_refs: [gradedDue.id] }, desc)
    const got = await call(NODE_KEY, { type: "record_lapsed", deadline_shape: "due", answer_shape: "answer" })
    expect(got.status).toBe(200)
    // ask: the grader's r 0 on gradedDue counts for nothing (the rule records deadlines), so it closes nothing: ask's
    // first deadline (lapsedDue) passed ungraded and is listed; gradedDue, which a grade was written of, is not.
    // ask2: an answer from the walk alone does not end a request, so its first deadline lapsed.
    expect((got.body as Array<{ id: string }>).map((r) => r.id).sort()).toEqual([lapsedDue.id, answeredDue.id].sort())
    // [MUST-FAIL] once a grade is written of it, a deadline is not listed again, though that grade counts for nothing:
    // listed, the grader would be shown it, and write it, every time
    await write(NODE_KEY, { shape: "outcome", r: 0, selection_ref: sel.id, input_refs: [ask.id, lapsedDue.id], evidence_refs: [lapsedDue.id] }, desc)
    const again = await call(NODE_KEY, { type: "record_lapsed", deadline_shape: "due", answer_shape: "answer" })
    expect((again.body as Array<{ id: string }>).map((r) => r.id)).toEqual([answeredDue.id])
    expect(lapsedDue.id).toBeDefined()
    expect((await call(NODE_KEY, { type: "record_lapsed" })).status).toBe(400)
  })

  test("a grade written before the deadline does not hide the lapse", async () => {
    const walk = { writer: "walk-test", role: "walk" }
    const desc = { writer: "described-test", role: "described" }
    const ask = (await write(PERSON_KEY, { shape: "world_changed", what: "q3" })).body
    const sel = (await write(NODE_KEY, { shape: "selection", arm: "treated", cell: "c" }, walk)).body
    const soon = (await write(NODE_KEY, { shape: "due", within_ms: 1500, selection_ref: sel.id, input_refs: [ask.id] }, desc)).body
    await write(NODE_KEY, { shape: "outcome", r: 0, selection_ref: sel.id, input_refs: [ask.id, soon.id], evidence_refs: [soon.id] }, desc)
    await Bun.sleep(2000)
    const got = await call(NODE_KEY, { type: "record_lapsed", deadline_shape: "due", answer_shape: "answer" })
    expect((got.body as Array<{ id: string }>).map((r) => r.id)).toContain(soon.id)
  })

  test("a late grade the fold refuses (r 1 on a deadline) does not hide the lapse", async () => {
    const desc = { writer: "described-test", role: "described" }
    const ask = (await write(PERSON_KEY, { shape: "world_changed", what: "q4" })).body
    const sel = (await write(NODE_KEY, { shape: "selection", arm: "treated", cell: "c" }, { writer: "walk-test", role: "walk" })).body
    const d = (await write(NODE_KEY, { shape: "due", within_ms: 1, selection_ref: sel.id, input_refs: [ask.id] }, desc)).body
    await Bun.sleep(20)
    await write(NODE_KEY, { shape: "outcome", r: 1, selection_ref: sel.id, input_refs: [ask.id, d.id], evidence_refs: [d.id] }, desc)
    const got = await call(NODE_KEY, { type: "record_lapsed", deadline_shape: "due", answer_shape: "answer" })
    expect((got.body as Array<{ id: string }>).map((r) => r.id)).toContain(d.id)
  })

  test("a row's deadline comes from records' clock and its within_ms, never from the writer", async () => {
    const sel = (await write(NODE_KEY, { shape: "selection", arm: "treated", cell: "c" }, { writer: "walk-test", role: "walk" })).body
    const before = Date.now()
    const due = (await write(NODE_KEY, { shape: "due", within_ms: 600_000, at: 1, selection_ref: sel.id }, { writer: "described-test", role: "described" })).body
    expect(due.at).toBe(Date.parse(due.t) + 600_000)
    expect(due.at).toBeGreaterThanOrEqual(before + 600_000)
  })

  test("[MUST-FAIL] a wait given until answers null by then when no row comes, and the row when one does", async () => {
    const quiet = Date.now()
    const none = await call(NODE_KEY, { type: "record_wait", shapes: ["nothing_writes_this"], after_seq: 1e12, until: Date.now() + 300 })
    expect(none.status).toBe(200)
    expect(none.body).toBeNull()
    expect(Date.now() - quiet).toBeLessThan(5_000)
    const mark = (await write(NODE_KEY, { shape: "wait_mark" }, { writer: "walk-test", role: "walk" })).body as { seq: number }
    const pending = call(NODE_KEY, { type: "record_wait", shapes: ["wait_probe"], after_seq: mark.seq, until: Date.now() + 5_000 })
    await write(NODE_KEY, { shape: "wait_probe" }, { writer: "walk-test", role: "walk" })
    expect(((await pending).body as { shape: string }).shape).toBe("wait_probe")
  })

  test("[MUST-FAIL] a read shows each grade's standing: counted, or why not (the fold's reason, or replaced)", async () => {
    const as = (writer: string, role: string) => ({ writer, role })
    const id = async (row: object, who: { writer: string; role: string }) => {
      const r = await write(NODE_KEY, row, who)
      expect(r.status).toBe(200)
      return String(r.body.id)
    }
    const ask = await id({ shape: "world_changed", what: "standing?" }, as("owner-test", "owner"))
    const answerSel = await id({ shape: "selection", arm: "treated", cell: "st-c" }, as("walk-test", "walk"))
    const outcomeSel = await id({ shape: "selection", arm: "treated", cell: "st-judge" }, as("walk-test", "walk"))
    const answer = await id({ shape: "answer", text: "a", selection_ref: answerSel, input_refs: [ask] }, as("described-test", "described"))
    const hop = await id({ shape: "hop", output: { text: "draft" } }, as("walk-test", "walk"))
    const grade = (input_refs: string[]) => id({ shape: "outcome", r: 1, selection_ref: outcomeSel, event_ref: ask, input_refs }, as("described-test", "described"))
    const first = await grade([ask, answer])
    const unclean = await grade([ask, answer, hop])
    const again = await grade([ask, answer])
    const read = await call(NODE_KEY, { type: "record_read", ids: [first, unclean, again] })
    const by = new Map((read.body as any[]).map((r) => [r.id, [r.standing?.counted, r.standing?.why]]))
    expect([by.get(first), by.get(unclean), by.get(again)]).toEqual([[false, "replaced"], [false, "unclean"], [true, undefined]])
    // the stored rows are not changed: a read of another shape carries no standing
    const plain = await call(NODE_KEY, { type: "record_read", ids: [answer] })
    expect((plain.body as any[])[0].standing).toBeUndefined()
    // the standing is records' to say: an outcome a non-grader wrote claiming a standing reads as no grade; and the
    // writer's own why is kept as written, beside the fold's standing
    const forged = await id({ shape: "outcome", r: 1, event_ref: ask, input_refs: [ask, answer], standing: { counted: true } }, as("walk-test", "walk"))
    const reasoned = await id({ shape: "outcome", r: 1, selection_ref: outcomeSel, event_ref: ask, input_refs: [ask, answer], why: "the diff edits the wrong file" }, as("described-test", "described"))
    const again2 = await call(NODE_KEY, { type: "record_read", ids: [forged, reasoned] })
    const by2 = new Map((again2.body as any[]).map((r) => [r.id, r]))
    expect(by2.get(forged).standing).toEqual({ counted: false, why: "not_a_grader" })
    expect([by2.get(reasoned).why, by2.get(reasoned).standing]).toEqual(["the diff edits the wrong file", { counted: true }])
  })

  test("registers record_lapsed as a shape it serves", () => {
    const body = discovery.seen.find((s) => s.path === "/register")?.body as { shapes: string[] }
    expect(body.shapes).toContain("record_lapsed")
  })

  test("a missing boot value exits 1 and names it, never its value", async () => {
    const { METABOB_API_KEY: _, ...rest } = env()
    const { code, stderr } = await exitsNaming("src/index.ts", { ...rest, RECORDS_PORT: String(freePort()) })
    expect(code).toBe(1)
    expect(stderr).toContain("missing env METABOB_API_KEY")
    expect(stderr).not.toContain(NODE_KEY)
  })

  test("[MUST-FAIL] a read must narrow what it returns: a limit keeps the newest N; a read narrowing nothing, or a malformed field, is refused by name (400)", async () => {
    for (const n of [1, 2, 3]) await write(NODE_KEY, { shape: "guard_probe", n, input_refs: [] }, { writer: "w", role: "walk" })
    const one = await call(NODE_KEY, { type: "record_read", shape: "guard_probe", limit: 1 })
    expect([one.status, one.body.length, one.body[0]?.n]).toEqual([200, 1, 3])
    const two = await call(NODE_KEY, { type: "record_read", shape: "guard_probe", limit: 2 })
    expect(two.body.map((r: any) => r.n)).toEqual([2, 3]) // the newest two, in seq order
    // narrowing nothing, by effect: after_seq, has and latest_by alone still answer rows of every shape (after_seq 0 is
    // the whole store), so alone they are refused like {}
    for (const p of [{}, { stored: true }, { where: {} }, { after_seq: 0 }, { has: "n" }, { latest_by: "n" }]) {
      const r = await call(NODE_KEY, { type: "record_read", ...p })
      expect([JSON.stringify(p), r.status, String(r.body?.failure?.body).startsWith("record_read names nothing to narrow by")]).toEqual([JSON.stringify(p), 400, true])
    }
    // beside a shape they narrow as before; a limit alone bounds the answer; the other read forms are not refused
    expect((await call(NODE_KEY, { type: "record_read", shape: "guard_probe", after_seq: 0 })).body.length).toBe(3)
    expect((await call(NODE_KEY, { type: "record_read", limit: 1 })).body.length).toBe(1)
    expect((await call(NODE_KEY, { type: "record_read", head: true })).status).toBe(200)
    // a malformed field is the caller's, refused by name before any row is read: never a 500 blamed on records
    for (const [p, says] of [[{ ids: 5 }, "record_read ids is not a list of ids"], [{ shape: "guard_probe", where: null }, "record_read where is not an object"],
      [{ shape: "guard_probe", limit: 0 }, "record_read limit must be a whole number above 0"], [{ shape: "guard_probe", after_seq: "x" }, "record_read after_seq is not a number"]] as const) {
      const r = await call(NODE_KEY, { type: "record_read", ...p })
      expect([JSON.stringify(p), r.status, r.body?.failure?.body]).toEqual([JSON.stringify(p), 400, says])
    }
    // a pointer naming no shape records serves is still the caller's: 400
    expect((await call(NODE_KEY, { type: "no_such_shape" })).status).toBe(400)
  })

  test("record_read ignores the walk transport's call_id when it narrows: a shape or limit read answers rows", async () => {
    // The walk's transport stamps call_id on every record_read it carries; the declared inputs call it
    // transport, ignored — so a query that narrows (shape, limit) answers WAL rows, not one call.
    const one = await call(NODE_KEY, { type: "record_read", shape: "guard_probe", limit: 1, call_id: "transport-call-id" })
    expect([one.status, one.body.length, one.body[0]?.n]).toEqual([200, 1, 3])
    const all = await call(NODE_KEY, { type: "record_read", shape: "guard_probe", call_id: "transport-call-id" })
    expect(all.status).toBe(200)
    expect(Array.isArray(all.body)).toBe(true)
    expect(all.body.every((r: any) => r.shape === "guard_probe")).toBe(true)
    // a call_id naming nothing else still reads one call by its id
    const none = await call(NODE_KEY, { type: "record_read", call_id: "no-such-call" })
    expect([none.status, none.body]).toEqual([200, []])
  })

})
