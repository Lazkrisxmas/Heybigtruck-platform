import { useEffect, useRef } from "react";

type Handler = (event: string, data: any) => void;
const handlers = new Set<Handler>();
let es: EventSource | null = null;

export function startLive() {
  if (es) return;
  es = new EventSource("/api/events");
  for (const ev of ["offer", "taken", "request", "message", "review", "report", "business", "me"]) {
    es.addEventListener(ev, (e) => { const d = JSON.parse((e as MessageEvent).data || "{}"); handlers.forEach((h) => h(ev, d)); });
  }
}
export function stopLive() { es?.close(); es = null; }

/** Re-run `fn` whenever one of `events` arrives live. */
export function useLive(events: string[], fn: (data: any, event: string) => void) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const h: Handler = (ev, d) => { if (events.includes(ev)) ref.current(d, ev); };
    handlers.add(h);
    return () => { handlers.delete(h); };
  }, [events.join(",")]);
}
