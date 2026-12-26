// SPDX-License-Identifier: MIT
import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Fake, fake, freePort, healthy, run, until } from "./harness"

const NODE_KEY = "node-key-for-test"
const WALK = "walk-test"
const detectorBoredom = { writer: "boredom-vessel", role: "detector" }
const detectorHorizon = { writer: "horizon-vessel", role: "detector" }
const owner = { writer: "owner", role: "owner" }

let stop: () => void = () => {}
afterEach(() => stop())

const fresh = async () => {
  const discovery: Fake = fake((path) => Response.json(path === "/heartbeat" ? { nextHeartbeatMs: 600000 } : { ok: true }))
  const identity: Fake = fake(() => Response.json({ success: false }, { status: 401 }))
  const dir = mkdtempSync(join(tmpdir(), "records-shared-cond-"))
  const port = freePort()
  const vessel = run("src/index.ts", {
    RECORDS_VESSEL_ID: "records-test",
    RECORDS_PORT: String(port),
    DISCOVERY_URL: discovery.url,
    RECORDS_ENDPOINT: `http://127.0.0.1:${port}`,
    RECORDS_DATA_DIR: dir,
    IDENTITY_VESSEL_URL: identity.url,
    METABOB_API_KEY: NODE_KEY,
  })
  stop = () => {
    vessel.kill()
    discovery.stop()
    identity.stop()
    rmSync(dir, { recursive: true, force: true })
  }
  await healthy(port)
  await until(() => discovery.seen.some((s) => s.path === "/register"), "/register")
  const call = async (pointer: object) => {
    const r = await fetch(`http://127.0.0.1:${port}/v2/impulses/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `ApiKey ${NODE_KEY}` },
      body: JSON.stringify({ impulse: { pointer } }),
    })
    return (await r.json()) as any
  }
  const write = (row: object, as: { writer: string; role: string }) => call({ type: "record_write", row, ...as })
  const episodes = () =>
    call({ type: "record_read", episode: WALK, roots: "all" }) as Promise<{
      shared: Array<{ id: string; shape: string; writer: string }>
      roots: Array<{ root: { id: string }; rows: Array<{ id: string }> }>
    }>
  return { write, episodes, call }
}

describe("shared ambient detector condition rows in episodes.shared", () => {
  test("[MUST-FAIL] latest shared_condition detector row per (shape, writer) is surfaced in episodes.shared and episode reads while retired, root-scoped, or non-shared detector rows are excluded", async () => {
    const r = await fresh()
    await r.write({ shape: "arm", vessel_id: WALK, arm: "treated" }, owner)

    const c1 = await r.write(
      {
        shape: "substrateCondition",
        shared_condition: true,
        condition_digest: "d1",
        maintenance: { open_gap_count: 1 },
      },
      detectorBoredom,
    )
    expect(c1.id).toBeDefined()

    const c2 = await r.write(
      {
        shape: "substrateCondition",
        shared_condition: true,
        condition_digest: "d2",
        maintenance: { open_gap_count: 0 },
      },
      detectorBoredom,
    )
    expect(c2.id).toBeDefined()

    // Non-shared detector row must NOT enter episodes.shared
    const passive = await r.write(
      {
        shape: "horizonObservation",
        bound_shape: "hz_demo",
        digest: "h1",
      },
      detectorHorizon,
    )
    expect(passive.id).toBeDefined()

    // Root-scoped detector row even with shared_condition:true must NOT enter episodes.shared
    const rooted = await r.write(
      {
        shape: "substrateCondition",
        shared_condition: true,
        root: "some-root-id",
        condition_digest: "d-rooted",
      },
      { writer: "other-detector", role: "detector" },
    )
    expect(rooted.id).toBeDefined()

    const ep = await r.episodes()
    const sharedIds = ep.shared.map((x) => x.id)
    expect(sharedIds).toContain(c2.id)
    expect(sharedIds).not.toContain(c1.id)
    expect(sharedIds).not.toContain(passive.id)
    expect(sharedIds).not.toContain(rooted.id)

    const singleEp = (await r.call({ type: "record_read", episode: WALK })) as Array<{ id: string }>
    expect(singleEp.map((x) => x.id)).toContain(c2.id)

    // Retiring the condition row invalidates sharedCache and removes it from episodes.shared
    const cRet = await r.write(
      {
        shape: "substrateCondition",
        shared_condition: true,
        retired: true,
      },
      detectorBoredom,
    )
    expect(cRet.id).toBeDefined()

    const epAfterRetire = await r.episodes()
    expect(epAfterRetire.shared.some((x) => x.shape === "substrateCondition" && x.writer === "boredom-vessel")).toBe(false)
  })
})
