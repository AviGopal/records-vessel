// SPDX-License-Identifier: MIT
import { ACTIVITY_TEMPLATE, ARM, ASK_STATE, AUTHENTICATION, CHANNEL, CREDITS, DESCRIBED, FAILURE, FAILURE_RULE, GAP, GAP_OBSERVATION, HOLD_FACT, HOP, INFRA_WINDOW, OPERATOR, OUTCOME, OWNER, PERSON, PERSON_WAIT, POSTERIOR, PRIOR, RECORD_LAPSED, RECORD_READ, RECORD_SUMMARY, RECORD_WAIT, RECORD_WAIT_EXACT, RECORD_WRITE, REPOSITORY, REQUIRES, RHYTHM, SELECTION, SHAPE_DESCRIPTION, SHAPE_SCHEMA, STABILITY, STALL_RULE, SUITE_BOUND, UNMARKED, WAIT_BOUND, WALK } from "./shapes"
import type { Row } from "./store"
export const OWNER_SHAPES = new Set([CHANNEL, SHAPE_SCHEMA, SHAPE_DESCRIPTION, ARM, PRIOR, REQUIRES, CREDITS, REPOSITORY, RHYTHM, FAILURE_RULE, INFRA_WINDOW, HOLD_FACT, WAIT_BOUND, STALL_RULE, SUITE_BOUND])
export const CONSTITUTIONAL_TARGETS = new Set<string>(["answer", "due", "request", "world_changed", "request_acts", "owner_seeded", OUTCOME, ACTIVITY_TEMPLATE, GAP, GAP_OBSERVATION, STABILITY, PERSON_WAIT, ASK_STATE, AUTHENTICATION, FAILURE, HOP, POSTERIOR, RECORD_LAPSED, RECORD_READ, RECORD_SUMMARY, RECORD_WAIT, RECORD_WAIT_EXACT, RECORD_WRITE, SELECTION, ...OWNER_SHAPES])
export const EXO_ROLES = new Set([PERSON, OWNER, OPERATOR])
export const exogenous = (from: Row[]): Row[] => from.filter((r) => EXO_ROLES.has(r.role) && !OWNER_SHAPES.has(r.shape) && r.shape !== ACTIVITY_TEMPLATE)
export const verdict = (r: Row): boolean => (r.r === 0 || r.r === 1) && [r.input_refs].flat().filter((x) => x !== undefined).length > 0
export const declaredAsks = (from: Row[]): Set<string> | undefined => {
  const newest = new Map<string, Row>(), out = new Set<string>()
  for (const r of from.filter((x) => x.shape === SHAPE_SCHEMA && x.role === OWNER).sort((a, b) => a.seq - b.seq)) newest.set(`${String(r.target)}|${String(r.variant ?? "")}`, r)
  for (const s of newest.values()) for (const e of [s.inputs ?? []].flat()) { const o = typeof e === "object" && e !== null ? e as { shape?: unknown; ask?: unknown } : undefined; if (o?.ask === true && typeof o.shape === "string") out.add(o.shape) }
  return out.size > 0 ? out : undefined
}
export const isAsk = (r: Row | undefined, declared: Set<string> | undefined): boolean => r !== undefined && r.shape !== OUTCOME && !verdict(r) && (declared === undefined ? exogenous([r]).length > 0 : r.role !== WALK && r.role !== DESCRIBED && r.role !== UNMARKED && declared.has(r.shape))
export const isDeadline = (r: Row): boolean => r.role === DESCRIBED && typeof r.within_ms === "number" && typeof r.at === "number"
export const deadlineAsks = (r: Row, byId: (id: string) => Row | undefined, declared: Set<string> | undefined): string[] => isDeadline(r) ? [r.input_refs].flat().filter((x) => x !== undefined).map(String).filter((id) => isAsk(byId(id), declared)) : []
