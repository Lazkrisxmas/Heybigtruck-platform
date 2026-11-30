import type { Request, Response } from "express";

/** Server-sent events: a live channel per signed-in user (and per provider business). */
const users = new Map<number, Set<Response>>();
const providers = new Map<number, Set<Response>>();
const admins = new Set<Response>();
const timers = new Map<number, NodeJS.Timeout[]>();

function add<K>(m: Map<K, Set<Response>>, k: K, r: Response) { if (!m.has(k)) m.set(k, new Set()); m.get(k)!.add(r); }
function del<K>(m: Map<K, Set<Response>>, k: K, r: Response) { m.get(k)?.delete(r); if (m.get(k)?.size === 0) m.delete(k); }

export function sseHandler(req: Request, res: Response) {
  const u = req.user!;
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  res.flushHeaders();
  res.write("retry: 3000\n\n");
  add(users, u.id, res);
  if (u.provider_id) add(providers, u.provider_id, res);
  if (u.kind === "admin") admins.add(res);
  const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
  req.on("close", () => {
    clearInterval(ping);
    del(users, u.id, res);
    if (u.provider_id) del(providers, u.provider_id, res);
    admins.delete(res);
  });
}

const send = (set: Set<Response> | undefined, event: string, data: object) => {
  if (!set) return;
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const r of set) r.write(msg);
};
export const toUser = (id: number, event: string, data: object) => send(users.get(id), event, data);
export const toProvider = (id: number, event: string, data: object) => send(providers.get(id), event, data);
export const toAdmins = (event: string, data: object) => send(admins, event, data);

/** Notify a provider at a future time (tier delay). Survives only in memory; the feed query is the source of truth. */
export function toProviderAt(id: number, at: Date, event: string, data: object) {
  const ms = at.getTime() - Date.now();
  if (ms <= 0) return toProvider(id, event, data);
  const t = setTimeout(() => toProvider(id, event, data), Math.min(ms, 2 ** 31 - 1));
  t.unref?.();
  if (!timers.has(id)) timers.set(id, []);
  timers.get(id)!.push(t);
}
export const connectionCount = () => [...users.values()].reduce((n, s) => n + s.size, 0);
