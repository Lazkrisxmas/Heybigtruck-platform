/**
 * H19 FMCSA carrier lookup by USDOT number.
 * Live: FMCSA QCMobile API (free web key from https://mobile.fmcsa.dot.gov/QCDevsite) in FMCSA_WEBKEY.
 * Demo / no key: a made-up result marked source "demo", so staff can practice the check. Never treat a demo result as real.
 */
export interface FmcsaResult { source: "fmcsa" | "demo"; found: boolean; usdot: string; legal_name?: string; dba_name?: string; allowed_to_operate?: boolean;
  status?: string; out_of_service?: boolean; city?: string; state?: string; checked_at: string; error?: string }

export async function lookupUsdot(usdot: string, demoName = ""): Promise<FmcsaResult> {
  const checked_at = new Date().toISOString();
  const key = process.env.FMCSA_WEBKEY;
  if (!/^\d{1,8}$/.test(usdot)) return { source: key ? "fmcsa" : "demo", found: false, usdot, checked_at, error: "No USDOT number on file" };
  if (!key) {
    // Demo rule (documented in the test script): numbers ending in 0 come back "not allowed to operate".
    const ok = !usdot.endsWith("0");
    return { source: "demo", found: true, usdot, legal_name: demoName.toUpperCase(), allowed_to_operate: ok, status: ok ? "ACTIVE" : "NOT AUTHORIZED",
      out_of_service: !ok, city: "DALLAS", state: "TX", checked_at };
  }
  try {
    const r = await fetch(`https://mobile.fmcsa.dot.gov/qc/services/carriers/${usdot}?webKey=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(8000) });
    if (r.status === 404) return { source: "fmcsa", found: false, usdot, checked_at };
    if (!r.ok) return { source: "fmcsa", found: false, usdot, checked_at, error: `FMCSA answered ${r.status}` };
    const c = (await r.json())?.content?.carrier;
    if (!c) return { source: "fmcsa", found: false, usdot, checked_at };
    return { source: "fmcsa", found: true, usdot, legal_name: c.legalName, dba_name: c.dbaName ?? undefined, allowed_to_operate: c.allowedToOperate === "Y",
      status: c.statusCode, out_of_service: !!c.oosDate, city: c.phyCity, state: c.phyState, checked_at };
  } catch (e: any) {
    return { source: "fmcsa", found: false, usdot, checked_at, error: "FMCSA didn't answer. Try again later." };
  }
}
