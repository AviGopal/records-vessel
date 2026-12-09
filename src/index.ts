// SPDX-License-Identifier: MIT
import { type Who, authenticate, ownOrg } from "./auth"
import { DISCOVERY_URL, KEY, PORT, VESSEL_ID } from "./config"
import { costed } from "./cost"
import { POSTERIOR_DESCRIPTION, POSTERIOR_INPUTS, READ_DESCRIPTION, READ_INPUTS, SERVED_BY_MS, SUMMARY_DESCRIPTION, SUMMARY_INPUTS, serveSummary, unheld } from "./summary"
import { foldFrom, tally } from "./fold"
import { beat, register } from "./heartbeat"
import { DISCOVERY_RESOLVE, HEALTH, SERVE } from "./routes"
import { onServeError } from "./serve-error"
import { FAILURE, GAP, GAP_OBSERVATION, HOP, OPERATOR, OUTCOME, OWNER, PEER, PERSON, POSTERIOR, RECORD_LAPSED, RECORD_READ, RECORD_SUMMARY, RECORD_WAIT, RECORD_WAIT_EXACT, RECORD_WRITE, SELECTION, STABILITY, UNMARKED } from "./shapes"
import { dispatch } from "./dispatch"
import { type Query, isViewWriteBack, lapsed, lastSeq, rows, serveRead, unnarrowed, waitAsked, waitExact, write } from "./store"

type Pointer = Query & { type: string; row: Record<string, unknown>; shapes: string[]; cells: string[]; as_of_seq: number; psi?: boolean; until?: number; writer?: string; role?: string; deadline_shape?: string; asks?: unknown; answer_shape?: string }
type Handler = (p: Pointer, who: Who) => Promise<Response>
const fail = (status: number, body: string): Response => Response.json({ failure: { status, body } }, { status })
const answer = (status: number, value: unknown): Response => Response.json(value, { status })
const crossNode = async (p: Pointer, who: Who): Promise<string | undefined> => {
  const mine = await ownOrg()
  if (mine === undefined || who.orgId === undefined) return `a cross-node write needs both orgs (the caller's: ${who.orgId === undefined ? "not answered" : "answered"}, this records': ${mine === undefined ? "not answered" : "answered"})`
  if (who.orgId !== mine) return "a cross-node write is taken only from this records' org"
  if (who.ownerKind === PERSON) return undefined
  if (who.ownerKind !== PEER) return "a cross-node write needs a key identity marks as a person's or another node's"
  return [PERSON, OPERATOR, OWNER].includes(String(p.role)) ? "another node writes its own rows, never a person's, an operator's or this node's owner rows" : undefined
}
const producersOf = async (shape: string): Promise<string[] | undefined> => {
  const r = await fetch(new URL(DISCOVERY_RESOLVE, DISCOVERY_URL).href, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `ApiKey ${KEY}` }, body: JSON.stringify({ pointer: { type: "shapeProducers", shape } }), signal: AbortSignal.timeout(SERVED_BY_MS) }).catch(() => undefined)
  const ids = (r?.ok ? ((await r.json().catch(() => undefined)) as { content?: { vesselIds?: unknown } } | undefined) : undefined)?.content?.vesselIds
  return Array.isArray(ids) && ids.every((x) => typeof x === "string") ? ids : undefined
}
const HANDLERS = new Map<string, Handler>([
  [RECORD_WRITE, async (p, who) => {
    if (who.obo === true) {
      const refused = await crossNode(p, who)
      if (refused !== undefined) { console.log(`[records] refused a cross-node write: ${refused} (shape=${String(p.row?.shape ?? "").replace(/[^A-Za-z0-9_.:-]/g, "?").slice(0, 64)})`); return fail(403, refused) }
      if (who.ownerKind === PEER) {
        if (p.writer === undefined || p.role === undefined) return fail(400, RECORD_WRITE)
        const out = write({ ...p.row, by_key: who.keyId }, String(p.writer), String(p.role)); return answer(out.status, out.body)
      }
    }
    if (!who.self) {
      const s = String(p.row?.shape), rowObj = typeof p.row === "object" && p.row !== null ? p.row as Record<string, unknown> : {}
      if (!isViewWriteBack(rowObj)) {
        if (s === GAP) return fail(403, "a gap row is written only under the node's own key")
        if (s === GAP_OBSERVATION || s === STABILITY || s === HOP || s === SELECTION || s === FAILURE) return fail(403, `shape ${s} is written only under the node's own key`)
      }
      const role = who.ownerKind === PERSON ? PERSON : who.ownerKind === OPERATOR ? OPERATOR : UNMARKED
      if (role !== PERSON && s === OUTCOME) console.log(`[records] an outcome from a key not marked a person's was written as ${role} (class=${String(who.ownerKind ?? "none").replace(/[^A-Za-z0-9_-]/g, "?").slice(0, 32)})`)
      const out = write(p.row, who.keyId, role, who.userId); return answer(out.status, out.body)
    }
    if (p.writer === undefined || p.role === undefined) return fail(400, RECORD_WRITE)
    if (String(p.role) === PERSON) return fail(403, "a person row is written only under the person's own key")
    const out = write(p.row, String(p.writer), String(p.role)); return answer(out.status, out.body)
  }],
  [RECORD_READ, async (p) => { const r = unnarrowed(p as Query); return r !== undefined ? Response.json({ failure: { status: 400, body: r } }, { status: 400 }) : answer(200, p.head === true ? serveRead(p) : costed(RECORD_READ, p, () => serveRead(p))) }],
  [RECORD_WAIT, async (p) => answer(200, await waitAsked(p))],
  [RECORD_WAIT_EXACT, async (p) => answer(200, await waitExact(p.shapes, Number(p.after_seq), p.where))],
  [RECORD_LAPSED, async (p) => p.deadline_shape === undefined || p.answer_shape === undefined ? fail(400, RECORD_LAPSED) : answer(200, costed(RECORD_LAPSED, p, () => lapsed(String(p.deadline_shape), String(p.answer_shape), Date.now(), Array.isArray(p.asks) ? p.asks.map(String) : undefined)))],
  [RECORD_SUMMARY, async (p, who) => answer(200, await unheld(costed(RECORD_SUMMARY, p, () => serveSummary(rows, p as Record<string, unknown>)), who.self ? producersOf : undefined))],
  [POSTERIOR, async (p) => { const at = lastSeq(), asOf = p.as_of_seq === undefined ? at : Number(p.as_of_seq), opts = p.psi === true ? { psi: true } : undefined; return answer(200, costed(POSTERIOR, { as_of_seq: asOf, cells: [p.cells ?? []].flat().length }, () => ({ at_seq: at, posts: foldFrom(rows, p.cells ?? [], asOf, at, opts), grades: tally(rows, asOf, at) }))) }],
])
const handle = async (req: Request): Promise<Response> => {
  const body = (await req.json().catch(() => undefined)) as { impulse?: { pointer?: Pointer } } | undefined
  const type = String(body?.impulse?.pointer?.type ?? ""), who = await authenticate(req, type, type === RECORD_WRITE)
  if (!who.ok) return fail(who.transient === true ? 503 : 401, "")
  const p = body?.impulse?.pointer
  return p === undefined || typeof p !== "object" || p === null || !HANDLERS.has(p.type) ? fail(400, type) : dispatch(p, who, HANDLERS)
}
Bun.serve({ port: PORT, idleTimeout: 0, routes: { [SERVE]: { POST: handle }, [HEALTH]: { GET: () => Response.json({ vessel: VESSEL_ID }) } }, fetch: () => fail(404, ""), error: onServeError })
await register([RECORD_WRITE, RECORD_READ, RECORD_WAIT, RECORD_WAIT_EXACT, RECORD_LAPSED, POSTERIOR, RECORD_SUMMARY], {
  shape_inputs: { [RECORD_SUMMARY]: SUMMARY_INPUTS, [RECORD_READ]: READ_INPUTS, [POSTERIOR]: POSTERIOR_INPUTS },
  shape_descriptions: { [RECORD_SUMMARY]: SUMMARY_DESCRIPTION, [RECORD_READ]: READ_DESCRIPTION, [POSTERIOR]: POSTERIOR_DESCRIPTION },
  shape_answers: { [RECORD_SUMMARY]: "recordSummary", [RECORD_READ]: "recordReadResult", [POSTERIOR]: "posteriorResult" },
})
await beat()
