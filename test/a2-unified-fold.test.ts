// SPDX-License-Identifier: MIT
import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import * as F from "../src/fold"
import type { Row } from "../src/store"
import { fake, freePort, healthy, run, until } from "./harness"

const NODE_KEY = "node-key-a2"
const WALK = "walk-a2"

let stop: () => void = () => {}
afterEach(() => stop())

describe("A2 Unified Pure Fold invariants", () => {
  test("[MUST-FAIL] BOCPD surprise contracts excess precision on high-confidence failure while leaving low-confidence failures exact", () => {
    let seq = 0
    const T0 = Date.parse("2099-01-01T00:00:00Z")
    const rows: Row[] = []
    const add = (shape: string, role: string, fields: Record<string, unknown>, dtMs = 0): Row => {
      const r = { shape, role, writer: role, id: `${shape}-${++seq}`, seq, t: new Date(T0 + dtMs).toISOString(), input_refs: [], ...fields } as Row
      rows.push(r)
      return r
    }
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 8, surprise_threshold: 1.5, surprise_decay: 0.5 })

    const cellHi = "call/edit|hi"
    for (let i = 0; i < 38; i++) {
      const ask = add("world_changed", "person", { what: `w-${i}` })
      const sel = add("selection", "walk", { arm: "treated", root: ask.id, a: "call/edit", cell: cellHi })
      const ans = add("answer", "described", { selection_ref: sel.id, input_refs: [ask.id] })
      add("outcome", "person", { r: 1, input_refs: [ask.id, ans.id] })
    }
    // High-confidence failure: alpha=39, beta=1 -> pHat=0.975 -> S = -ln(0.025) = 3.6889 > 1.5 -> rho < 1!
    const askFail = add("world_changed", "person", { what: "shock" })
    const selFail = add("selection", "walk", { arm: "treated", root: askFail.id, a: "call/edit", cell: cellHi })
    const ansFail = add("answer", "described", { selection_ref: selFail.id, input_refs: [askFail.id] })
    add("outcome", "person", { r: 0, input_refs: [askFail.id, ansFail.id] })

    // Low-certainty cell (separate move): 1 win then 1 fail -> pHat=2/3 -> S = -ln(1/3) = 1.0986 < 1.5 -> rho = 1 (exact Beta(2, 2))
    const cellLo = "call/other|lo"
    for (const rVal of [1, 0]) {
      const ask = add("world_changed", "person", { what: `lo-${rVal}` })
      const sel = add("selection", "walk", { arm: "treated", root: ask.id, a: "call/other", cell: cellLo })
      const ans = add("answer", "described", { selection_ref: sel.id, input_refs: [ask.id] })
      add("outcome", "person", { r: rVal, input_refs: [ask.id, ans.id] })
    }

    const [pHi, pLo] = F.foldFrom(rows, [cellHi, cellLo], seq, seq)
    expect(pHi!.alpha).toBeLessThan(20)
    expect(pHi!.alpha).toBeGreaterThan(1)
    expect(pHi!.beta).toBe(2)
    expect(pLo!.alpha).toBe(2)
    expect(pLo!.beta).toBe(2)
  })

  test("[MUST-FAIL] psi(s, a) discounts forward consumption chains by gamma^d and is omitted unless opts.psi is true", () => {
    let seq = 0
    const rows: Row[] = []
    const add = (shape: string, role: string, fields: Record<string, unknown>): Row => {
      const r = { shape, role, writer: role, id: `${shape}-${++seq}`, seq, t: "", input_refs: [], ...fields } as Row
      rows.push(r)
      return r
    }
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 8 })
    const gap = add("gap", "detector", { gap_id: "g-psi", status: "open" })
    const sEdit = add("selection", "walk", { arm: "treated", root: gap.id, a: "call/fs_edit", cell: "call/fs_edit|g" })
    const editRes = add("fileEditResult", "walk", { selection_ref: sEdit.id, ok: true })
    const sLand = add("selection", "walk", { arm: "treated", root: gap.id, a: "call/git_land", cell: "call/git_land|g", frontier: { id: editRes.id } })
    add("hop", "walk", { phase: "started", kind: "call", call_id: "cl", pointer_type: "git_land", selection_ref: sLand.id })
    add("hop", "walk", { phase: "ended", kind: "call", call_id: "cl", selection_ref: sLand.id, output: { shape: "gitLand", head: "h1", tree: "t1" } })

    const plain = F.foldFrom(rows, ["call/fs_edit|g"], seq, seq)
    expect("psi" in plain[0]!).toBe(false)

    const withPsi = F.foldFrom(rows, ["call/fs_edit|g"], seq, seq, { psi: true })
    expect(withPsi[0]!.psi?.fileEditResult).toBe(1)
    expect(withPsi[0]!.psi?.gitLand).toBeCloseTo(0.7, 9)
    expect(F.psiFrom(rows, ["call/fs_edit|g"], seq, seq)[0]).toEqual(withPsi[0]!.psi!)
  })

  test("[MUST-FAIL] diamond consumption DAG, r=0 counterfactual & durability reopen debits, and decayed root: posteriors", () => {
    let seq = 0
    const T0 = Date.parse("2099-01-01T00:00:00Z")
    const rows: Row[] = []
    const add = (shape: string, role: string, fields: Record<string, unknown>, dtS = 0): Row => {
      const r = { shape, role, writer: role, id: `${shape}-${++seq}`, seq, t: new Date(T0 + dtS * 1000).toISOString(), input_refs: [], ...fields } as Row
      rows.push(r)
      return r
    }
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.5, depth: 8, durability_window_s: 3600 })
    add("credits", "owner", { target: "root", half_life_s: 100, unreached_after_s: 500 })

    // Diamond: rootSel -> left (k=1) -> land (k=2) AND rootSel -> land via short (k=1): shortest path wins (gamma^1 = 0.5)
    const g = add("gap", "detector", { gap_id: "g-dur", status: "open" }, 0)
    const sStart = add("selection", "walk", { arm: "treated", root: g.id, a: "call/fs_edit", cell: "call/fs_edit|d" }, 1)
    const rStart = add("fileEditResult", "walk", { selection_ref: sStart.id, call_id: "c1" }, 2)
    const sMid = add("selection", "walk", { arm: "treated", root: g.id, a: "call/git_commit", cell: "call/git_commit|d", frontier: { id: rStart.id } }, 3)
    const rMid = add("gitCommitResult", "walk", { selection_ref: sMid.id, call_id: "c2" }, 4)
    const sLand = add("selection", "walk", { arm: "treated", root: g.id, a: "call/git_land", cell: "call/git_land|d" }, 5)
    add("hop", "walk", { phase: "started", kind: "call", call_id: "cl-d", pointer_type: "git_land", selection_ref: sLand.id, bound: [rStart.id, rMid.id] }, 6)
    add("hop", "walk", { phase: "ended", kind: "call", call_id: "cl-d", selection_ref: sLand.id, output: { shape: "gitLand", head: "hd", tree: "td" } }, 7)
    const sRc = add("selection", "walk", { arm: "treated", root: g.id, a: "call/gap_recheck", cell: "call/gap_recheck|d" }, 8)
    add("hop", "walk", { phase: "started", kind: "call", call_id: "rc-d", pointer_type: "gap_recheck", selection_ref: sRc.id }, 9)
    add("hop", "walk", { phase: "ended", kind: "call", call_id: "rc-d", selection_ref: sRc.id, output: { shape: "gapObservation", gap_id: "g-dur", land_call_id: "cl-d", commit: "hd", on_branch: true, range_is_walks: true, before: "failed", after: "passed", check_files_untouched: true } }, 10)
    add("gap", "detector", { gap_id: "g-dur", status: "closed" }, 11)
    // Durability reopen within 3600s -> debits land + start along reached()
    add("gap", "detector", { gap_id: "g-dur", status: "open" }, 100)

    // Unreached open ask older than unreached_after_s (500s at refMs=1000s)
    const askStale = add("world_changed", "person", { what: "stuck" }, 100)
    add("selection", "walk", { arm: "treated", root: askStale.id, a: "call/read", cell: "call/read|s" }, 200)
    add("note", "walk", { text: "tick" }, 1000)

    const [pStart, pRootStale] = F.foldFrom(rows, ["call/fs_edit|d", `root:world_changed|id:${askStale.id}`], seq, seq)
    expect(pStart!.alpha).toBeCloseTo(1.5, 9) // diamond shortest path k=1 => gamma^1 = 0.5 (not k=2 = 0.25)
    expect(pStart!.beta).toBeCloseTo(1.5, 9)  // durability reopen debit walked back at gamma^1 = 0.5
    expect(pRootStale!.beta).toBeGreaterThan(1) // unreached_after_s added virtual loss
  })

  test("[MUST-FAIL] V1 verifySelections maintains 0 mismatches under BOCPD surprise contraction", () => {
    let seq = 0
    const rows: Row[] = []
    const add = (shape: string, role: string, fields: Record<string, unknown>): Row => {
      const r = { shape, role, writer: role, id: `${shape}-${++seq}`, seq, t: "", input_refs: [], ...fields } as Row
      rows.push(r)
      return r
    }
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 8, surprise_threshold: 1.5, surprise_decay: 0.5 })
    const AS_OF = 1e9
    add("arm", "owner", { vessel_id: "w-v1", arm: "treated", as_of_seq: AS_OF })
    const sels: Row[] = []
    for (let i = 0; i < 12; i++) {
      const cell = "call/edit|v1", pSeq = seq, [post] = F.foldFrom(rows, [cell], AS_OF, pSeq)
      const ask = add("world_changed", "person", { what: `v-${i}` })
      const sel = add("selection", "walk", { writer: "w-v1", arm: "treated", root: ask.id, a: "call/edit", cell, posts_seq: pSeq, cands: [{ id: "call/edit", root: ask.id }], posts: [{ alpha: post!.alpha, beta: post!.beta }] })
      sels.push(sel)
      const ans = add("answer", "described", { selection_ref: sel.id, input_refs: [ask.id] })
      add("outcome", "person", { r: i < 10 ? 1 : 0, input_refs: [ask.id, ans.id] })
    }
    const v1 = F.verifySelections(rows, sels)
    expect(v1.checked).toBe(12)
    expect(v1.skipped).toBe(0)
    expect(v1.mismatches).toEqual([])
  })

  test("[MUST-FAIL] offer_at: 2 and stability.keeps_up === false gate admitted templates in live store", async () => {
    const dir = mkdtempSync(join(tmpdir(), "a2-store-"))
    const port = freePort()
    const discovery = fake((path) => Response.json(path === "/heartbeat" ? { nextHeartbeatMs: 600000 } : { ok: true }))
    const identity = fake(() => Response.json({ success: false }, { status: 401 }))
    const vessel = run("src/index.ts", {
      RECORDS_VESSEL_ID: "rec-a2", RECORDS_PORT: String(port), DISCOVERY_URL: discovery.url,
      RECORDS_ENDPOINT: `http://127.0.0.1:${port}`, RECORDS_DATA_DIR: dir, IDENTITY_VESSEL_URL: identity.url, METABOB_API_KEY: NODE_KEY,
    })
    stop = () => { vessel.kill(); discovery.stop(); identity.stop(); rmSync(dir, { recursive: true, force: true }) }
    await healthy(port)
    await until(() => discovery.seen.some((s) => s.path === "/register"), "/register")
    const wr = async (role: string, row: object) => {
      const r = await fetch(`http://127.0.0.1:${port}/v2/impulses/resolve`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `ApiKey ${NODE_KEY}` },
        body: JSON.stringify({ impulse: { pointer: { type: "record_write", writer: role === "owner" ? "owner" : WALK, role, row } } }),
      })
      return await r.json() as { id: string }
    }
    await wr("owner", { shape: "arm", vessel_id: WALK, arm: "treated" })
    await wr("owner", { shape: "credits", target: "activity_template", offer_at: 2 })
    await wr("owner", { shape: "credits", target: "stability", window_s: 3600 })

    // Episode 1 closes -> only 1 root (< offer_at: 2) -> NOT yet in shared
    const g1 = await wr("detector", { shape: "gap", gap_id: "g-ep1", status: "open" })
    const s1L = await wr("walk", { shape: "selection", arm: "treated", root: g1.id, a: "call/git_land", cell: "call/git_land|g1" })
    await wr("walk", { shape: "hop", call_id: "cl1", phase: "started", kind: "call", pointer_type: "git_land", selection_ref: s1L.id })
    await wr("walk", { shape: "hop", call_id: "cl1", phase: "ended", kind: "call", selection_ref: s1L.id, output: { shape: "gitLand", head: "h1", tree: "t1" } })
    const s1R = await wr("walk", { shape: "selection", arm: "treated", root: g1.id, a: "call/gap_recheck", cell: "call/gap_recheck|g1" })
    await wr("walk", { shape: "hop", call_id: "cr1", phase: "started", kind: "call", pointer_type: "gap_recheck", selection_ref: s1R.id })
    await wr("walk", { shape: "hop", call_id: "cr1", phase: "ended", kind: "call", selection_ref: s1R.id, output: { shape: "gapObservation", gap_id: "g-ep1", land_call_id: "cl1", commit: "h1", on_branch: true, range_is_walks: true, before: "failed", after: "passed", check_files_untouched: true } })
    const sTpl = await wr("walk", { shape: "selection", arm: "treated", root: g1.id, a: "call/trace_compile", cell: "call/trace_compile|g1" })
    const tpl = await wr("walk", { shape: "activity_template", sig: { in: ["gap"], out: ["gitLand"] }, calls: [{ shape: "git_land", pointer: {} }], selection_ref: sTpl.id, input_refs: [g1.id] })
    await wr("detector", { shape: "gap", gap_id: "g-ep1", status: "closed" })

    const readEp = async () => (await (await fetch(`http://127.0.0.1:${port}/v2/impulses/resolve`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `ApiKey ${NODE_KEY}` },
      body: JSON.stringify({ impulse: { pointer: { type: "record_read", episode: WALK, roots: "all" } } }),
    })).json()) as { shared: Array<{ id: string }> }
    expect((await readEp()).shared.map((x) => x.id)).not.toContain(tpl.id)

    // Episode 2 closes, AND stability cells_new > cells_reached -> keeps_up: false -> still NOT admitted
    const g2 = await wr("detector", { shape: "gap", gap_id: "g-ep2", status: "open" })
    const s2L = await wr("walk", { shape: "selection", arm: "treated", root: g2.id, a: "call/git_land", cell: "call/git_land|g2" })
    await wr("walk", { shape: "hop", call_id: "cl2", phase: "started", kind: "call", pointer_type: "git_land", selection_ref: s2L.id })
    await wr("walk", { shape: "hop", call_id: "cl2", phase: "ended", kind: "call", selection_ref: s2L.id, output: { shape: "gitLand", head: "h2", tree: "t2" } })
    const s2R = await wr("walk", { shape: "selection", arm: "treated", root: g2.id, a: "call/gap_recheck", cell: "call/gap_recheck|g2" })
    await wr("walk", { shape: "hop", call_id: "cr2", phase: "started", kind: "call", pointer_type: "gap_recheck", selection_ref: s2R.id })
    await wr("walk", { shape: "hop", call_id: "cr2", phase: "ended", kind: "call", selection_ref: s2R.id, output: { shape: "gapObservation", gap_id: "g-ep2", land_call_id: "cl2", commit: "h2", on_branch: true, range_is_walks: true, before: "failed", after: "passed", check_files_untouched: true } })
    await wr("detector", { shape: "gap", gap_id: "g-ep2", status: "closed" })
    expect((await readEp()).shared.map((x) => x.id)).not.toContain(tpl.id)

    // Unverified/open root template must still be rejected under offer_at: 2 even when 2 other verified roots replay its calls
    const g3Open = await wr("detector", { shape: "gap", gap_id: "g-ep3-open", status: "open" })
    const s3Bad = await wr("walk", { shape: "selection", arm: "treated", root: g3Open.id, a: "call/trace_compile", cell: "call/trace_compile|g3" })
    const tplBad = await wr("walk", { shape: "activity_template", sig: { in: ["gap"], out: ["gitLand"] }, calls: [{ shape: "git_land", pointer: {} }], selection_ref: s3Bad.id, input_refs: [g3Open.id] })

    // When keeps_up is true (stability window disabled), offer_at: 2 admits proven tpl but still rejects open-root tplBad
    await wr("owner", { shape: "credits", target: "stability", window_s: 0 })
    const sharedIds = (await readEp()).shared.map((x) => x.id)
    expect(sharedIds).toContain(tpl.id)
    expect(sharedIds).not.toContain(tplBad.id)
  })

  test("[MUST-FAIL] chronological BOCPD contraction after gap_recheck wins, same-ms durability_window_s=0 guard, bare-string hop.bound, and root half-life timestamp", () => {
    let seq = 0
    const T0 = Date.parse("2099-02-01T00:00:00Z")
    const rows: Row[] = []
    const add = (shape: string, role: string, fields: Record<string, unknown>, tMs = T0): Row => {
      const r = { shape, role, writer: role, id: `${shape}-${++seq}`, seq, t: new Date(tMs).toISOString(), input_refs: [], ...fields } as Row
      rows.push(r)
      return r
    }
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.7, depth: 8, surprise_threshold: 1.5, surprise_decay: 0.5, durability_window_s: 0 })
    add("credits", "owner", { target: "root", half_life_s: 3600 })

    // 7-day-old open gap closed now: root posterior must use eh.t (dt=0), not stale open-gap t (dt=7d)
    const oldGap = add("gap", "detector", { gap_id: "g-chrono", status: "open" }, T0 - 7 * 86400 * 1000)
    const sFirstEdit = add("selection", "walk", { arm: "treated", root: oldGap.id, a: "call/fs_edit", cell: "call/fs_edit|chrono" }, T0)
    const rEdit = add("fileEditResult", "walk", { selection_ref: sFirstEdit.id, call_id: "c-e0" }, T0)
    for (let i = 0; i < 30; i++) {
      const gRow = i === 0 ? oldGap : add("gap", "detector", { gap_id: "g-chrono", status: "open" }, T0 - 7 * 86400 * 1000)
      const sL = add("selection", "walk", { arm: "treated", root: gRow.id, a: "call/git_land", cell: "call/git_land|chrono" }, T0)
      // First land binds bare-string hop.bound = rEdit.id
      add("hop", "walk", { phase: "started", kind: "call", call_id: `cl-${i}`, pointer_type: "git_land", selection_ref: sL.id, ...(i === 0 ? { bound: rEdit.id } : {}) }, T0)
      add("hop", "walk", { phase: "ended", kind: "call", call_id: `cl-${i}`, selection_ref: sL.id, output: { shape: "gitLand", head: `h-${i}`, tree: `t-${i}` } }, T0)
      const sR = add("selection", "walk", { arm: "treated", root: gRow.id, a: "call/gap_recheck", cell: "call/gap_recheck|chrono" }, T0)
      add("hop", "walk", { phase: "started", kind: "call", call_id: `rc-${i}`, pointer_type: "gap_recheck", selection_ref: sR.id }, T0)
      add("hop", "walk", { phase: "ended", kind: "call", call_id: `rc-${i}`, selection_ref: sR.id, output: { shape: "gapObservation", gap_id: "g-chrono", land_call_id: `cl-${i}`, commit: `h-${i}`, on_branch: true, range_is_walks: true, before: "failed", after: "passed", check_files_untouched: true } }, T0)
      add("gap", "detector", { gap_id: "g-chrono", status: "closed" }, T0)
      // Immediate same-ms reopen with durability_window_s=0 must NOT emit durability debit
      add("gap", "detector", { gap_id: "g-chrono", status: "open" }, T0)
    }
    // Regime shift: request failure after 30 wins contracts prior alpha (~31 -> ~12.16)
    const sFail = add("selection", "walk", { arm: "treated", root: oldGap.id, a: "call/git_land", cell: "call/git_land|chrono" }, T0)
    add("failure", "walk", { selection_ref: sFail.id, status: 422 }, T0)

    const [pLand, pEdit, pRoot] = F.foldFrom(rows, ["call/git_land|chrono", "call/fs_edit|chrono", `root:gap|id:${oldGap.id}`], seq, seq)
    expect(pLand!.alpha).toBeLessThan(20)
    expect(pLand!.beta).toBeCloseTo(2, 9) // 1 prior + 1 failure (0 durability debits)
    expect(pEdit!.from).toBe("cell")
    expect(pEdit!.alpha).toBeCloseTo(1.7, 9) // bare-string hop.bound credited sFirstEdit at gamma^1 = 0.7
    expect(pRoot!.alpha).toBeGreaterThan(20) // observation timestamp T0, not 7d stale gRow.t
  })

  test("[MUST-FAIL] open gap closed by counterfactual gap_recheck keeps 1 post-close selection window in episodes() then exits", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rec-open-recheck-"))
    const port = freePort()
    const discovery = fake((path) => Response.json(path === "/heartbeat" ? { nextHeartbeatMs: 600000 } : { ok: true }))
    const identity = fake(() => Response.json({ success: false }, { status: 401 }))
    const vessel = run("src/index.ts", {
      RECORDS_VESSEL_ID: "rec-open-recheck", RECORDS_PORT: String(port), DISCOVERY_URL: discovery.url,
      RECORDS_ENDPOINT: `http://127.0.0.1:${port}`, RECORDS_DATA_DIR: dir, IDENTITY_VESSEL_URL: identity.url, METABOB_API_KEY: NODE_KEY,
    })
    stop = () => { vessel.kill(); discovery.stop(); identity.stop(); rmSync(dir, { recursive: true, force: true }) }
    await healthy(port)
    await until(() => discovery.seen.some((s) => s.path === "/register"), "/register")
    const wr = async (role: string, row: object) => (await (await fetch(`http://127.0.0.1:${port}/v2/impulses/resolve`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `ApiKey ${NODE_KEY}` },
      body: JSON.stringify({ impulse: { pointer: { type: "record_write", writer: role === "owner" ? "owner" : WALK, role, row } } }),
    })).json()) as { id: string }
    await wr("owner", { shape: "arm", vessel_id: WALK, arm: "treated" })
    const g = await wr("detector", { shape: "gap", gap_id: "g-open-obs", status: "open" })
    const sL = await wr("walk", { shape: "selection", arm: "treated", root: g.id, a: "call/git_land", cell: "call/git_land|g" })
    await wr("walk", { shape: "hop", call_id: "cl-o", phase: "started", kind: "call", pointer_type: "git_land", selection_ref: sL.id })
    await wr("walk", { shape: "hop", call_id: "cl-o", phase: "ended", kind: "call", selection_ref: sL.id, output: { shape: "gitLand", head: "h-o", tree: "t-o" } })
    const sR = await wr("walk", { shape: "selection", arm: "treated", root: g.id, a: "call/gap_recheck", cell: "call/gap_recheck|g" })
    await wr("walk", { shape: "hop", call_id: "cr-o", phase: "started", kind: "call", pointer_type: "gap_recheck", selection_ref: sR.id })
    await wr("walk", { shape: "hop", call_id: "cr-o", phase: "ended", kind: "call", selection_ref: sR.id, output: { shape: "gapObservation", gap_id: "g-open-obs", land_call_id: "cl-o", commit: "h-o", on_branch: true, range_is_walks: true, before: "failed", after: "passed", check_files_untouched: true } })
    const readRootIds = async () => ((await (await fetch(`http://127.0.0.1:${port}/v2/impulses/resolve`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `ApiKey ${NODE_KEY}` },
      body: JSON.stringify({ impulse: { pointer: { type: "record_read", episode: WALK, roots: "all" } } }),
    })).json()) as { roots: Array<{ root: { id: string } }> }).roots.map((x) => x.root.id)
    expect(await readRootIds()).toContain(g.id)
    await wr("walk", { shape: "selection", arm: "treated", root: g.id, a: "produce/answer", cell: "produce/answer|g" })
    expect(await readRootIds()).not.toContain(g.id)
    const gClose = await wr("detector", { shape: "gap", gap_id: "g-open-obs", status: "closed" })
    expect(await readRootIds()).not.toContain(gClose.id)
  })

  test("[MUST-FAIL] w_use_win credits same-root consumed steps without poisoning root: unreached decay or crossing roots", () => {
    const rows: Row[] = []
    let seq = 0
    const add = (shape: string, role: string, extra: Record<string, unknown> = {}, tMs?: number): Row => {
      const r = { shape, id: `r${++seq}`, seq, t: new Date(tMs ?? (1_700_000_000_000 + seq * 1000)).toISOString(), writer: role === "owner" ? "owner" : "walk", role, input_refs: [], ...extra } as Row
      rows.push(r); return r
    }
    add("arm", "owner", { vessel_id: "walk", arm: "treated", as_of_seq: 999 })
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, w_use_win: 0.25, gamma: 0.9, depth: 8 })
    add("credits", "owner", { target: "root", unreached_after_s: 300 })
    const g = add("gap", "detector", { gap_id: "g-op-use", status: "open", category: "operational_maintenance" })
    const sProd = add("selection", "walk", { arm: "treated", root: g.id, a: "produce/request/gap", cell: "produce/request/gap|op" })
    const req = add("request", "described", { selection_ref: sProd.id, input_refs: [g.id], pointer: { type: "walk_trees_reclaim" } })
    const sCall = add("selection", "walk", { arm: "treated", root: g.id, a: "call/walk_trees_reclaim", cell: "call/walk_trees_reclaim|op", from: req.id })
    add("hop", "walk", { phase: "started", kind: "call", call_id: "c-op-1", pointer_type: "walk_trees_reclaim", selection_ref: sCall.id })
    add("hop", "walk", { phase: "ended", kind: "call", call_id: "c-op-1", selection_ref: sCall.id, output: { shape: "walkTreesReclaim", removed: ["a"] } })
    // Cross-root template consumption must NOT credit Root A's minter via w_use_win
    const sMint = add("selection", "walk", { arm: "treated", root: g.id, a: "produce/activity_template", cell: "produce/activity_template|A" })
    const tpl = add("activity_template", "described", { selection_ref: sMint.id, input_refs: [g.id], sig: { in: [], out: ["x"] }, calls: [] })
    const g2 = add("gap", "detector", { gap_id: "g-other", status: "open" }, 1_700_001_000_000)
    add("selection", "walk", { arm: "treated", root: g2.id, a: `run/${tpl.id}`, cell: `run/${tpl.id}|B` }, 1_700_001_001_000)
    const [pAfter, pRoot, pMint] = F.foldFrom(rows, ["produce/request/gap|op", `root:gap|id:${g.id}`, "produce/activity_template|A"], seq, seq)
    expect(pAfter!.alpha).toBeCloseTo(1.25, 9)
    expect(pAfter!.beta).toBeCloseTo(1, 9)
    expect(pRoot!.alpha).toBeCloseTo(1, 9) // consumed step must NOT inflate root: wins or block unreached_after_s decay
    expect(pRoot!.beta).toBeCloseTo(2, 9)
    expect(pMint!.alpha).toBeCloseTo(1, 9) // cross-root consumption must NOT credit Root A minter
    expect(F.consumedUse(rows, seq, seq).find((k) => k.id === req.id)?.originId).toBe(sCall.id)
    const sCheck = add("selection", "walk", {
      arm: "treated", root: g.id, a: "produce/request/gap", cell: "produce/request/gap|op",
      cands: [{ id: "produce/request/gap", root: g.id }], posts: [{ alpha: pAfter!.alpha, beta: pAfter!.beta }], posts_seq: seq - 1,
    })
    expect(F.verifySelections(rows, [sCheck]).mismatches).toEqual([])
  })

  test("[MUST-FAIL] operational detector gapObservation credits repo-less gaps and rejects repo-backed code gaps even after repo-less follow-up poll", () => {
    const rows: Row[] = []
    let seq = 0
    const add = (shape: string, role: string, extra: Record<string, unknown> = {}): Row => {
      const r = { shape, id: `o${++seq}`, seq, t: new Date(1_700_000_000_000 + seq * 1000).toISOString(), writer: role === "owner" ? "owner" : role === "detector" ? "posterior-drift-detector" : "walk", role, input_refs: [], ...extra } as Row
      rows.push(r); return r
    }
    add("credits", "owner", { target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.8, depth: 8 })
    // 1. Repo-less operational gap succeeds
    const gOp = add("gap", "detector", { gap_id: "maintenance:walk-trees:records-vessel", status: "open", category: "operational_maintenance" })
    const sOp = add("selection", "walk", { arm: "treated", root: gOp.id, a: "call/walk_trees_reclaim", cell: "call/walk_trees_reclaim|op" })
    add("hop", "walk", { phase: "started", kind: "call", call_id: "c-reclaim-1", pointer_type: "walk_trees_reclaim", selection_ref: sOp.id })
    add("hop", "walk", { phase: "ended", kind: "call", call_id: "c-reclaim-1", selection_ref: sOp.id, output: { shape: "walkTreesReclaim", removed: ["x"] } })
    add("gapObservation", "detector", { gap_id: "maintenance:walk-trees:records-vessel", operational_verified: true, verified_selection_ref: sOp.id, before: "failed", after: "passed" })
    // 2. Repo-backed code gap with repo-less follow-up poll MUST STILL be rejected operationally
    const gCode = add("gap", "detector", { gap_id: "soundness:demo:x.ts", status: "open", category: "code_soundness", repo: "demo" })
    add("gap", "detector", { gap_id: "soundness:demo:x.ts", status: "open", category: "code_soundness" })
    const sCode = add("selection", "walk", { arm: "treated", root: gCode.id, a: "run/ephemeral", cell: "run/ephemeral|code" })
    add("hop", "walk", { phase: "started", kind: "run", call_id: "c-code-1", pointer_type: "git_land", selection_ref: sCode.id })
    add("hop", "walk", { phase: "ended", kind: "run", call_id: "c-code-1", selection_ref: sCode.id, output: { shape: "gitLand" } })
    add("gapObservation", "detector", { gap_id: "soundness:demo:x.ts", operational_verified: true, verified_selection_ref: sCode.id, before: "failed", after: "passed" })

    const obs = F.gapObservations(rows, seq, seq)
    expect(obs.filter((g) => g.ok && g.r === 1)).toHaveLength(1)
    expect(obs[0]!.judged).toBe(sOp.id)
    const [pOp, pCode] = F.foldFrom(rows, ["call/walk_trees_reclaim|op", "run/ephemeral|code"], seq, seq)
    expect(pOp!.alpha).toBeCloseTo(2, 9)
    expect(pOp!.from).toBe("cell")
    expect(pCode!.alpha).toBeCloseTo(1, 9)
    expect(pCode!.from).toBe("none")
  })
})
