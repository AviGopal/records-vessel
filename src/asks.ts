// SPDX-License-Identifier: MIT
import { ACTIVITY_TEMPLATE, ARM, ASK_STATE, AUTHENTICATION, CHANNEL, CREDITS, DESCRIBED, FAILURE, FAILURE_RULE, GAP, GAP_OBSERVATION, HOLD_FACT, HOP, INFRA_WINDOW, OPERATOR, OUTCOME, OWNER, PERSON, PERSON_WAIT, POSTERIOR, PRIOR, RECORD_LAPSED, RECORD_READ, RECORD_SUMMARY, RECORD_WAIT, RECORD_WAIT_EXACT, RECORD_WRITE, REPOSITORY, REQUIRES, RHYTHM, SELECTION, SHAPE_DESCRIPTION, SHAPE_SCHEMA, STABILITY, STALL_RULE, SUITE_BOUND, UNMARKED, WAIT_BOUND, WALK } from "./shapes"
import type { Row } from "./store"
export const OWNER_SHAPES = new Set([CHANNEL, SHAPE_SCHEMA, SHAPE_DESCRIPTION, ARM, PRIOR, REQUIRES, CREDITS, REPOSITORY, RHYTHM, FAILURE_RULE, INFRA_WINDOW, HOLD_FACT, WAIT_BOUND, STALL_RULE, SUITE_BOUND])
export const CONSTITUTIONAL_TARGETS = new Set<string>(["answer", "due", "request", "world_changed", "request_acts", "owner_seeded", OUTCOME, ACTIVITY_TEMPLATE, GAP, GAP_OBSERVATION, STABILITY, PERSON_WAIT, ASK_STATE, AUTHENTICATION, FAILURE, HOP, POSTERIOR, RECORD_LAPSED, RECORD_READ, RECORD_SUMMARY, RECORD_WAIT, RECORD_WAIT_EXACT, RECORD_WRITE, SELECTION, ...OWNER_SHAPES])
export const RESERVED_OPEN_TARGETS = new Set<string>([
  ...CONSTITUTIONAL_TARGETS, "owner_template_seed", "gap_observation", "land_verdict", "attempt_explanation", "change_wanted", "interpolate", "produce",
  "llm_completion", "llmModelPolicy", "llmModelPolicy_write", "shapeDescriptions", "shapeProducers", "vesselCapability", "vesselEndpoint", "vesselHealth",
  "vesselList", "vesselRegistry", "conceptSearch", "capabilityObservation", "surface_watch", "target_watch", "target_probe", "uiView_write",
  "dispatch_id", "shell", "bash", "bounded_shell", "fs_read", "fs_write", "fs_edit", "git_status", "git_diff", "git_commit", "git_worktree", "git_land",
  "gap_check", "gap_recheck", "walk_trees_reclaim", "walk_failure_detect", "trace_compile", "posterior_drift_check", "code_search", "code_find_function",
  "code_find_import", "code_insert_after_line", "code_replace_lines", "code_read_lines", "code_add_import", "code_verify_typecheck", "web_search",
  "shellResult", "boundedShellResult", "fileContent", "fileWriteResult", "fileEditResult", "gitStatus", "gitDiff", "gitCommitResult", "gitWorktree",
  "gitLand", "walkTreesReclaim", "walkFailureReport", "traceCompileResult", "posteriorDriftReport", "codeSearchResult", "codeFindFunctionResult",
  "codeFindImportResult", "codeInsertResult", "codeReplaceResult", "codeReadResult", "codeAddImportResult", "codeTypecheckResult", "webSearchResult",
  "scriptRunResult", "recordReadResult", "recordSummary", "posteriorResult",
])
export const NON_PROJECTABLE_INPUTS = new Set<string>([...RESERVED_OPEN_TARGETS, "cwd", "event_ref", "string", "number", "integer", "boolean", "object", "array", "null", "undefined", "pool", "repo", "evidence_refs", "commit_message"].filter((x) => x !== "world_changed"))
const OPEN_TARGET_RE = /^[a-z][a-z0-9_]{2,63}$/, OPEN_INPUT_RE = /^[A-Za-z][A-Za-z0-9_-]{1,63}$/, HEX_ID_RE = /^[0-9a-f]{16,}$/i
export const isValidOpenInput = (sh: string): boolean => OPEN_INPUT_RE.test(sh) && !HEX_ID_RE.test(sh) && !NON_PROJECTABLE_INPUTS.has(sh)
const openInputOf = (e: unknown): string | null =>
  typeof e === "string" ? e.trim()
  : typeof e === "object" && e !== null && !Array.isArray(e) && (e as { ask?: unknown }).ask !== true && typeof (e as { shape?: unknown }).shape === "string"
    ? String((e as { shape: string }).shape).trim() : null
export const isValidOpenSchema = (b: Record<string, unknown>): boolean => {
  if (b.retired === true || b.ask === true) return false
  const tgt = typeof b.target === "string" ? b.target.trim() : ""
  if (!OPEN_TARGET_RE.test(tgt) || RESERVED_OPEN_TARGETS.has(tgt)) return false
  return Array.isArray(b.inputs) && b.inputs.length > 0 && b.inputs.every((e) => { const sh = openInputOf(e); return sh !== null && isValidOpenInput(sh) })
}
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
