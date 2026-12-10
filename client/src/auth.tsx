import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api, post } from "./api";
import { startLive, stopLive } from "./live";

export interface Me { id: number; kind: "customer" | "provider" | "admin"; name: string; email: string | null; phone: string | null; admin_role: string | null; provider_id: number | null; provider_role: string | null; company: string; is_demo: boolean;
  locale: "en" | "es"; fleet_size: number | null; dispatcher_name: string; dispatcher_phone: string; dispatcher_email: string; sms_alerts: boolean }
export interface AppConfig { appEnv: string; demoMode: boolean; features: { payments: boolean; discounts: boolean; markup: boolean; tripFee: number; priceJumpPercent: number;
  subscriptions: boolean; extraServices: boolean; smsAlerts: boolean; requestHelp: boolean; pilotFreePlans?: boolean } }
interface Ctx { me: Me | null; ready: boolean; config: AppConfig; refresh: () => Promise<void>; signOut: () => Promise<void> }
const AuthCtx = createContext<Ctx>(null as any);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState<AppConfig>({ appEnv: "demo", demoMode: false, features: { payments: true, discounts: true, markup: true, tripFee: 0, priceJumpPercent: 25, subscriptions: false, extraServices: false, smsAlerts: true, requestHelp: true, pilotFreePlans: true } });
  const refresh = async () => {
    const [m, c] = await Promise.all([api<{ user: Me | null }>("/me"), api("/config")]);
    setMe(m.user); setConfig(c); setReady(true);
    if (m.user) startLive(); else stopLive();
  };
  const signOut = async () => { await post("/auth/signout"); stopLive(); setMe(null); location.href = "/"; };
  useEffect(() => { refresh().catch(() => setReady(true)); }, []);
  return <AuthCtx.Provider value={{ me, ready, config, refresh, signOut }}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);
