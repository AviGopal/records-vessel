// SPDX-License-Identifier: MIT
import { expect, test } from "bun:test"
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

test("[MUST-FAIL] hot runtime reads and wakes visit zero historical WAL rows after LiveIndex boot", async () => {
  const root = mkdtempSync(join(tmpdir(), "records-scale-gate-"))
  const dataDir = join(root, "data")
  mkdirSync(dataDir, { recursive: true })
  try {
    const HISTORY_EPISODES = 25_000
    let seq = 0
    const t0 = "2026-12-01T00:00:00.000Z"
    const chunks: string[] = []
    const pushRow = (r: Record<string, unknown>): void => {
      seq++
      chunks.push(JSON.stringify({ id: `row-${seq}`, seq, t: t0, input_refs: [], ...r }))
    }

    pushRow({ shape: "shape_schema", writer: "owner", role: "owner", target: "answer", inputs: [{ shape: "request", ask: true }, { shape: "world_changed", ask: true }] })
    pushRow({ shape: "shape_schema", writer: "owner", role: "owner", target: "outcome", context: [{ shape: "answer" }], evidence: [{ shape: "answer" }] })
    pushRow({ shape: "credits", writer: "owner", role: "owner", target: "selection", w_person: 1, w_lapse: 1, w_close: 1, gamma: 0.9, depth: 8 })
    pushRow({ shape: "wait_bound", writer: "owner", role: "owner", within_ms: 25 })
    pushRow({ shape: "repository", writer: "owner", role: "owner", repo: "horizon-vessel", branch: "dev" })

    for (let i = 1; i <= HISTORY_EPISODES; i++) {
      const askId = `ask-h-${i}`, selId = `sel-h-${i}`, ansSelId = `asel-h-${i}`, callId = `call-h-${i}`, ansId = `ans-h-${i}`
      chunks.push(JSON.stringify({ id: askId, seq: ++seq, t: t0, shape: "request", writer: "person-1", role: "person", user_id: "u-1", goal: "done", input_refs: [] }))
      chunks.push(JSON.stringify({ id: selId, seq: ++seq, t: t0, shape: "selection", writer: "walk-vessel", role: "walk", arm: "treated", root: askId, a: "call/fs_read", cell: "call/fs_read|request", input_refs: [askId] }))
      chunks.push(JSON.stringify({ id: `hs-h-${i}`, seq: ++seq, t: t0, shape: "hop", writer: "walk-vessel", role: "walk", phase: "started", kind: "call", pointer_type: "fs_read", call_id: callId, selection_ref: selId, input_refs: [] }))
      chunks.push(JSON.stringify({ id: `he-h-${i}`, seq: ++seq, t: t0, shape: "hop", writer: "walk-vessel", role: "walk", phase: "ended", kind: "call", call_id: callId, selection_ref: selId, output: { shape: "fileContent", bytes: 42 }, input_refs: [] }))
      chunks.push(JSON.stringify({ id: ansSelId, seq: ++seq, t: t0, shape: "selection", writer: "walk-vessel", role: "walk", arm: "treated", root: askId, a: "produce/answer/ch1", cell: "produce/answer/ch1|request", input_refs: [askId] }))
      chunks.push(JSON.stringify({ id: ansId, seq: ++seq, t: t0, shape: "answer", writer: "described", role: "described", root: askId, selection_ref: ansSelId, input_refs: [askId] }))
      chunks.push(JSON.stringify({ id: `out-h-${i}`, seq: ++seq, t: t0, shape: "outcome", writer: "person-1", role: "person", user_id: "u-1", r: 1, root: askId, input_refs: [ansId] }))
      if (chunks.length >= 15_000) {
        appendFileSync(join(dataDir, "rows"), `${chunks.join("\n")}\n`)
        chunks.length = 0
      }
    }

    const openAskId = "ask-open-tail", openSelId = "sel-open-tail", wtCallId = "call-wt-tail"
    chunks.push(JSON.stringify({ id: openAskId, seq: ++seq, t: t0, shape: "request", writer: "op", role: "operator", goal: "active", input_refs: [] }))
    chunks.push(JSON.stringify({ id: openSelId, seq: ++seq, t: t0, shape: "selection", writer: "walk-vessel", role: "walk", root: openAskId, a: "call/git_worktree", cell: "call/git_worktree|request", input_refs: [openAskId] }))
    chunks.push(JSON.stringify({ id: "hs-wt-tail", seq: ++seq, t: t0, shape: "hop", writer: "walk-vessel", role: "walk", phase: "started", kind: "call", pointer_type: "git_worktree", call_id: wtCallId, selection_ref: openSelId, input_refs: [] }))
    chunks.push(JSON.stringify({ id: "he-wt-tail", seq: ++seq, t: t0, shape: "hop", writer: "walk-vessel", role: "walk", phase: "ended", kind: "call", call_id: wtCallId, selection_ref: openSelId, output: { shape: "gitWorktree", cwd: "/workspace/git/walk-trees/horizon-1" }, input_refs: [] }))
    if (chunks.length > 0) appendFileSync(join(dataDir, "rows"), `${chunks.join("\n")}\n`)

    const repoRoot = join(import.meta.dir, "..")
    const probeFile = join(root, "probe.ts")
    writeFileSync(
      probeFile,
      [
        `import * as store from ${JSON.stringify(join(repoRoot, "src/store.ts"))};`,
        `import { liveOf } from ${JSON.stringify(join(repoRoot, "src/fold.ts"))};`,
        `import { serveSummary } from ${JSON.stringify(join(repoRoot, "src/summary.ts"))};`,
        `if (store.rows.length <= 150_000) throw new Error("rows too small: " + store.rows.length);`,
        `liveOf(store.rows);`,
        `store.serveRead({ episode: "walk-vessel", roots: "all" });`,
        `store.lapsed("due", "answer", Date.now());`,
        `let touches = 0;`,
        `for (const idx of [500, 501, 502, 50_000, 50_001]) {`,
        `  const target = store.rows[idx]!;`,
        `  const shapeVal = target.shape, seqVal = target.seq;`,
        `  Object.defineProperty(target, "shape", { get() { touches++; return shapeVal; }, enumerable: true, configurable: true });`,
        `  Object.defineProperty(target, "seq", { get() { touches++; return seqVal; }, enumerable: true, configurable: true });`,
        `}`,
        `const pendingWait = store.wait(["world_changed"], store.lastSeq(), Date.now() + 200, "walk-vessel");`,
        `store.write({ shape: "world_changed", target: "hz_probe" }, "horizon-vessel", "detector");`,
        `const woken = await pendingWait;`,
        `if (woken?.shape !== "world_changed") throw new Error("wait did not wake");`,
        `const startMs = performance.now();`,
        `if (store.unnarrowed({ shape: "hop", where: { phase: "ended" }, call_ids: [${JSON.stringify(wtCallId)}] }) !== undefined) throw new Error("call_ids rejected");`,
        `const askStates = store.serveRead({ shape: "ask_state" }) as Array<{ root: string }>;`,
        `if (!askStates.some((a) => a.root === ${JSON.stringify(openAskId)})) throw new Error("missing open ask");`,
        `const wCalls = store.serveRead({ episode: "walk-vessel", calls: ["git_worktree", "git_land"] }) as Array<{ call_id: string }>;`,
        `if (wCalls.length !== 1 || wCalls[0]?.call_id !== ${JSON.stringify(wtCallId)}) throw new Error("walkCalls mismatch");`,
        `const rCalls = store.serveRead({ root: ${JSON.stringify(openAskId)}, calls: "all" }) as Array<{ call_id: string }>;`,
        `if (rCalls.length !== 1 || rCalls[0]?.call_id !== ${JSON.stringify(wtCallId)}) throw new Error("rootCalls mismatch");`,
        `const single = store.serveRead({ call_id: ${JSON.stringify(wtCallId)} }) as Array<{ call_id: string }>;`,
        `if (single.length !== 1 || single[0]?.call_id !== ${JSON.stringify(wtCallId)}) throw new Error("oneCall mismatch");`,
        `const startedWt = store.serveRead({ shape: "hop", where: { pointer_type: "git_worktree", phase: "started" } }) as Array<{ call_id: string }>;`,
        `if (startedWt.length !== 1 || startedWt[0]?.call_id !== ${JSON.stringify(wtCallId)}) throw new Error("startedWt mismatch");`,
        `const endedByCallIds = store.serveRead({ shape: "hop", where: { phase: "ended" }, call_ids: [${JSON.stringify(wtCallId)}] }) as Array<{ call_id: string }>;`,
        `if (endedByCallIds.length !== 1 || endedByCallIds[0]?.call_id !== ${JSON.stringify(wtCallId)}) throw new Error("endedByCallIds mismatch");`,
        `const dueLapsed = store.lapsed("due", "answer", Date.now());`,
        `if (dueLapsed.length !== 0) throw new Error("lapsed mismatch");`,
        `const summary = serveSummary(store.rows, { shape: "repository", summarize: ["repo"] });`,
        `if (summary.count !== 1) throw new Error("summary mismatch");`,
        `const elapsedMs = performance.now() - startMs;`,
        `console.log(JSON.stringify({ touches, elapsedMs, totalRows: store.rows.length }));`,
      ].join("\n"),
    )

    const proc = Bun.spawn([process.execPath, probeFile], {
      cwd: repoRoot,
      env: {
        PATH: process.env.PATH ?? "",
        HOME: process.env.HOME ?? "",
        RECORDS_VESSEL_ID: "records-scale-test",
        RECORDS_PORT: "18999",
        DISCOVERY_URL: "http://127.0.0.1:8100",
        RECORDS_ENDPOINT: "http://127.0.0.1:18999",
        RECORDS_DATA_DIR: dataDir,
        IDENTITY_VESSEL_URL: "http://127.0.0.1:8101",
        METABOB_API_KEY: "scale-test-key",
      },
      stdout: "pipe",
      stderr: "pipe",
    })
    const [code, stdout, stderr] = await Promise.all([proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text()])
    if (code !== 0) throw new Error(`scale probe failed (${code}): ${stderr}\n${stdout}`)
    const line = stdout.trim().split("\n").at(-1) ?? "{}"
    const report = JSON.parse(line) as { touches: number; elapsedMs: number; totalRows: number }
    expect(report.totalRows).toBeGreaterThan(175_000)
    expect(report.touches).toBe(0)
    expect(report.elapsedMs).toBeLessThan(150)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
