// SPDX-License-Identifier: MIT
export type Verdict<T> = { yes: T } | { no: true } | { transient: true }
export const NO_MS = 5_000, YES_MS = 30_000
const MAX_KEPT = 1024
export type Ask<T> = (key: string, ask: () => Promise<Verdict<T>>, o?: { fresh?: boolean; keepYes?: boolean; yesUntil?: (v: T) => number | undefined }) => Promise<Verdict<T>>
export const keeper = <T>(now: () => number = Date.now): Ask<T> => {
  const kept = new Map<string, { v: Verdict<T>; until: number }>(), flying = new Map<string, Promise<Verdict<T>>>()
  const keep = (key: string, v: Verdict<T>, until: number) => {
    if (until <= now()) return
    kept.delete(key)
    if (kept.size >= MAX_KEPT) { for (const [k, e] of kept) if (e.until <= now()) kept.delete(k); while (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value as string) }
    kept.set(key, { v, until })
  }
  return async (key, ask, o = {}) => {
    if (o.fresh !== true) { const k = kept.get(key); if (k !== undefined && k.until > now()) return k.v; if (k !== undefined) kept.delete(key) }
    const f = flying.get(key); if (f !== undefined) return f
    const p = ask().then((v) => {
      if ("no" in v) keep(key, v, now() + NO_MS)
      else if ("yes" in v && o.keepYes === true) { const stated = o.yesUntil?.(v.yes); if (o.yesUntil === undefined || (stated !== undefined && Number.isFinite(stated))) keep(key, v, Math.min(now() + YES_MS, stated ?? Number.POSITIVE_INFINITY)) }
      return v
    }).finally(() => flying.delete(key))
    flying.set(key, p); return p
  }
}
