// SPDX-License-Identifier: MIT
export class Refused extends Error {}
export const dispatch = async <P extends { type: string }, W>(p: P, who: W, handlers: Map<string, (p: P, who: W) => Promise<Response>>): Promise<Response> => {
  const h = handlers.get(p.type)
  if (h === undefined) return Response.json({ failure: { status: 400, body: p.type } }, { status: 400 })
  try { return await h(p, who) } catch (e) {
    if (e instanceof Refused) return Response.json({ failure: { status: 400, body: String(e) } }, { status: 400 })
    const name = e instanceof Error ? e.name : typeof e
    const at = e instanceof Error ? /\(?([^\s()]+:\d+):\d+\)?$/m.exec((e.stack ?? "").split("\n").find((l) => /^\s+at /.test(l)) ?? "")?.[1] : undefined
    console.error(`[records] ${p.type} failed: ${name}${at ? ` at ${at}` : ""}`)
    return Response.json({ failure: { status: 500, body: `${p.type} failed: ${name}` } }, { status: 500 })
  }
}
