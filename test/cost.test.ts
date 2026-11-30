// SPDX-License-Identifier: MIT
// A read that refolded grades over the whole store says so, with what it cost (agf_jyvv57fbu5ot: hsv's reads timed out
// with nothing logged on either side); a read that reused the kept fold writes nothing.
import { describe, expect, test } from "bun:test"
import { costed } from "../src/cost"
import { drainRefolds, grades } from "../src/fold"
import type { Row } from "../src/store"

let seq = 0
const outcome = (): Row => ({ shape: "outcome", role: "described", writer: "described", id: `o-${++seq}`, seq, t: "", input_refs: [], r: 1 }) as Row

describe("a read's cost", () => {
  test("[MUST-FAIL] a fold the read had to redo is logged, naming the fold, its rows and the query; a kept one is not", () => {
    const rows: Row[] = [outcome(), outcome()]
    const lines: string[] = []
    const read = () => costed("record_read", { shape: "outcome" }, () => grades(rows, seq, seq), (l) => lines.push(l))
    read()
    expect(lines.length).toBe(1)
    expect(lines[0]).toMatch(/^\[records\] record_read took \d+ ms; refolded gradesOf \d+ ms over 2 rows; query outcome$/)
    read() // nothing written since: the kept fold answers
    expect(lines.length).toBe(1)
    rows.push(outcome()) // the store moved: the next read refolds
    read()
    expect(lines[1]).toContain("over 3 rows")
  })

  test("a read that folds nothing writes no line", () => {
    const lines: string[] = []
    expect(costed("record_read", { shape: "request" }, () => 7, (l) => lines.push(l))).toBe(7)
    expect(lines).toEqual([])
  })

  test("[MUST-FAIL] the memo records each miss once and the drain empties it", () => {
    drainRefolds()
    const rows: Row[] = [outcome()]
    grades(rows, seq, seq)
    grades(rows, seq, seq)
    expect(drainRefolds().map((f) => [f.fold, f.rows])).toEqual([["gradesOf", 1]])
    expect(drainRefolds()).toEqual([])
  })

describe("what the line says of the query", () => {
  test("[MUST-FAIL] a where value of person text never reaches the line: its shape, field names and value lengths only", () => {
    const rows: Row[] = [outcome()]
    const lines: string[] = []
    const q = { type: "record_read", shape: "answer", refs_to: "root-abc", where: { role: "person", note: "my private words" } }
    costed("record_read", q, () => grades(rows, seq, seq), (l) => lines.push(l))
    expect(lines[0]).not.toContain("my private words")
    expect(lines[0]).not.toContain("root-abc")
    expect(lines[0]).toEndWith("query answer refs_to:10 where{role:8,note:18}")
  })

  test("[MUST-FAIL] an array query is outlined as array, never as an object with index fields", () => {
    const rows: Row[] = [outcome()]
    const lines: string[] = []
    costed("record_read", [{ shape: "outcome", note: "private words" }], () => grades(rows, seq, seq), (l) => lines.push(l))
    expect(lines[0]).toEndWith("query array")
    expect(lines[0]).not.toContain("0:")
  })
})

describe("the cost on the answer", () => {
  test("[MUST-FAIL] an object answer carries its cost: time and each fold redone, counts and durations only", () => {
    const rows: Row[] = [outcome(), outcome()]
    const v = costed("posterior", { as_of_seq: 9 }, () => ({ at_seq: seq, n: grades(rows, seq, seq).length }), () => {}) as Record<string, any>
    expect(v.at_seq).toBe(seq)
    expect(typeof v.cost.ms).toBe("number")
    expect(v.cost.refolded.map((f: any) => [f.fold, f.rows, typeof f.ms])).toEqual([["gradesOf", 2, "number"]])
    const again = costed("posterior", {}, () => ({ n: grades(rows, seq, seq).length }), () => {}) as Record<string, any>
    expect(again.cost.refolded).toEqual([])
  })

  test("a list answer is returned as it is", () => {
    const list = [{ shape: "x" }]
    expect(costed("record_read", {}, () => list, () => {})).toBe(list)
  })

  test("[MUST-FAIL] a name a caller chose is cut at 40 characters on the line", () => {
    const rows: Row[] = [outcome()]
    const lines: string[] = []
    const long = "Alice private note that goes on and on and on"
    costed("record_read", { shape: long, where: { [long]: 1 } }, () => grades(rows, seq, seq), (l) => lines.push(l))
    expect(lines[0]).not.toContain(long)
    expect(lines[0]).toEndWith(`query ${long.slice(0, 40)}… where{${long.slice(0, 40)}…:1}`)
  })
})
})
