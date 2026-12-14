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
})
