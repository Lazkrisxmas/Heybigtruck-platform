import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { useLive } from "./live";

/** Load data from the API, reload on demand or when live events arrive. */
export function useApi<T = any>(path: string | null, liveEvents: string[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    if (!path) return;
    try { setError(null); setData(await api<T>(path)); }
    catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }, [path]);
  useEffect(() => { setLoading(true); load(); }, [load]);
  useLive(liveEvents, () => load());
  return { data, error, loading, reload: load, setData };
}

export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

const FALLBACK = { lat: 32.7767, lng: -96.797, label: "Dallas, TX (default)" };
/** Phone GPS with a Dallas fallback. */
export function useLocation() {
  const [loc, setLoc] = useState<{ lat: number; lng: number; label: string; gps: boolean }>({ ...FALLBACK, gps: false });
  const [asking, setAsking] = useState(false);
  const ask = useCallback(() => {
    if (!navigator.geolocation) return;
    setAsking(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { setLoc({ lat: p.coords.latitude, lng: p.coords.longitude, label: "Your location", gps: true }); setAsking(false); },
      () => setAsking(false), { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  }, []);
  useEffect(() => { ask(); }, [ask]);
  return { loc, setLoc, ask, asking };
}
