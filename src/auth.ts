// SPDX-License-Identifier: MIT
import { timingSafeEqual } from "node:crypto"
import { DISCOVERY_URL, IDENTITY_URL, KEY, TRANSPORT_ID } from "./config"
import { DISCOVERY_RESOLVE, IDENTITY_RESOLVE } from "./routes"
import { keeper, type Verdict } from "./identity-ask"
import { oboKeyOf } from "./obo-key"
import { AUTHENTICATION } from "./shapes"

export type Who = { ok: boolean; self: boolean; keyId: string; obo?: boolean; ownerKind?: string; orgId?: string; userId?: string; transient?: true }
type Answer = { success: boolean; data: { authenticated: boolean; keyId: string; ownerKind?: unknown; orgId?: unknown; userId?: unknown; obo?: { node: string; shape: string; expires_at?: string } } }
type Known = { keyId: string; ownerKind?: string; orgId?: string; userId?: string }
const kindOf = (a: Answer) => ({
  ...(typeof a.data.ownerKind === "string" ? { ownerKind: a.data.ownerKind } : {}),
  ...(typeof a.data.orgId === "string" && a.data.orgId !== "" ? { orgId: a.data.orgId } : {}),
  ...(typeof a.data.userId === "string" && a.data.userId !== "" ? { userId: a.data.userId } : {}),
})
const known = new Map<string, Known>(), digest = (key: string): Buffer => new Bun.CryptoHasher("sha256").update(key).digest()
const OWN = digest(KEY), UNANSWERED = { transient: true } as const, ORG_TTL_MS = 300_000, asked = keeper<Answer>()
const header = (req: Request): string => String(req.headers.get("authorization"))
export const keyOf = (req: Request): string => header(req).split(" ").slice(1).join(" ")
const ask = async (pointer: Record<string, unknown>): Promise<Verdict<Answer>> => {
  const r = await fetch(new URL(IDENTITY_RESOLVE, IDENTITY_URL).href, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ impulse: { type: AUTHENTICATION, pointer } }), timeout: false }).catch(() => undefined)
  if (r === undefined) return { transient: true }
  if (!r.ok) return r.status === 401 || r.status === 403 ? { no: true } : { transient: true }
  const a = (await r.json().catch(() => undefined)) as Answer | undefined
  return a === undefined ? { transient: true } : !a.success || !a.data.authenticated ? { no: true } : { yes: a }
}
const validate = async (key: string, fresh = false): Promise<Known | typeof UNANSWERED | undefined> => {
  const h = digest(key).toString("hex"), hit = known.get(h)
  if (hit !== undefined && !fresh) return hit
  const v = await asked(`key:${h}`, () => ask({ type: "apiKey", apiKey: key }), { fresh })
  if ("transient" in v) return UNANSWERED
  if (!("yes" in v)) return undefined
  const found: Known = { keyId: String(v.yes.data.keyId), ...kindOf(v.yes) }; known.set(h, found); return found
}
let own: { at: number; orgId?: string } | undefined, peer: { at: number; id: string } | undefined, found: boolean | undefined
export const ownOrg = async (): Promise<string | undefined> => {
  if (own !== undefined && Date.now() - own.at < ORG_TTL_MS) return own.orgId
  const v = await ask({ type: "apiKey", apiKey: KEY }).catch(() => undefined), orgId = v !== undefined && "yes" in v ? kindOf(v.yes).orgId : undefined
  own = orgId === undefined ? undefined : { at: Date.now(), orgId }; return orgId
}
const transportPeer = async (): Promise<string> => {
  if (peer !== undefined && Date.now() - peer.at < 60_000) return peer.id
  let id = ""
  if (TRANSPORT_ID !== "") {
    const r = await fetch(new URL(DISCOVERY_RESOLVE, DISCOVERY_URL).href, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `ApiKey ${KEY}`, "X-Discovery-Depth": "99" }, body: JSON.stringify({ pointer: { type: "vesselRegistry" } }) }).catch(() => undefined)
    const j = r?.ok ? ((await r.json().catch(() => undefined)) as { content?: { vessels?: Array<Record<string, unknown>> } } | undefined) : undefined
    const row = (j?.content?.vessels ?? []).find((v) => v.vesselId === TRANSPORT_ID)
    id = typeof row?.libp2p_peer_id === "string" ? row.libp2p_peer_id : ""
  }
  peer = id === "" ? undefined : { at: Date.now(), id }
  if (found !== (id !== "")) { found = id !== ""; console.log(`[records] federation self peer: ${found ? "present" : "absent"} (transport named: ${TRANSPORT_ID !== "" ? "yes" : "no"})`) }
  return id
}
const onBehalfOf = async (token: string, shape: string, fresh = false): Promise<Known | typeof UNANSWERED | undefined> => {
  const node = await transportPeer(); if (node === "" || shape === "") return undefined
  const v = await asked(oboKeyOf(digest(token).toString("hex"), node, shape), () => ask({ type: "session", token, audience: { node, shape } }), {
    fresh, keepYes: true, yesUntil: (x) => { const t = Date.parse(String(x.data.obo?.expires_at ?? "")); return Number.isFinite(t) ? t : undefined },
  })
  if ("transient" in v) return UNANSWERED
  const a = "yes" in v ? v.yes : undefined
  return a === undefined || a.data.obo?.node !== node || a.data.obo?.shape !== shape || !a.data.keyId ? undefined : { keyId: String(a.data.keyId), ...kindOf(a) }
}
export const authenticate = async (req: Request, shape: string, fresh = false): Promise<Who> => {
  const bearer = /^Bearer (\S+)$/.exec(header(req))
  if (bearer !== null) { const f = await onBehalfOf(bearer[1] as string, shape, fresh); return f === undefined || "transient" in f ? { ok: false, self: false, keyId: "", ...f } : { ok: true, self: false, ...f, obo: true } }
  const key = keyOf(req); if (timingSafeEqual(digest(key), OWN)) return { ok: true, self: true, keyId: "" }
  const f = await validate(key, fresh); return f === undefined || "transient" in f ? { ok: false, self: false, keyId: "", ...f } : { ok: true, self: false, ...f }
}
