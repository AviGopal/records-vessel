// SPDX-License-Identifier: MIT
// Which request the walk works, and what it sees of it. Measured on a running node before this: the root was the
// single NEWEST exogenous row, so a person request was evicted unanswered a minute after it was made, and a request the
// walk had graded as answered 37 times was still worked. Now the root is the oldest open request: closed by a person's
// verdict at r 1 or by a lapse, never by the walk grading itself; the walk's arm only when none is open; and the
// episode holds only rows descended from the root.
import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Fake, fake, freePort, healthy, run, until } from "./harness"

const NODE_KEY = "node-key-for-test"
const PERSON_KEY = "person-key-for-test"
const OPERATOR_KEY = "operator-key-for-test"
const UNMARKED_KEY = "unmarked-key-for-test"
const WALK = "walk-test"
const walk = { writer: WALK, role: "walk" }
const desc = { writer: "described-test", role: "described" }
const owner = { writer: "owner", role: "owner" }

let stop: () => void = () => {}
afterEach(() => stop())

// One records process on a fresh store per test: the episode depends on every row.
const fresh = async () => {
  const discovery: Fake = fake((path) => Response.json(path === "/heartbeat" ? { nextHeartbeatMs: 600000 } : { ok: true }))
  const identity: Fake = fake((_p, body) => body?.impulse?.pointer?.apiKey === PERSON_KEY
    ? Response.json({ success: true, data: { authenticated: true, keyId: "kid-person", ownerKind: "person" } })
    : body?.impulse?.pointer?.apiKey === OPERATOR_KEY
      ? Response.json({ success: true, data: { authenticated: true, keyId: "kid-operator", ownerKind: "operator" } })
      : body?.impulse?.pointer?.apiKey === UNMARKED_KEY
        ? Response.json({ success: true, data: { authenticated: true, keyId: "kid-unmarked", ownerKind: "unclassified" } })
        : Response.json({ success: false }, { status: 401 }))
  const dir = mkdtempSync(join(tmpdir(), "records-episode-"))
  const port = freePort()
  const vessel = run("src/index.ts", {
    RECORDS_VESSEL_ID: "records-test", RECORDS_PORT: String(port), DISCOVERY_URL: discovery.url,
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
  const episode = async (): Promise<string[]> => ((await call(NODE_KEY, { type: "record_read", episode: WALK })) as Array<{ id: string }>).map((r) => r.id)
  const episodes = async () => (await call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all" })) as
    { shared: Array<{ id: string }>; roots: Array<{ root: { id: string }; rows: Array<{ id: string }> }> }
  const lapsed = async (more: Record<string, unknown> = {}): Promise<string[]> =>
    ((await call(NODE_KEY, { type: "record_lapsed", deadline_shape: "due", answer_shape: "answer", ...more })) as Array<{ id: string }>).map((r) => r.id)
  const ask = (what: string) => write(PERSON_KEY, { shape: "world_changed", what })
  const arm = () => write(NODE_KEY, { shape: "arm", vessel_id: WALK, arm: "treated" }, owner)
  const select = (root: string) => write(NODE_KEY, { shape: "selection", arm: "treated", cell: "c", pool_refs: [root], input_refs: [root] }, walk)
  return { write, episode, episodes, lapsed, ask, arm, select, call }
}

describe("the walk's episode", () => {
  test("[MUST-FAIL] an outcome the walk reads carries its standing, the same as a plain read shows: a refused grade reads as refused", async () => {
    const r = await fresh()
    await r.arm()
    const ask = await r.ask("make a change")
    const sel = await r.select(ask.id)
    const answer = await r.write(NODE_KEY, { shape: "answer", text: "I will make the change", selection_ref: sel.id, input_refs: [ask.id] }, desc)
    const hop = await r.write(NODE_KEY, { shape: "hop", output: { text: "draft" }, input_refs: [ask.id] }, walk)
    const judging = await r.select(ask.id)
    // A grade that saw a walk hop is refused (unclean): the walk must not read it as one that counts.
    const graded = await r.write(NODE_KEY, { shape: "outcome", r: 1, selection_ref: judging.id, event_ref: ask.id, input_refs: [ask.id, answer.id, hop.id] }, desc)
    expect(graded.id).toBeDefined()
    const plain = ((await r.call(NODE_KEY, { type: "record_read", ids: [graded.id] })) as Array<{ standing?: unknown }>)[0].standing
    expect(plain).toEqual({ counted: false, why: "unclean" })
    const one = (await r.call(NODE_KEY, { type: "record_read", episode: WALK })) as Array<{ id: string; standing?: unknown }>
    expect(one.find((x) => x.id === graded.id)?.standing).toEqual(plain)
    const all = (await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all" })) as
      { shared: Array<{ id: string; standing?: unknown }>; roots: Array<{ rows: Array<{ id: string; standing?: unknown }> }> }
    const rows = [...all.shared, ...all.roots.flatMap((x) => x.rows)]
    const seen = rows.filter((x) => x.id === graded.id)
    expect(seen.length).toBeGreaterThan(0)
    for (const x of seen) expect(x.standing).toEqual(plain)
    // only outcomes carry one
    expect(rows.filter((x) => x.id !== graded.id).some((x) => x.standing !== undefined)).toBe(false)
  })

  test("[MUST-FAIL] an arm older than both requests does not pin the root: the oldest open request is it", async () => {
    const r = await fresh()
    const arm = await r.arm()
    const first = await r.ask("first")
    const second = await r.ask("second")
    const ep = await r.episode()
    expect(ep).toContain(first.id)
    expect(ep).not.toContain(second.id)
    expect(ep).not.toContain(arm.id)
  })

  test("[MUST-FAIL] the walk grading its own answer r 1 does not close a request; a person's verdict does", async () => {
    const r = await fresh()
    await r.arm()
    const first = await r.ask("first")
    const second = await r.ask("second")
    const sel = await r.select(first.id)
    const answer = await r.write(NODE_KEY, { shape: "answer", text: "a", selection_ref: sel.id, input_refs: [first.id] }, desc)
    const gradeSel = await r.select(first.id)
    await r.write(NODE_KEY, { shape: "outcome", r: 1, selection_ref: gradeSel.id, input_refs: [first.id, answer.id], evidence_refs: [answer.id] }, desc)
    expect(await r.episode()).toContain(first.id)
    await r.write(PERSON_KEY, { shape: "outcome", r: 1, input_refs: [answer.id] })
    const ep = await r.episode()
    expect(ep).not.toContain(first.id)
    expect(ep).toContain(second.id)
  })

  test("[MUST-FAIL] a lapse closes a request as failed, and the next request becomes the root", async () => {
    const r = await fresh()
    const first = await r.ask("first")
    const second = await r.ask("second")
    const third = await r.ask("third")
    const sel = await r.select(first.id)
    const due = await r.write(NODE_KEY, { shape: "due", within_ms: 1, selection_ref: sel.id, input_refs: [first.id] }, desc)
    await Bun.sleep(20)
    const gradeSel = await r.select(first.id)
    await r.write(NODE_KEY, { shape: "outcome", r: 0, selection_ref: gradeSel.id, input_refs: [first.id, due.id], evidence_refs: [due.id] }, desc)
    const ep = await r.episode()
    expect(ep).not.toContain(first.id)
    expect(ep).toContain(second.id) // the next open request, not the newest
    expect(ep).not.toContain(third.id)
  })

  test("[MUST-FAIL] a newer request's work is not in the older root's episode", async () => {
    const r = await fresh()
    const first = await r.ask("first")
    const second = await r.ask("second")
    const mine = await r.select(first.id)
    const theirs = await r.select(second.id)
    const hop = await r.write(NODE_KEY, { shape: "hop", phase: "ended", selection_ref: theirs.id, input_refs: [theirs.id] }, walk)
    const ep = await r.episode()
    expect(ep).toContain(mine.id)
    expect(ep).not.toContain(theirs.id)
    expect(ep).not.toContain(hop.id)
  })

  test("[MUST-FAIL] read with roots all: every open request, oldest first, each with only its own work; shared rows once", async () => {
    const r = await fresh()
    await r.arm()
    const ch = await r.write(NODE_KEY, { shape: "channel", calls: [] }, owner)
    const first = await r.ask("first")
    const second = await r.ask("second")
    const mine = await r.select(first.id)
    const theirs = await r.select(second.id)
    const all = await r.episodes()
    expect(all.roots.map((x) => x.root.id)).toEqual([first.id, second.id])
    expect(all.roots[0].rows.map((x) => x.id)).toContain(mine.id)
    expect(all.roots[0].rows.map((x) => x.id)).not.toContain(theirs.id)
    expect(all.roots[1].rows.map((x) => x.id)).toContain(theirs.id)
    expect(all.shared.filter((x) => x.id === ch.id)).toHaveLength(1)
    for (const e of all.roots) expect(e.rows.map((x) => x.id)).not.toContain(ch.id)
    expect(await r.episode()).toContain(first.id) // the old form is unchanged
    expect(await r.episode()).not.toContain(second.id)
  })

  test("[MUST-FAIL] an owner repository row is configuration: never a root, and shared once with every root's work", async () => {
    const r = await fresh()
    await r.arm()
    const repo = await r.write(NODE_KEY, { shape: "repository", repo: "some-repo", units: ["some.service"], roles: ["compute"], retired: false }, owner)
    const first = await r.ask("first")
    const second = await r.ask("second")
    const all = await r.episodes()
    expect(all.roots.map((x) => x.root.id)).toEqual([first.id, second.id])
    expect(all.shared.filter((x) => x.id === repo.id)).toHaveLength(1)
    const ep = await r.episode()
    expect(ep).toContain(repo.id)
    expect(ep).toContain(first.id)
  })

  test("[MUST-FAIL] a rhythm's template is shared though no run earned it; the rhythm row is shared; a retired rhythm's template is not", async () => {
    const r = await fresh()
    await r.arm()
    const first = await r.ask("first")
    const tpl = await r.write(NODE_KEY, { shape: "activity_template", sig: { in: [], out: ["gap"] }, calls: [{ shape: "walk_failure_detect", pointer: {} }] }, owner)
    const unnamed = await r.write(NODE_KEY, { shape: "activity_template", sig: { in: [], out: ["gap"] }, calls: [{ shape: "other_tool", pointer: {} }] }, owner)
    const rhythm = await r.write(NODE_KEY, { shape: "rhythm", template: tpl.id, every_rows: 500 }, owner)
    let shared = (await r.episodes()).shared.map((x: any) => x.id)
    expect(shared).toContain(rhythm.id)
    expect(shared).toContain(tpl.id)
    expect(shared).not.toContain(unnamed.id) // no rhythm names it, and no run earned it
    await r.write(NODE_KEY, { shape: "rhythm", template: tpl.id, every_rows: 500, retired: true }, owner)
    shared = (await r.episodes()).shared.map((x: any) => x.id)
    expect(shared).not.toContain(tpl.id)
    expect((await r.episodes()).roots.map((x) => x.root.id)).toEqual([first.id]) // configuration, never a root
  })

  test("[MUST-FAIL] only the owner writes a rhythm row: a walk, described or person write is refused", async () => {
    const r = await fresh()
    await r.arm()
    for (const [key, as] of [[NODE_KEY, walk], [NODE_KEY, desc], [PERSON_KEY, undefined]] as const) {
      const w = await r.write(key, { shape: "rhythm", template: "t", every_rows: 1 }, as)
      expect([as?.role ?? "person", w?.failure?.status]).toEqual([as?.role ?? "person", 403])
    }
  })

  test("[MUST-FAIL] only the owner writes a failure_rule row: a walk, described, detector or person write is refused", async () => {
    const r = await fresh()
    await r.arm()
    const detector = { writer: "walk-failure-detector", role: "detector" }
    for (const [key, as] of [[NODE_KEY, walk], [NODE_KEY, desc], [NODE_KEY, detector], [PERSON_KEY, undefined]] as const) {
      const w = await r.write(key, { shape: "failure_rule", target: "walk_failure", min_count: 1, write: true }, as)
      expect([as?.role ?? "person", w?.failure?.status]).toEqual([as?.role ?? "person", 403])
    }
    expect((await r.write(NODE_KEY, { shape: "failure_rule", target: "walk_failure", min_count: 5 }, owner)).role).toBe("owner")
  })

  test("[MUST-FAIL] only the owner writes a repository row: a walk, described or person write is refused, so none is shared", async () => {
    const r = await fresh()
    await r.arm()
    const first = await r.ask("first")
    const row = { shape: "repository", repo: "some-repo", units: [], roles: [], retired: false }
    for (const [key, as] of [[NODE_KEY, walk], [NODE_KEY, desc], [PERSON_KEY, undefined]] as const) {
      const w = await r.write(key, row, as)
      expect([as?.role ?? "person", w?.failure?.status]).toEqual([as?.role ?? "person", 403])
    }
    const all = await r.episodes()
    expect(all.shared.filter((x: any) => x.shape === "repository")).toHaveLength(0)
    expect(all.roots.map((x) => x.root.id)).toEqual([first.id])
  })

  test("[MUST-FAIL] a row the walk recorded from a tool's answer is in its request's episode, and only in its request's", async () => {
    const r = await fresh()
    const first = await r.ask("first")
    const second = await r.ask("second")
    const mine = await r.select(first.id)
    const theirs = await r.select(second.id)
    const diff = await r.write(NODE_KEY, { shape: "gitDiff", tree: "t1", selection_ref: mine.id, input_refs: [first.id] }, walk)
    const other = await r.write(NODE_KEY, { shape: "gitDiff", tree: "t2", selection_ref: theirs.id, input_refs: [second.id] }, walk)
    const all = await r.episodes()
    expect(all.roots[0].rows.map((x) => x.id)).toContain(diff.id)
    expect(all.roots[0].rows.map((x) => x.id)).not.toContain(other.id)
    expect(all.roots[1].rows.map((x) => x.id)).toContain(other.id)
  })

  test("[MUST-FAIL] a request answered only by its walk lapses at its FIRST deadline; a later deadline does not move it", async () => {
    const r = await fresh()
    const ask = await r.ask("first")
    const sel = await r.select(ask.id)
    const firstDue = await r.write(NODE_KEY, { shape: "due", within_ms: 1, selection_ref: sel.id, input_refs: [ask.id] }, desc)
    await r.write(NODE_KEY, { shape: "answer", text: "a", selection_ref: sel.id, input_refs: [ask.id] }, desc)
    await r.write(NODE_KEY, { shape: "due", within_ms: 3_600_000, selection_ref: sel.id, input_refs: [ask.id] }, desc)
    await Bun.sleep(20)
    expect(await r.lapsed()).toEqual([firstDue.id])
  })

  test("[MUST-FAIL] a lapsed read naming its requests answers only their deadlines; one naming none answers every request's", async () => {
    const r = await fresh()
    const first = await r.ask("first")
    const second = await r.ask("second")
    const mine = await r.write(NODE_KEY, { shape: "due", within_ms: 1, selection_ref: (await r.select(first.id)).id, input_refs: [first.id] }, desc)
    const theirs = await r.write(NODE_KEY, { shape: "due", within_ms: 1, selection_ref: (await r.select(second.id)).id, input_refs: [second.id] }, desc)
    await Bun.sleep(20)
    expect(await r.lapsed({ asks: [first.id] })).toEqual([mine.id])
    expect((await r.lapsed()).sort()).toEqual([mine.id, theirs.id].sort())
  })

  test("[MUST-FAIL] a failed move never closes a request or hides a lapse", async () => {
    const r = await fresh()
    const ask = await r.ask("first")
    const sel = await r.select(ask.id)
    const due = await r.write(NODE_KEY, { shape: "due", within_ms: 1, selection_ref: sel.id, input_refs: [ask.id] }, desc)
    await r.write(NODE_KEY, { shape: "failure", status: 422, body: "x", selection_ref: sel.id, input_refs: [ask.id, due.id] }, walk)
    await Bun.sleep(20)
    expect(await r.lapsed()).toEqual([due.id])
    expect((await r.episodes()).roots.map((x) => x.root.id)).toContain(ask.id)
  })

  test("a person's verdict before the first deadline ends the request: nothing lapses", async () => {
    const r = await fresh()
    const ask = await r.ask("first")
    const sel = await r.select(ask.id)
    await r.write(NODE_KEY, { shape: "due", within_ms: 300, selection_ref: sel.id, input_refs: [ask.id] }, desc)
    const answer = await r.write(NODE_KEY, { shape: "answer", text: "a", selection_ref: sel.id, input_refs: [ask.id] }, desc)
    await r.write(PERSON_KEY, { shape: "outcome", r: 1, input_refs: [answer.id] })
    await Bun.sleep(350)
    expect(await r.lapsed()).toEqual([])
  })

  test("[MUST-FAIL] the owner's precondition on a call is configuration every root shares, never a request; only the owner writes one", async () => {
    const r = await fresh()
    const arm = await r.arm()
    const req = await r.write(NODE_KEY, { shape: "requires", for: "git_worktree", needs: "change_wanted", where: { wanted: true } }, owner)
    let all = await r.episodes()
    expect(all.roots.map((x) => x.root.id)).toEqual([arm.id]) // idle: nothing to work
    expect(all.shared.map((x) => x.id)).toContain(req.id)
    const a = await r.ask("hello")
    all = await r.episodes()
    expect(all.roots.map((x) => x.root.id)).toEqual([a.id])
    expect(all.shared.map((x) => x.id)).toContain(req.id)
    expect((await r.write(PERSON_KEY, { shape: "requires", for: "x", needs: "y" })).failure?.status).toBe(403)
  })

  test("[MUST-FAIL] the owner's description of a shape is configuration, not a request", async () => {
    const r = await fresh()
    await r.arm()
    await r.write(NODE_KEY, { shape: "shape_description", of: "gap", description: "what a gap row is" }, owner)
    const all = await r.episodes()
    expect((all.roots as unknown as Array<{ root: { shape: string } }>).map((x) => x.root.shape)).toEqual(["arm"]) // idle: nothing to work
    expect((await r.write(PERSON_KEY, { shape: "shape_description", of: "x" })).failure?.status).toBe(403) // owner rows only
  })

  test("[MUST-FAIL] the owner's credits rule is configuration, not a request, and only the owner writes one", async () => {
    const r = await fresh()
    await r.arm()
    await r.write(NODE_KEY, { shape: "credits", target: "gap", by_call: "land_it" }, owner)
    const all = await r.episodes()
    expect((all.roots as unknown as Array<{ root: { shape: string } }>).map((x) => x.root.shape)).toEqual(["arm"]) // idle: nothing to work
    expect((await r.write(PERSON_KEY, { shape: "credits", target: "gap", by_call: "x" })).failure?.status).toBe(403) // owner rows only
  })

  test("[MUST-FAIL] the checks held for a person now: each gap's latest row, open, holding a claim; never an older row or a detector gap without one", async () => {
    const r = await fresh()
    const gapRow = (gap_id: string, status: string, extra: object = {}) =>
      r.write(NODE_KEY, { shape: "gap", gap_id, status, summary: "s", ...extra }, { writer: "pull-sync", role: "detector" })
    await gapRow("held", "open") // the gap before it was held: no claim
    const heldNow = await gapRow("held", "open", { claim: "The test is right: ..." })
    await gapRow("bare", "open") // a detector gap with no claim (22675, 23882)
    await gapRow("was-held", "open", { claim: "old claim" })
    await gapRow("was-held", "open") // its latest row no longer holds a claim
    await gapRow("closed", "open", { claim: "c" })
    await gapRow("closed", "closed", { claim: "c" })
    const got = (await r.call(NODE_KEY, { type: "record_read", shape: "gap", latest_by: "gap_id", where: { status: "open" }, has: "claim" })) as Array<Record<string, any>>
    expect(got.map((x) => x.id)).toEqual([heldNow.id])
  })

  test("[MUST-FAIL] a read of one root's calls answers every call made for it, of any shape, oldest first, with or without outputs; one call by its id", async () => {
    const r = await fresh()
    await r.arm()
    const w1 = await r.ask("the person's ask")
    const w2 = await r.ask("another ask")
    const sel = (root: string) => r.write(NODE_KEY, { shape: "selection", arm: "treated", cell: "c", root, pool_refs: [root], input_refs: [root] }, walk)
    const started = (s: { id: string }, type: string, call: string) =>
      r.write(NODE_KEY, { shape: "hop", phase: "started", kind: "call", pointer_type: type, call_id: call, selection_ref: s.id, input_refs: [s.id] }, walk)
    const s1 = await sel(w1.id)
    await started(s1, "clone_it", "c1")
    await r.write(NODE_KEY, { shape: "hop", phase: "ended", kind: "call", call_id: "c1", selection_ref: s1.id, output: { cwd: "/trees/a" }, input_refs: [s1.id] }, walk)
    await started(s1, "read_it", "c5")
    await r.write(NODE_KEY, { shape: "hop", phase: "ended", kind: "call", call_id: "c5", selection_ref: s1.id, output: { text: "y" }, input_refs: [s1.id] }, walk)
    const s2 = await sel(w2.id)
    await started(s2, "clone_it", "c3") // another root's call: not this root's
    const s3 = await sel(w1.id)
    await started(s3, "edit_it", "c2")
    const read = (q: object) => r.call(NODE_KEY, { type: "record_read", ...q }) as Promise<Array<Record<string, any>>>
    const bare = await read({ root: w1.id, calls: "all", output: false })
    expect(bare.map((c) => c.call_id)).toEqual(["c1", "c5", "c2"]) // every shape, its own root only, oldest first
    expect(bare.map((c) => c.type)).toEqual(["clone_it", "read_it", "edit_it"])
    expect(bare.map((c) => c.state)).toEqual(["ended", "ended", "started"])
    expect(bare.every((c) => !("output" in c))).toBe(true)
    const whole = await read({ root: w1.id, calls: "all" })
    expect(whole[0].output).toEqual({ cwd: "/trees/a" })
    const one = await read({ call_id: "c5" })
    expect(one.map((c) => [c.call_id, c.root, c.output])).toEqual([["c5", w1.id, { text: "y" }]])
    expect(await read({ root: "no-such-root", calls: "all" })).toEqual([])
    expect(await read({ call_id: "no-such-call" })).toEqual([])
  })

  test("[MUST-FAIL] a read of the walk's calls of named shapes answers each with its root, the root's state and the call's (abandoned once the walk moved on), never the rows behind them", async () => {
    const r = await fresh()
    await r.arm()
    const w1 = await r.ask("open request")
    const w2 = await r.ask("closed request")
    // the live forms: a selection names its root; a started hop names the shape called; an ended hop carries only call_id
    const sel = (root: string) => r.write(NODE_KEY, { shape: "selection", arm: "treated", cell: "c", root, pool_refs: [root], input_refs: [root], cands: "x".repeat(40_000) }, walk)
    // the walk's own order: a selection, then the calls it makes, one move at a time
    const started = (s: { id: string }, type: string, call: string) =>
      r.write(NODE_KEY, { shape: "hop", phase: "started", kind: "call", pointer_type: type, call_id: call, selection_ref: s.id, input_refs: [s.id] }, walk)
    const s1 = await sel(w1.id)
    await started(s1, "clone_it", "c1")
    await r.write(NODE_KEY, { shape: "hop", phase: "ended", kind: "call", call_id: "c1", selection_ref: s1.id, output: { cwd: "/trees/a" }, input_refs: [s1.id] }, walk)
    await started(s1, "read_it", "c5") // a shape not asked for, ended: not answered
    await r.write(NODE_KEY, { shape: "hop", phase: "ended", kind: "call", call_id: "c5", selection_ref: s1.id, output: {}, input_refs: [s1.id] }, walk)
    const s2 = await sel(w2.id)
    await started(s2, "clone_it", "c3")
    await r.write(NODE_KEY, { shape: "failure", call_id: "c3", selection_ref: s2.id, status: 0, body: "x", input_refs: [s2.id] }, walk)
    const s3 = await sel(w1.id) // the walk's newest move: a run of two calls, both still in flight
    await started(s3, "clone_it", "c2")
    await started(s3, "read_it", "c4") // a shape not asked for, in flight: answered, since a reader must not disturb it
    await r.write(PERSON_KEY, { shape: "outcome", r: 1, input_refs: [w2.id] }) // not an answer: w2 stays open too
    const got = (await r.call(NODE_KEY, { type: "record_read", episode: WALK, calls: ["clone_it"] })) as Array<Record<string, unknown>>
    const by = Object.fromEntries(got.map((c) => [c.call_id, c]))
    expect(Object.keys(by).sort()).toEqual(["c1", "c2", "c3", "c4"])
    expect([by.c4.type, by.c4.state]).toEqual(["read_it", "started"])
    // the walk moves on (a newer selection): a call left unsettled under an older one was cut off, not in flight
    await sel(w1.id)
    const after = (await r.call(NODE_KEY, { type: "record_read", episode: WALK, calls: ["clone_it"] })) as Array<Record<string, unknown>>
    const by2 = Object.fromEntries(after.map((c) => [c.call_id, c]))
    expect(Object.keys(by2).sort()).toEqual(["c1", "c2", "c3"]) // c4, of another shape, is no longer in flight
    expect([by2.c1.state, by2.c2.state, by2.c3.state]).toEqual(["ended", "abandoned", "failed"])
    // a call under a selection records does not hold cannot be placed: read as in flight, never as abandoned
    await r.write(NODE_KEY, { shape: "hop", phase: "started", kind: "call", pointer_type: "read_it", call_id: "c6", selection_ref: "sel-unheld", input_refs: [] }, walk)
    const unplaced = ((await r.call(NODE_KEY, { type: "record_read", episode: WALK, calls: ["clone_it"] })) as Array<Record<string, unknown>>).find((c) => c.call_id === "c6")
    expect(unplaced?.state).toBe("started")
    expect([by.c1.state, by.c2.state, by.c3.state]).toEqual(["ended", "started", "failed"])
    expect(by.c1.root).toBe(w1.id)
    expect(by.c1.open).toBe(true)
    expect((by.c1.output as { cwd: string }).cwd).toBe("/trees/a")
    expect(JSON.stringify(got)).not.toContain("x".repeat(100)) // no selection row rides along
  })

  const detector = { writer: "pull-sync", role: "detector" }
  const gap = (r: Awaited<ReturnType<typeof fresh>>, id: string, status: string) =>
    r.write(NODE_KEY, { shape: "gap", gap_id: id, status, summary: "a check fails" }, detector)

  test("[MUST-FAIL] a gap a detector opened is work: a root, with only its own rows", async () => {
    const r = await fresh()
    await r.arm()
    const g = await gap(r, "g1", "open")
    const sel = await r.select(g.id)
    const all = await r.episodes()
    expect(all.roots.map((x) => x.root.id)).toEqual([g.id]) // not idle on the arm
    expect(all.roots[0].rows.map((x) => x.id)).toEqual([g.id, sel.id])
  })

  test("[MUST-FAIL] an episode answer carries a selection without its pool lists, marked, unless a schema refusal cites it; the stored rows are whole", async () => {
    const r = await fresh()
    await r.arm()
    const a = await r.ask("hello")
    const many = [a.id, ...Array.from({ length: 40 }, (_, k) => `row-${k}`)]
    const plain = await r.write(NODE_KEY, { shape: "selection", arm: "treated", cell: "c", a: "call/x", pool_refs: many, input_refs: many }, walk)
    const refusedSel = await r.write(NODE_KEY, { shape: "selection", arm: "treated", cell: "c", a: "produce/answer/ch", pool_refs: many, input_refs: many }, walk)
    await r.write(NODE_KEY, { shape: "failure", status: 422, refused: "schema", selection_ref: refusedSel.id, input_refs: [refusedSel.id] }, walk)
    const made = await r.write(NODE_KEY, { shape: "answer", selection_ref: plain.id, input_refs: [a.id, "row-1"] }, desc)
    const rows = (await r.episodes()).roots[0].rows as Array<Record<string, any>>
    const got = (id: string) => rows.find((x) => x.id === id)!
    expect(got(plain.id).pool_refs).toBeUndefined()
    expect(got(plain.id).input_refs).toEqual([])
    expect(got(plain.id).refs_omitted).toBe(82) // both lists, 41 ids each: left out, and said so
    expect(got(refusedSel.id).pool_refs).toEqual(many) // what a refusal is compared by stays
    expect(got(made.id).input_refs).toEqual([a.id, "row-1"]) // only selections are projected
    const stored = (await r.call(NODE_KEY, { type: "record_read", shape: "selection" })) as Array<Record<string, any>>
    expect(stored.find((x) => x.id === plain.id)?.pool_refs).toEqual(many) // the store keeps them whole
  })

  test("[MUST-FAIL] an episode answer grows with its rows, not with their square: 500 selections of 500 ids answer about 10 times 50 of 50", async () => {
    const answerBytes = async (n: number) => {
      const r = await fresh()
      await r.arm()
      const a = await r.ask("hello")
      const pool = [a.id, ...Array.from({ length: n - 1 }, (_, k) => `row-${k}`)]
      for (let i = 0; i < n; i++) await r.write(NODE_KEY, { shape: "selection", arm: "treated", cell: "c", a: "call/x", pool_refs: pool, input_refs: pool }, walk)
      return JSON.stringify(await r.episodes()).length
    }
    const small = await answerBytes(50)
    const large = await answerBytes(500)
    expect(large / small).toBeLessThan(12) // quadratic would be about 100
  }, 60_000)

  test("[MUST-FAIL] a gap written again while open is the same root: its earlier rows and the work on them stay in its episode", async () => {
    const r = await fresh()
    await r.arm()
    const first = await gap(r, "g1", "open")
    const work = await r.select(first.id)
    const again = await r.write(NODE_KEY, { shape: "gap", gap_id: "g1", status: "open", summary: "a check fails", repo: "x" }, detector)
    const all = await r.episodes()
    expect(all.roots.map((x) => x.root.id)).toEqual([again.id]) // the latest row speaks for the gap
    const ids = all.roots[0].rows.map((x) => x.id)
    expect(ids).toContain(work.id) // the work done on the earlier row is not lost
    expect(ids).toContain(first.id)
  })

  test("a gap closed and opened again starts a new episode (a guard): the work before its close is not carried", async () => {
    const r = await fresh()
    await r.arm()
    const first = await gap(r, "g1", "open")
    const before = await r.select(first.id)
    await gap(r, "g1", "closed")
    const reopened = await gap(r, "g1", "open")
    const all = await r.episodes()
    expect(all.roots.map((x) => x.root.id)).toEqual([reopened.id])
    expect(all.roots[0].rows.map((x) => x.id)).not.toContain(before.id)
    expect(all.roots[0].rows.map((x) => x.id)).not.toContain(first.id)
  })

  test("a hold on the latest row holds the whole gap (a guard): the earlier rows' work does not make it a root", async () => {
    const r = await fresh()
    const arm = await r.arm()
    const first = await gap(r, "g1", "open")
    await r.select(first.id)
    await r.write(NODE_KEY, { shape: "gap", gap_id: "g1", status: "open", meta: { operator_hold: true } }, detector)
    expect((await r.episodes()).roots.map((x) => x.root.id)).toEqual([arm.id])
  })

  test("[MUST-FAIL] a person's mark on a root's diff (citing the diff, not the ask) is in that root's rows; one on another root's diff is not", async () => {
    const r = await fresh()
    await r.arm()
    const ask = await r.ask("land it")
    const sel = await r.select(ask.id)
    const diff = await r.write(NODE_KEY, { shape: "gitDiff", tree: "t1", call_id: "c1", selection_ref: sel.id, input_refs: [ask.id] }, walk)
    await r.write(NODE_KEY, { shape: "failure", call_id: "c2", selection_ref: sel.id, status: 409, waits_for: "person", input_refs: [sel.id] }, walk)
    const mark = await r.write(PERSON_KEY, { shape: "land_verdict", r: 1, repo: "x", tree: "t1", input_refs: [diff.id] })
    const other = await r.ask("another")
    const sel2 = await r.select(other.id)
    const diff2 = await r.write(NODE_KEY, { shape: "gitDiff", tree: "t2", call_id: "c3", selection_ref: sel2.id, input_refs: [other.id] }, walk)
    const mark2 = await r.write(PERSON_KEY, { shape: "land_verdict", r: 1, repo: "x", tree: "t2", input_refs: [diff2.id] })
    const all = await r.episodes()
    const rowsOf = (id: string) => all.roots.find((x) => x.root.id === id)?.rows.map((x) => x.id) ?? []
    expect([rowsOf(ask.id).includes(mark.id), rowsOf(ask.id).includes(mark2.id)]).toEqual([true, false])
    expect(rowsOf(other.id).includes(mark2.id)).toBe(true)
  })

  test("[MUST-FAIL] a gap a person holds is no one's work: not a root while held, a root again once a later row lifts it", async () => {
    const r = await fresh()
    const arm = await r.arm()
    await r.write(NODE_KEY, { shape: "gap", gap_id: "g-held", status: "open", meta: { operator_hold: true } }, detector)
    await r.write(NODE_KEY, { shape: "gap", gap_id: "g-top", status: "open", operator_hold: true }, detector)
    expect((await r.episodes()).roots.map((x) => x.root.id)).toEqual([arm.id])
    const lifted = await r.write(NODE_KEY, { shape: "gap", gap_id: "g-held", status: "open", meta: { operator_hold: false } }, detector)
    expect((await r.episodes()).roots.map((x) => x.root.id)).toEqual([lifted.id])
  })

  // The owner's hold_fact row (the USER: "Read as facts"): a hold whose reason starts its reason_prefix is that fact.
  const READ_AS_FACT = { shape: "hold_fact", reason_prefix: "needs_localization", fact: { localized: false } }
  const GEN_HOLD = { operator_hold: true, operator_hold_reason: "needs_localization: no source frame", filed_by: "pull-sync failing-test generator" }

  test("[MUST-FAIL] with the owner's hold_fact row, a hold of its reason is that fact: the gap is work, shown with the fact; the stored row is unchanged", async () => {
    const r = await fresh()
    await r.arm()
    await r.write(NODE_KEY, READ_AS_FACT, owner)
    const old = await r.write(NODE_KEY, { shape: "gap", gap_id: "g-old", status: "open", waits_for: "person", meta: GEN_HOLD }, detector)
    const fresh2 = await r.write(NODE_KEY, { shape: "gap", gap_id: "g-new", status: "open", waits_for: "person", meta: { localized: false } }, detector)
    const all = await r.episodes()
    expect(all.roots.map((x) => x.root.id).sort()).toEqual([old.id, fresh2.id].sort())
    const shown = all.roots.flatMap((x) => x.rows).find((x) => x.id === old.id) as Record<string, any>
    // the fact where the hold was (its meta), marked as records' reading
    expect([shown?.meta?.localized, typeof shown?.meta?.read_as_fact?.hold_fact, shown?.operator_hold, shown?.meta?.operator_hold, shown?.meta?.operator_hold_reason, shown?.meta?.filed_by])
      .toEqual([false, "string", undefined, undefined, undefined, "pull-sync failing-test generator"])
    // the stored row is unchanged: with the owner's row retired, the same read shows the hold as written
    await r.write(NODE_KEY, { ...READ_AS_FACT, retired: true }, owner)
    const stored = ((await r.call(NODE_KEY, { type: "record_read", shape: "gap", ids: [old.id] })) as Record<string, any>[])[0]
    expect(stored?.meta).toEqual(GEN_HOLD)
  })

  test("[MUST-FAIL] every read that returns the gap row shows the fact, not the hold: by id, by shape, by where (agf_98l3jzumfcrq)", async () => {
    const r = await fresh()
    await r.arm()
    await r.write(NODE_KEY, READ_AS_FACT, owner)
    const held = await r.write(NODE_KEY, { shape: "gap", gap_id: "g-old", status: "open", meta: GEN_HOLD }, detector)
    const reads = [{ ids: [held.id] }, { shape: "gap" }, { shape: "gap", where: { gap_id: "g-old" } }, { shape: "gap", latest_by: "gap_id", where: { status: "open" } }]
    for (const q of reads) {
      const got = ((await r.call(NODE_KEY, { type: "record_read", ...q })) as Record<string, any>[]).find((x) => x.id === held.id)
      expect([JSON.stringify(q), got?.meta?.localized, typeof got?.meta?.read_as_fact?.hold_fact, got?.operator_hold, got?.meta?.operator_hold, got?.meta?.operator_hold_reason, got?.meta?.filed_by])
        .toEqual([JSON.stringify(q), false, "string", undefined, undefined, undefined, "pull-sync failing-test generator"])
    }
    // read with stored: true, the row as written (its hold), for a reader that writes rows back
    const stored = ((await r.call(NODE_KEY, { type: "record_read", shape: "gap", stored: true })) as Record<string, any>[]).find((x) => x.id === held.id)
    expect(stored?.meta).toEqual(GEN_HOLD)
    // a selection read by id is answered whole (its refs kept): only the episode answers trim them
    const sel = await r.select(held.id)
    const back = ((await r.call(NODE_KEY, { type: "record_read", ids: [sel.id] })) as Record<string, any>[])[0]
    expect(back?.input_refs).toEqual([held.id])
  })

  test("[MUST-FAIL] a view never becomes data: a gap read by default and written back is refused; read stored, it writes back with its hold", async () => {
    const r = await fresh()
    await r.arm()
    await r.write(NODE_KEY, READ_AS_FACT, owner)
    const held = await r.write(NODE_KEY, { shape: "gap", gap_id: "g-old", status: "open", meta: GEN_HOLD }, detector)
    // pull-sync's carry_gap_repo shape: the latest row, its stored fields dropped, its meta carried, a field added
    const back = (g: Record<string, any>) => { const { id: _i, seq: _s, t: _t, writer: _w, role: _r, input_refs: _ir, ...rest } = g; return { ...rest, repo: "some-vessel" } }
    const shown = ((await r.call(NODE_KEY, { type: "record_read", shape: "gap" })) as Record<string, any>[]).find((x) => x.id === held.id)!
    const refused = (await r.write(NODE_KEY, back(shown), detector)) as Record<string, any>
    expect([refused?.failure?.status, String(refused?.failure?.body ?? "").startsWith("read_as_fact")]).toEqual([400, true])
    const asWritten = ((await r.call(NODE_KEY, { type: "record_read", shape: "gap", stored: true })) as Record<string, any>[]).find((x) => x.id === held.id)!
    const ok = (await r.write(NODE_KEY, back(asWritten), detector)) as Record<string, any>
    expect([ok?.failure, ok?.repo, ok?.meta]).toEqual([undefined, "some-vessel", GEN_HOLD])
  })

  test("[MUST-FAIL] with no hold_fact row, every hold is honoured as today: the generator's hold is not a root", async () => {
    const r = await fresh()
    const arm = await r.arm()
    await r.write(NODE_KEY, { shape: "gap", gap_id: "g-old", status: "open", meta: GEN_HOLD }, detector)
    expect((await r.episodes()).roots.map((x) => x.root.id)).toEqual([arm.id])
  })

  test("[MUST-FAIL] a hold for another reason stays held with the row; a hold_fact row written by anyone but the owner is refused and reads nothing", async () => {
    const r = await fresh()
    const arm = await r.arm()
    await r.write(NODE_KEY, READ_AS_FACT, owner)
    await r.write(NODE_KEY, { shape: "gap", gap_id: "g-p", status: "open", meta: { operator_hold: true, operator_hold_reason: "a person is reviewing this gap" } }, detector)
    expect((await r.episodes()).roots.map((x) => x.root.id)).toEqual([arm.id])
    const r2 = await fresh()
    const arm2 = await r2.arm()
    const forged = await r2.write(NODE_KEY, READ_AS_FACT, walk)
    expect(forged.id).toBeUndefined()
    await r2.write(NODE_KEY, { shape: "gap", gap_id: "g-old", status: "open", meta: GEN_HOLD }, detector)
    expect((await r2.episodes()).roots.map((x) => x.root.id)).toEqual([arm2.id])
  })

  test("[MUST-FAIL] the fact replaces the hold, never what the row says: a field the row has keeps the row's value (qa k3)", async () => {
    const r = await fresh()
    await r.arm()
    await r.write(NODE_KEY, { ...READ_AS_FACT, fact: { localized: false, status: "from-the-fact", summary: "from-the-fact", filed_by: "from-the-fact" } }, owner)
    const old = await r.write(NODE_KEY, { shape: "gap", gap_id: "g-old", status: "open", summary: "the gap's own", meta: GEN_HOLD }, detector)
    const shown = (await r.episodes()).roots.flatMap((x) => x.rows).find((x) => x.id === old.id) as Record<string, any>
    // the hold was in meta, so the fact is shown there; the row's own fields win, in meta and at the top
    expect([shown?.status, shown?.summary, shown?.meta?.filed_by, shown?.meta?.localized])
      .toEqual(["open", "the gap's own", "pull-sync failing-test generator", false])
  })

  test("[MUST-FAIL] only a reason that STARTS with the prefix reads as the fact: one naming it later stays held (qa k4)", async () => {
    const r = await fresh()
    const arm = await r.arm()
    await r.write(NODE_KEY, READ_AS_FACT, owner)
    await r.write(NODE_KEY, { shape: "gap", gap_id: "g-p", status: "open", meta: { operator_hold: true, operator_hold_reason: "a person: needs_localization later" } }, detector)
    expect((await r.episodes()).roots.map((x) => x.root.id)).toEqual([arm.id])
  })

  test("a retired hold_fact row reads nothing: the hold is honoured again", async () => {
    const r = await fresh()
    const arm = await r.arm()
    await r.write(NODE_KEY, READ_AS_FACT, owner)
    await r.write(NODE_KEY, { ...READ_AS_FACT, retired: true }, owner)
    await r.write(NODE_KEY, { shape: "gap", gap_id: "g-old", status: "open", meta: GEN_HOLD }, detector)
    expect((await r.episodes()).roots.map((x) => x.root.id)).toEqual([arm.id])
  })

  test("[MUST-FAIL] a gap a person judged to have a wrong test (check_runnable false) is no one's work: not a root, until a later row clears it", async () => {
    const r = await fresh()
    const arm = await r.arm()
    const first = await gap(r, "g-wrong", "open")
    await r.select(first.id) // work done before the mark: a clone, say
    await r.write(NODE_KEY, { shape: "gap", gap_id: "g-wrong", status: "open", check_runnable: false, meta: { check_runnable: false } }, detector)
    const open = await gap(r, "g-other", "open") // an unmarked gap is unchanged
    expect((await r.episodes()).roots.map((x) => x.root.id)).toEqual([open.id])
    const cleared = await r.write(NODE_KEY, { shape: "gap", gap_id: "g-wrong", status: "open", meta: {} }, detector) // a later r 1 clears it
    expect((await r.episodes()).roots.map((x) => x.root.id).sort()).toEqual([cleared.id, open.id].sort())
    expect(arm.id).toBeDefined()
  })

  test("[MUST-FAIL] record_read head: true answers the store's latest seq alone, and it moves with every write", async () => {
    const r = await fresh()
    const a = await gap(r, "g-h1", "open")
    expect(await r.call(NODE_KEY, { type: "record_read", head: true })).toEqual({ at_seq: a.seq })
    const b = await gap(r, "g-h2", "open")
    expect(await r.call(NODE_KEY, { type: "record_read", head: true })).toEqual({ at_seq: b.seq })
  })

  test("[MUST-FAIL] a gap its detector marks walkable false is shown, not worked: not a root, until a later row says otherwise", async () => {
    const r = await fresh()
    await r.arm()
    const infra = await r.write(NODE_KEY, { shape: "gap", gap_id: "g-infra", status: "open", walkable: false }, detector)
    const open = await gap(r, "g-work", "open")
    expect((await r.episodes()).roots.map((x) => x.root.id)).toEqual([open.id])
    expect(((await r.call(NODE_KEY, { type: "record_read", shape: "gap", ids: [infra.id] })) as unknown[]).length).toBe(1) // shown: the row is there to read
    const work = await r.write(NODE_KEY, { shape: "gap", gap_id: "g-infra", status: "open", walkable: true }, detector)
    expect((await r.episodes()).roots.map((x) => x.root.id).sort()).toEqual([work.id, open.id].sort())
  })

  test("a person's grade on a gap row neither lifts a hold, closes a gap nor is a root: only a detector's row does (a guard)", async () => {
    const r = await fresh()
    const arm = await r.arm()
    const held = await r.write(NODE_KEY, { shape: "gap", gap_id: "g-held", status: "open", meta: { operator_hold: true } }, detector)
    const open = await gap(r, "g-open", "open")
    for (const [ref, v] of [[held.id, 1], [held.id, 0], [open.id, 1], [open.id, 0]] as const) {
      expect((await r.write(PERSON_KEY, { shape: "outcome", r: v, input_refs: [ref] })).role).toBe("person")
    }
    expect((await r.episodes()).roots.map((x) => x.root.id)).toEqual([open.id]) // the held gap stays held, the open one open
    expect(arm.id).toBeDefined()
  })

  test("[MUST-FAIL] a person's ask and an open gap are both roots, oldest first, each with its own work", async () => {
    const r = await fresh()
    await r.arm()
    const g = await gap(r, "g1", "open")
    const a = await r.ask("hello")
    const onAsk = await r.select(a.id)
    const all = await r.episodes()
    expect(all.roots.map((x) => x.root.id)).toEqual([g.id, a.id])
    expect(all.roots[0].rows.map((x) => x.id)).not.toContain(onAsk.id)
    expect(all.roots[1].rows.map((x) => x.id)).toContain(onAsk.id)
  })

  test("a later detector row that is not open closes the gap: the walk idles again (a pin; the parent never opened it)", async () => {
    const r = await fresh()
    const arm = await r.arm()
    await gap(r, "g1", "open")
    await gap(r, "g1", "closed")
    const all = await r.episodes()
    expect(all.roots.map((x) => x.root.id)).toEqual([arm.id])
  })

  test("a closed row anyone but a detector writes closes nothing; a gap row not a detector's is no root (a guard)", async () => {
    const r = await fresh()
    await r.arm()
    const g = await gap(r, "g1", "open")
    const notClosing = await r.write(NODE_KEY, { shape: "gap", gap_id: "g1", status: "closed" }, walk)
    const notOpening = await r.write(NODE_KEY, { shape: "gap", gap_id: "g2", status: "open" }, walk)
    const roots = (await r.episodes()).roots.map((x) => x.root.id)
    expect(roots).not.toContain(notClosing.id)
    expect(roots).not.toContain(notOpening.id)
    expect(roots.includes(g.id) || roots.length === 1).toBe(true)
  })

  test("[MUST-FAIL] a wait is answered by a detector's row closing a gap, so a walk waiting on that gap sees it end", async () => {
    const r = await fresh()
    await r.arm()
    const g = await gap(r, "g1", "open")
    const waiting = r.call(NODE_KEY, { type: "record_wait", shapes: [], after_seq: g.seq })
    await Bun.sleep(50)
    const closing = await gap(r, "g1", "closed")
    const got = await Promise.race([waiting, Bun.sleep(3000).then(() => null)])
    expect(got?.id).toBe(closing.id)
  })

  test("[MUST-FAIL] a wait is answered by a gap a detector opens, as by a person's ask", async () => {
    const r = await fresh()
    await r.arm()
    const waiting = r.call(NODE_KEY, { type: "record_wait", shapes: [], after_seq: 1 })
    await Bun.sleep(50)
    const g = await gap(r, "g1", "open")
    const got = await Promise.race([waiting, Bun.sleep(3000).then(() => null)])
    expect(got?.id).toBe(g.id)
  })

  // A run that reached: the ask, a call that ended in its work, an answer, and a person's verdict on it.
  test("[MUST-FAIL] an operator's ask is a request the walk works; an operator's r 1 on its answer closes nothing", async () => {
    const r = await fresh()
    await r.arm()
    const a = (await r.write(OPERATOR_KEY, { shape: "world_changed", what: "an operator's ask" })) as { id: string; role: string }
    expect(a.role).toBe("operator")
    expect((await r.episodes()).roots.map((x: any) => x.root.id)).toContain(a.id)
    const sel = await r.select(a.id)
    const answer = await r.write(NODE_KEY, { shape: "answer", text: "done", selection_ref: sel.id, input_refs: [a.id] }, desc)
    await r.write(OPERATOR_KEY, { shape: "outcome", r: 1, input_refs: [answer.id] })
    expect((await r.episodes()).roots.map((x: any) => x.root.id)).toContain(a.id) // not a person's verdict: still open
    await r.write(PERSON_KEY, { shape: "outcome", r: 1, input_refs: [answer.id] })
    expect((await r.episodes()).roots.map((x: any) => x.root.id)).not.toContain(a.id) // a person's closes it
  })

  test("[MUST-FAIL] a person's Right on an answer that promises the next act keeps the request open; on one that claims the result it closes (the USER: Accurate, not done)", async () => {
    const r = await fresh()
    await r.arm()
    await r.write(NODE_KEY, { shape: "shape_schema", target: "outcome", inputs: ["world_changed"], context: ["answer"],
      evidence: [{ shape: "answer", deferred_by: "next_act" }] }, owner)
    const a = (await r.ask("land it")) as { id: string }
    const sel = await r.select(a.id)
    const promise = await r.write(NODE_KEY, { shape: "answer", text: "not landed yet", next_act: { tool: "git_land", target: "x" }, selection_ref: sel.id, input_refs: [a.id] }, desc)
    await r.write(PERSON_KEY, { shape: "outcome", r: 1, input_refs: [promise.id] })
    const roots = async () => (await r.episodes()).roots.map((x: any) => x.root.id)
    expect(await roots()).toContain(a.id) // accurate, not done: still open
    const result = await r.write(NODE_KEY, { shape: "answer", text: "landed", selection_ref: sel.id, input_refs: [a.id] }, desc)
    await r.write(PERSON_KEY, { shape: "outcome", r: 1, input_refs: [result.id] })
    expect(await roots()).not.toContain(a.id) // the result, judged right: closed as reached
  })

  test("[MUST-FAIL] the owner's evidence entry written after a read takes effect without a restart (records installs before the seed)", async () => {
    const r = await fresh()
    await r.arm()
    const a = (await r.ask("land it")) as { id: string }
    const sel = await r.select(a.id)
    const promise = await r.write(NODE_KEY, { shape: "answer", text: "not landed yet", next_act: { tool: "git_land", target: "x" }, selection_ref: sel.id, input_refs: [a.id] }, desc)
    await r.write(PERSON_KEY, { shape: "outcome", r: 1, input_refs: [promise.id] })
    const roots = async () => (await r.episodes()).roots.map((x: any) => x.root.id)
    expect(await roots()).not.toContain(a.id) // no evidence entry yet: a Right closes it, as before
    await r.write(NODE_KEY, { shape: "shape_schema", target: "outcome", inputs: ["world_changed"], context: ["answer"],
      evidence: [{ shape: "answer", deferred_by: "next_act" }] }, owner)
    expect(await roots()).toContain(a.id) // the seed's row is read at once: the Right was on a promise
  })

  test("[MUST-FAIL] which answers promise is the owner's: with no evidence entry for answers (one for another shape), a Right on an answer carrying next_act closes as before", async () => {
    const r = await fresh()
    await r.arm()
    await r.write(NODE_KEY, { shape: "shape_schema", target: "outcome", inputs: ["world_changed"], context: ["answer"],
      evidence: [{ shape: "due", deferred_by: "next_act" }] }, owner)
    const a = (await r.ask("land it")) as { id: string }
    const sel = await r.select(a.id)
    const promise = await r.write(NODE_KEY, { shape: "answer", text: "not landed yet", next_act: { tool: "git_land", target: "x" }, selection_ref: sel.id, input_refs: [a.id] }, desc)
    await r.write(PERSON_KEY, { shape: "outcome", r: 1, input_refs: [promise.id] })
    expect((await r.episodes()).roots.map((x: any) => x.root.id)).not.toContain(a.id)
  })

  test("[MUST-FAIL] a deadline the rule lapsed is said on the deadline row wherever it is read, and its ask is no longer a root", async () => {
    const r = await fresh()
    await r.arm()
    const a = (await r.ask("by when")) as { id: string }
    const sel = await r.select(a.id)
    const due = await r.write(NODE_KEY, { shape: "due", within_ms: 1, selection_ref: sel.id, input_refs: [a.id] }, desc)
    expect((await r.episodes()).roots.map((x: any) => x.root.id)).toContain(a.id) // nothing passed yet by the store's clock
    await Bun.sleep(20)
    await r.write(NODE_KEY, { shape: "hop", phase: "ended", selection_ref: sel.id, input_refs: [sel.id] }, walk) // the clock moves
    const read = ((await r.call(NODE_KEY, { type: "record_read", ids: [due.id] })) as Record<string, any>[])[0]
    expect(read?.lapsed).toEqual({ at: due.at, standing: { counted: true } })
    expect((await r.episodes()).roots.map((x: any) => x.root.id)).not.toContain(a.id)
  })

  test("[MUST-FAIL] an ask under a key identity has not marked (unclassified) is stored but is no request: no root, until identity marks it", async () => {
    const r = await fresh()
    await r.arm()
    const a = (await r.write(UNMARKED_KEY, { shape: "world_changed", what: "an unmarked key's ask" })) as { id: string; role: string }
    expect(a.role).toBe("unmarked")
    expect((await r.episodes()).roots.map((x: any) => x.root.id)).not.toContain(a.id)
    // the marked operator's ask beside it is a root
    const b = (await r.write(OPERATOR_KEY, { shape: "world_changed", what: "an operator's ask" })) as { id: string }
    expect((await r.episodes()).roots.map((x: any) => x.root.id)).toContain(b.id)
  })

  const reached = async (r: Awaited<ReturnType<typeof fresh>>, verdict: number | null) => {
    await r.arm()
    const a = await r.ask("make the change")
    const sel = await r.select(a.id)
    await r.write(NODE_KEY, { shape: "hop", call_id: "c1", phase: "started", kind: "call", pointer_type: "git_worktree", selection_ref: sel.id, input_refs: [sel.id] }, walk)
    await r.write(NODE_KEY, { shape: "hop", call_id: "c1", phase: "ended", kind: "call", selection_ref: sel.id, input_refs: [sel.id] }, walk)
    await r.write(NODE_KEY, { shape: "hop", call_id: "c2", phase: "started", kind: "call", pointer_type: "git_commit", selection_ref: sel.id, input_refs: [sel.id] }, walk)
    await r.write(NODE_KEY, { shape: "hop", call_id: "c2", phase: "ended", kind: "call", selection_ref: sel.id, input_refs: [sel.id] }, walk)
    const answerSel = await r.select(a.id)
    const answer = await r.write(NODE_KEY, { shape: "answer", text: "done", selection_ref: answerSel.id, input_refs: [a.id] }, desc)
    if (verdict !== null) await r.write(PERSON_KEY, { shape: "outcome", r: verdict, input_refs: [answer.id] })
    const template = async (calls: string[], root = a.id) => {
      const tSel = await r.select(root)
      return r.write(NODE_KEY, { shape: "activity_template", sig: { in: ["world_changed"], out: ["answer"] }, calls: calls.map((shape) => ({ shape, pointer: {} })), selection_ref: tSel.id, input_refs: [root] }, desc)
    }
    return { a, template }
  }
  const sharedIds = async (r: Awaited<ReturnType<typeof fresh>>) => (await r.episodes()).shared.map((x) => x.id)

  test("[MUST-FAIL] a template is earned only by the calls made for the request it was made on, not by another request's calls", async () => {
    const r = await fresh()
    await r.arm()
    // request A is graded done, but nothing it did ran a git_land
    const a = await r.ask("make the change")
    const aAnswerSel = await r.select(a.id)
    const answer = await r.write(NODE_KEY, { shape: "answer", text: "done", selection_ref: aAnswerSel.id, input_refs: [a.id] }, desc)
    await r.write(PERSON_KEY, { shape: "outcome", r: 1, input_refs: [answer.id] })
    // request B's work did run a git_land
    const b = await r.ask("another")
    const bSel = await r.select(b.id)
    await r.write(NODE_KEY, { shape: "hop", call_id: "cb", phase: "started", kind: "call", pointer_type: "git_land", selection_ref: bSel.id, input_refs: [bSel.id] }, walk)
    await r.write(NODE_KEY, { shape: "hop", call_id: "cb", phase: "ended", kind: "call", selection_ref: bSel.id, input_refs: [bSel.id] }, walk)
    // a template made on A that claims a git_land: A never ran one, so it is not earned
    const tSel = await r.select(a.id)
    const t = await r.write(NODE_KEY, { shape: "activity_template", sig: { in: ["world_changed"], out: ["answer"] }, calls: [{ shape: "git_land", pointer: {} }], selection_ref: tSel.id, input_refs: [a.id] }, desc)
    expect((await r.episodes()).shared.map((x) => x.id)).not.toContain(t.id)
  })

  test("a template that replays, in order, calls that ended in a request a person graded done is the walk's to run (a guard)", async () => {
    const r = await fresh()
    const run = await reached(r, 1)
    const whole = await run.template(["git_worktree", "git_commit"])
    const part = await run.template(["git_commit"])
    const ids = await sharedIds(r)
    expect(ids).toContain(whole.id)
    expect(ids).toContain(part.id)
  })

  test("[MUST-FAIL] a template declared from a request no person graded done, or graded r 0, is not offered", async () => {
    for (const verdict of [null, 0]) {
      const r = await fresh()
      const run = await reached(r, verdict)
      const t = await run.template(["git_worktree", "git_commit"])
      expect(await sharedIds(r)).not.toContain(t.id)
      stop()
    }
  })

  test("[MUST-FAIL] a template calling what the run never called, or in another order, or nothing, is not offered", async () => {
    const r = await fresh()
    const run = await reached(r, 1)
    const never = await run.template(["hop"])
    const extra = await run.template(["git_worktree", "fs_edit", "git_commit"])
    const swapped = await run.template(["git_commit", "git_worktree"])
    const empty = await run.template([])
    const ids = await sharedIds(r)
    for (const t of [never, extra, swapped, empty]) expect(ids).not.toContain(t.id)
  })

  test("[MUST-FAIL] a template whose own selection worked another request is not earned by this one's verdict", async () => {
    const r = await fresh()
    const run = await reached(r, 1)
    const other = await r.ask("something else")
    const t = await run.template(["git_worktree"], other.id)
    expect(await sharedIds(r)).not.toContain(t.id)
  })

  test("[MUST-FAIL] a person who grades an answer r 1 and then r 0 has not closed the request, nor earned a template", async () => {
    const r = await fresh()
    const run = await reached(r, 1)
    const answer = (await r.episodes()).roots.find((x) => x.root.id === run.a.id)
    expect(answer).toBeUndefined() // r 1 alone closes it
    const answers = ((await r.call(NODE_KEY, { type: "record_read", shape: "answer" })) as Array<{ id: string }>)
    await r.write(PERSON_KEY, { shape: "outcome", r: 0, input_refs: [answers[0].id] }) // the same person takes it back
    expect((await r.episodes()).roots.map((x) => x.root.id)).toContain(run.a.id)
    const t = await run.template(["git_worktree", "git_commit"])
    expect(await sharedIds(r)).not.toContain(t.id)
  })

  test("[MUST-FAIL] a person's verdict on what a row cites is a grade, not a request: it is never a root", async () => {
    const r = await fresh()
    await r.arm()
    const a = await r.ask("change something")
    const v = await r.write(PERSON_KEY, { shape: "land_verdict", repo: "demo", tree: "a".repeat(40), r: 1, input_refs: [a.id] })
    const roots = (await r.episodes()).roots.map((x: any) => x.root.id)
    expect(roots).toContain(a.id)
    expect(roots).not.toContain(v.id)
    // an ask that happens to carry an r but judges nothing is still a request; a person's outcome stays a grade as before
    const odd = await r.write(PERSON_KEY, { shape: "world_changed", what: "r is a word here", r: 1 })
    const o = await r.write(PERSON_KEY, { shape: "outcome", r: 0, input_refs: [a.id] })
    const after = (await r.episodes()).roots.map((x: any) => x.root.id)
    expect(after).toContain(odd.id)
    expect(after).not.toContain(o.id)
  })

  test("[MUST-FAIL] every root says whether an answer is awaited: a person's ask and a detector's gap do; the walk's arm does not", async () => {
    const r = await fresh()
    await r.arm()
    const g = await gap(r, "g1", "open")
    const a = await r.ask("hello")
    const by = new Map((await r.episodes()).roots.map((x: any) => [x.root.id, x.awaits]))
    // a gap awaits the change its detector checks for: the walk waits on it only by a deadline, never unbounded, since a
    // wait ends on a person's or the owner's row, which no one writes for a gap
    expect([by.get(g.id), by.get(a.id)]).toEqual([true, true])
    const idle = await fresh()
    const arm = await idle.arm()
    expect(((await idle.episodes()).roots as any[]).find((x) => x.root.id === arm.id)?.awaits).toBe(false)
  })

  test("[MUST-FAIL] a walk's failure row is stamped with whom it blames, by records, whatever the writer said", async () => {
    const r = await fresh()
    await r.arm()
    const a = await r.ask("x")
    const sel = await r.select(a.id)
    const stamp = async (f: Record<string, unknown>) =>
      (await r.write(NODE_KEY, { shape: "failure", selection_ref: sel.id, input_refs: [sel.id], ...f }, walk)).blames
    expect([
      await stamp({ status: 422, blames: "callee" }), await stamp({ status: 200 }), await stamp({ status: 400 }),
      await stamp({ status: 503 }), await stamp({ status: 401 }), await stamp({ status: 429 }), await stamp({ status: 0 }),
      await stamp({ kind: "skip" }),
    ]).toEqual(["request", "request", "request", "callee", "callee", "callee", "callee", "walk"])
  })

  test("[MUST-FAIL] a request whose deadline lapsed is closed by the lapse grade, even when the grader also saw the walk's hops", async () => {
    const r = await fresh()
    const arm = await r.arm()
    const a = await r.ask("what is the time")
    const sel = await r.select(a.id)
    const due = await r.write(NODE_KEY, { shape: "due", within_ms: 0, selection_ref: sel.id, input_refs: [a.id] }, desc)
    const h = await r.write(NODE_KEY, { shape: "hop", call_id: "c1", phase: "ended", kind: "call", selection_ref: sel.id, input_refs: [sel.id] }, walk)
    await Bun.sleep(5)
    const gSel = await r.select(a.id)
    await r.write(NODE_KEY, { shape: "outcome", r: 0, selection_ref: gSel.id, input_refs: [a.id, due.id, h.id], evidence_refs: [due.id] }, desc)
    expect((await r.episodes()).roots.map((x) => x.root.id)).toEqual([arm.id])
  })

  test("with no request open, the walk idles on its arm, as before", async () => {
    const r = await fresh()
    const arm = await r.arm()
    expect(await r.episode()).toContain(arm.id)
  })
})

// The walk's selection as its selectionRow writes it (walk-vessel src/loop.ts): every candidate of the draw and its
// posterior, the posterior's seq, the move, its cell, the root, and the tick's timing.
const realSelection = (root: string, n: number, drop: string[] = []) => {
  const cands = Array.from({ length: n }, (_, k) => ({ id: k % 2 === 0 ? `produce/answer/${"c".repeat(64)}` : `call/fs_read${k}`, kind: k % 2 === 0 ? "produce" : "call", root }))
  const row: Record<string, unknown> = {
    shape: "selection", arm: "treated", cands, posts: cands.map((_c, k) => ({ alpha: 3.4300000000000006 + k, beta: 1, from: "move" })),
    posts_seq: 41, seed: 271828, a: cands[0]!.id, from: "move", cell: `${cands[0]!.id}|world_changed,asker:person,age:0`,
    context: ["world_changed", "asker:person", "age:0"], cell_scheme: "reads", root, pool_refs: [root], seen_key: "k".repeat(64),
    timing: { episodes_ms: 1780, episodes_reads: 1, choices_ms: 40, posterior_ms: 12, posterior_reads: 1, draw_ms: 0, cands: n, cells: n },
  }
  for (const k of drop) delete row[k]
  return row
}
const OMIT = { selection: ["cands", "posts", "timing"] }
const noCost = (a: Record<string, unknown>) => JSON.stringify({ ...a, cost: undefined })

describe("what the walk does not read back of its own rows", () => {
  test("[MUST-FAIL] an episodes read naming fields of the reader's own selections answers them without those fields, marked with the ones left out", async () => {
    const r = await fresh()
    await r.arm()
    const a = await r.ask("make a change")
    const sels = []
    for (let i = 0; i < 20; i++) sels.push(await r.write(NODE_KEY, realSelection(a.id, 120), walk))
    const old = await r.write(NODE_KEY, realSelection(a.id, 3, ["timing"]), walk)
    const theirs = await r.write(NODE_KEY, realSelection(a.id, 4), { writer: "walk-other", role: "walk" })
    const plain = (await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all" })) as any
    const thin = (await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all", omit: OMIT })) as any
    const got = (id: string) => thin.roots[0].rows.find((x: { id: string }) => x.id === id)
    for (const s of sels) {
      expect([got(s.id).fields_omitted, "cands" in got(s.id), "posts" in got(s.id), "timing" in got(s.id)]).toEqual([["cands", "posts", "timing"], false, false, false])
      expect([got(s.id).posts_seq, got(s.id).a, got(s.id).root, got(s.id).seen_key, got(s.id).cell]).toEqual([41, s.a, a.id, s.seen_key, s.cell])
    }
    expect(got(old.id).fields_omitted).toEqual(["cands", "posts"]) // what it had, not what was asked
    expect(thin.roots[0].rows.some((x: { id: string }) => x.id === theirs.id)).toBe(false) // another walker's: not this walker's episode
    // rows another writer wrote stay whole, whatever the reader names of them
    const ans = await r.write(NODE_KEY, { shape: "answer", text: "I made it", selection_ref: sels[0].id, input_refs: [a.id] }, desc)
    const named = (await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all", omit: { ...OMIT, answer: ["text"], world_changed: ["what"] } })) as any
    const rows = [...named.shared, ...named.roots.flatMap((x: any) => [x.root, ...x.rows])]
    expect([rows.find((x) => x.id === ans.id)?.text, rows.find((x) => x.id === a.id)?.what, rows.some((x) => x.id === ans.id && "fields_omitted" in x)]).toEqual(["I made it", "make a change", false])
    expect(noCost(thin).length).toBeLessThan(noCost(plain).length / 10)
  })

  test("[MUST-FAIL] a row every root is given (shared) that the reader wrote itself is thinned there too; another writer's stays whole", async () => {
    const r = await fresh()
    await r.arm()
    const a = await r.ask("make a change")
    const sel = await r.write(NODE_KEY, realSelection(a.id, 3), walk)
    // templates a rhythm schedules (store.ts shared()): one written under the reader's own name, one a producer's
    const plan = { shape: "activity_template", name: "read-then-answer", calls: [{ shape: "fs_read", path: "README.md" }], selection_ref: sel.id }
    const own = await r.write(NODE_KEY, plan, { writer: WALK, role: "described" })
    const theirs = await r.write(NODE_KEY, { ...plan, name: "nightly" }, desc)
    for (const t of [own, theirs]) await r.write(NODE_KEY, { shape: "rhythm", template: t.id, every_ms: 3_600_000 }, owner)
    const thin = (await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all", omit: { ...OMIT, activity_template: ["calls"] } })) as any
    const got = (id: string) => thin.shared.find((x: { id: string }) => x.id === id)
    expect([got(own.id)?.fields_omitted, got(own.id)?.calls, got(own.id)?.name]).toEqual([["calls"], undefined, "read-then-answer"])
    expect([got(theirs.id)?.fields_omitted, got(theirs.id)?.calls]).toEqual([undefined, plan.calls])
  })

  test("[MUST-FAIL] an omit that is not an object (a number, a boolean) is refused on the episodes read, naming it", async () => {
    const r = await fresh()
    await r.arm()
    await r.ask("make a change")
    for (const bad of [5, true, 0, false, "x"]) {
      const got = await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all", omit: bad })
      expect([bad, got.failure?.status, String(got.failure?.body).includes("omit")]).toEqual([bad, 400, true])
    }
  })

  // omit is the episodes read's alone: a query that names episode and roots "all" but also what makes it another read
  // (the head, one root's calls, one call, the walker's calls of some types) is answered as that read, never refused for
  // an omit it does not take.
  test("[GUARD] beside episode and roots all, a head, root calls, call or calls read answers as it does without omit, not the omit refusal", async () => {
    const r = await fresh()
    await r.arm()
    const a = await r.ask("make a change")
    const sel = await r.write(NODE_KEY, realSelection(a.id, 2), walk)
    await r.write(NODE_KEY, { shape: "hop", phase: "started", call_id: "c1", pointer_type: "fs_read", kind: "call", selection_ref: sel.id }, walk)
    const rows = [
      { head: true }, { root: a.id, calls: "all" }, { call_id: "c1" }, { calls: ["fs_read"] },
    ]
    for (const q of rows) {
      const want = await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all", ...q })
      const got = await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all", ...q, omit: 5 })
      expect([q, got.failure, JSON.stringify(got)]).toEqual([q, undefined, JSON.stringify(want)])
    }
  })

  test("[MUST-FAIL] the reader's own row of a shape named like an object's own property (constructor, toString) is answered whole, and the read is not broken by it", async () => {
    const r = await fresh()
    await r.arm()
    const a = await r.ask("make a change")
    const sel = await r.write(NODE_KEY, realSelection(a.id, 2), walk)
    const odd = []
    for (const shape of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      const w = await r.write(NODE_KEY, { shape, cands: [1], note: shape, selection_ref: sel.id, input_refs: [a.id] }, walk)
      if (w.id !== undefined) odd.push(w)
    }
    expect(odd.map((w) => w.shape)).toEqual(expect.arrayContaining(["constructor", "toString"]))
    const thin = (await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all", omit: OMIT })) as any
    expect(thin.failure).toBeUndefined()
    const got = (id: string) => thin.roots[0].rows.find((x: { id: string }) => x.id === id)
    for (const w of odd) expect([w.shape, got(w.id)?.cands, got(w.id)?.fields_omitted]).toEqual([w.shape, [1], undefined])
    expect(got(sel.id)?.fields_omitted).toEqual(["cands", "posts", "timing"]) // the same answer thins the selection
  })

  test("[MUST-FAIL] the stored rows stay whole: a read by id and a read without omit after a read with it carry every field", async () => {
    const r = await fresh()
    await r.arm()
    const a = await r.ask("make a change")
    const sel = await r.write(NODE_KEY, realSelection(a.id, 5), walk)
    const before = (await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all" })) as any
    const thin = (await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all", omit: OMIT })) as any
    expect(thin.roots[0].rows.find((x: { id: string }) => x.id === sel.id).fields_omitted).toEqual(["cands", "posts", "timing"])
    const after = (await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all" })) as any
    expect(noCost(after)).toBe(noCost(before))
    const byId = ((await r.call(NODE_KEY, { type: "record_read", ids: [sel.id] })) as Array<Record<string, unknown>>)[0]!
    expect([byId.cands, byId.posts, byId.timing, byId.fields_omitted]).toEqual([sel.cands, sel.posts, sel.timing, undefined])
  })

  test("[MUST-FAIL] a row carrying fields_omitted is refused on write, under any key and role, naming it", async () => {
    const r = await fresh()
    await r.arm()
    const a = await r.ask("make a change")
    const thinned = { ...realSelection(a.id, 2, ["cands", "posts", "timing"]), fields_omitted: ["cands", "posts", "timing"] }
    for (const [key, as] of [[NODE_KEY, walk], [NODE_KEY, desc], [PERSON_KEY, undefined]] as const) {
      const w = await r.write(key, thinned, as)
      expect([w.failure?.status, String(w.failure?.body).startsWith("fields_omitted")]).toEqual([400, true])
    }
    const inMeta = await r.write(NODE_KEY, { shape: "note", meta: { fields_omitted: ["x"] } }, walk)
    expect(inMeta.failure?.status).toBe(400)
    const stored = (await r.call(NODE_KEY, { type: "record_read", shape: "selection" })) as unknown[]
    expect(stored).toEqual([])
  })

  test("[MUST-FAIL] a malformed omit on the episodes read is refused by name; omit beside any other read is ignored", async () => {
    const r = await fresh()
    await r.arm()
    const a = await r.ask("make a change")
    const sel = await r.write(NODE_KEY, realSelection(a.id, 3), walk)
    for (const bad of ["cands", [], ["selection"], { selection: "cands" }, { selection: [1] }, { selection: null }, null]) {
      const got = await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all", omit: bad })
      expect([JSON.stringify(bad), got.failure?.status, String(got.failure?.body).includes("omit")]).toEqual([JSON.stringify(bad), 400, true])
    }
    // unknown shapes and fields change nothing, and are not refused
    const plain = (await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all" })) as any
    for (const spec of [{}, { no_such_shape: ["x"] }, { selection: [] }, { selection: ["no_such_field"] }]) {
      expect(noCost((await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all", omit: spec })) as any)).toBe(noCost(plain))
    }
    // beside every other read, well formed or not, the answer is the one without it
    for (const omit of [OMIT, "cands"]) {
      for (const q of [{ ids: [sel.id] }, { shape: "selection" }, { where: { root: a.id } }, { episode: WALK }, { episode: WALK, calls: "all", root: a.id }]) {
        const want = JSON.stringify(await r.call(NODE_KEY, { type: "record_read", ...q }))
        expect([q, JSON.stringify(await r.call(NODE_KEY, { type: "record_read", ...q, omit }))]).toEqual([q, want])
      }
    }
  })
})

// Asked for (arm: "beside"), the walk's arm comes after the open roots too, so a rhythm counted against the store's head
// runs while requests stay open: handed only when nothing was open, a detector's rhythm never ran while any root was.
describe("the walk's arm beside open roots", () => {
  const beside = async (r: Awaited<ReturnType<typeof fresh>>) =>
    (await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all", arm: "beside" })) as
      { shared: Array<{ id: string }>; roots: Array<{ root: { id: string }; rows: Array<{ id: string }>; awaits: boolean }> }

  test("[MUST-FAIL] with a request open, the newest arm comes after it, awaited by no one, with its own rows", async () => {
    const r = await fresh()
    await r.arm()
    const arm = await r.arm()
    await r.write(NODE_KEY, { shape: "arm", vessel_id: "another-walk", arm: "treated" }, owner) // another walker's
    const ran = await r.select(arm.id)
    const a = await r.ask("hello")
    const all = (await beside(r)) as any
    expect(all.roots.map((x: any) => x.root.id)).toEqual([a.id, arm.id])
    expect(all.roots.map((x: any) => x.awaits)).toEqual([true, false])
    expect(all.roots[1].rows.map((x: any) => x.id)).toContain(ran.id)
    expect(all.roots[0].rows.map((x: any) => x.id)).not.toContain(ran.id)
  })

  test("[MUST-FAIL] beside an open gap too", async () => {
    const r = await fresh()
    const arm = await r.arm()
    const g = await r.write(NODE_KEY, { shape: "gap", gap_id: "g9", status: "open", summary: "a check fails" }, { writer: "pull-sync", role: "detector" })
    const all = await beside(r)
    expect(all.roots.map((x) => x.root.id)).toEqual([g.id, arm.id])
  })

  test("[GUARD] with nothing open the arm is the one root, once", async () => {
    const r = await fresh()
    const arm = await r.arm()
    expect((await beside(r)).roots.map((x) => x.root.id)).toEqual([arm.id])
  })

  test("[GUARD] with no arm row, the open roots alone", async () => {
    const r = await fresh()
    const a = await r.ask("hello")
    expect((await beside(r)).roots.map((x) => x.root.id)).toEqual([a.id])
  })

  test("[GUARD] an arm row another role offers is no arm (an owner shape, refused to others): the open roots alone", async () => {
    const r = await fresh()
    await r.write(NODE_KEY, { shape: "arm", vessel_id: WALK, arm: "treated" }, { writer: "pull-sync", role: "detector" })
    const a = await r.ask("hello")
    expect((await beside(r)).roots.map((x) => x.root.id)).toEqual([a.id])
  })

  test("[GUARD] not asked for, the answer is as it was: the open roots alone", async () => {
    const r = await fresh()
    await r.arm()
    const a = await r.ask("hello")
    expect((await r.episodes()).roots.map((x) => x.root.id)).toEqual([a.id])
  })

  test("[GUARD] an arm value other than beside is not asked for: the open roots alone", async () => {
    const r = await fresh()
    await r.arm()
    const a = await r.ask("hello")
    for (const arm of ["other", "", "besides"]) {
      const all = (await r.call(NODE_KEY, { type: "record_read", episode: WALK, roots: "all", arm })) as { roots: Array<{ root: { id: string } }> }
      expect(all.roots.map((x) => x.root.id)).toEqual([a.id])
    }
  })

  test("[GUARD] the single episode read is unchanged: the oldest open request's rows, never the arm", async () => {
    const r = await fresh()
    const arm = await r.arm()
    const ran = await r.select(arm.id)
    const a = await r.ask("hello")
    const ep = await r.episode()
    expect(ep).toContain(a.id)
    expect(ep).not.toContain(arm.id)
    expect(ep).not.toContain(ran.id)
  })
})
