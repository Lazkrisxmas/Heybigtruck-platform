import { one, q } from "../db.ts";
import { HttpError } from "./http.ts";

/**
 * Batch 2 (Z1, Z2): public U.S. government vehicle data from NHTSA. No account, no key, no login, no personal data sent
 * (only a VIN, or a year/make/model). Answers are cached 30 days. The base URLs can be pointed at a test server.
 */
const VPIC = () => process.env.NHTSA_VPIC_URL ?? "https://vpic.nhtsa.dot.gov/api";
const RECALLS = () => process.env.NHTSA_API_URL ?? "https://api.nhtsa.gov";
const CACHE_DAYS = 30;
export const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;

async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = await one<{ value: T }>("SELECT value FROM public_data_cache WHERE key=$1 AND fetched_at > now() - make_interval(days => $2)", [key, CACHE_DAYS]);
  if (hit) return hit.value;
  const value = await load();
  await q(`INSERT INTO public_data_cache(key,value,fetched_at) VALUES ($1,$2,now()) ON CONFLICT (key) DO UPDATE SET value=$2, fetched_at=now()`, [key, JSON.stringify(value)]);
  return value;
}

async function getJson(url: string): Promise<any> {
  let r: Response;
  try { r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) }); }
  catch { throw new HttpError(503, "The government vehicle database isn't answering right now. Try again in a few minutes.", "nhtsa_down"); }
  if (!r.ok) throw new HttpError(503, "The government vehicle database isn't answering right now. Try again in a few minutes.", "nhtsa_down");
  return r.json();
}

export interface VinInfo { vin: string; year: number | null; make: string; model: string; series: string; bodyClass: string; vehicleType: string;
  gvwr: string; engine: string; fuel: string; warning: string | null }

const clean = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const title = (s: string) => s ? s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : "";

/** Z1: decode a VIN (year, make, model, engine, GVWR class). */
export async function decodeVin(vin: string): Promise<VinInfo> {
  vin = vin.trim().toUpperCase();
  if (!VIN_RE.test(vin)) throw new HttpError(400, "A VIN has 17 letters and numbers (no I, O or Q).", "bad_vin");
  return cached(`vin:${vin}`, async () => {
    const j = await getJson(`${VPIC()}/vehicles/DecodeVinValues/${encodeURIComponent(vin)}?format=json`);
    const r = j?.Results?.[0] ?? {};
    const code = clean(r.ErrorCode);
    if (!clean(r.Make)) throw new HttpError(422, "We couldn't decode that VIN. Check it against the door frame or title.", "vin_unknown");
    const engine = [clean(r.EngineManufacturer), clean(r.EngineModel), r.DisplacementL ? `${Number(r.DisplacementL).toFixed(1)} L` : ""].filter(Boolean).join(" ");
    return {
      vin, year: Number(r.ModelYear) || null, make: title(clean(r.Make)), model: clean(r.Model), series: clean(r.Series), bodyClass: clean(r.BodyClass),
      vehicleType: clean(r.VehicleType), gvwr: clean(r.GVWR), engine, fuel: clean(r.FuelTypePrimary),
      // ErrorCode "0" means a clean decode; anything else: the check digit or some characters look wrong.
      warning: code && code !== "0" ? (clean(r.ErrorText).split(";")[0] || "Some characters may be wrong. Double-check the VIN.") : null,
    };
  });
}

export interface Recall { campaign: string; date: string; component: string; summary: string; consequence: string; remedy: string; parkIt: boolean }

/** Z2: recalls for a year/make/model. These MAY apply: only the manufacturer or NHTSA can say if one is open on a specific truck. */
export async function recallsFor(year: number, make: string, model: string): Promise<Recall[]> {
  const key = `recalls:${year}|${make.toLowerCase()}|${model.toLowerCase()}`;
  return cached(key, async () => {
    const u = `${RECALLS()}/recalls/recallsByVehicle?make=${encodeURIComponent(make)}&model=${encodeURIComponent(model)}&modelYear=${year}`;
    const j = await getJson(u);
    const rows: any[] = j?.results ?? j?.Results ?? [];
    return rows.slice(0, 50).map((x) => ({
      campaign: clean(x.NHTSACampaignNumber), date: clean(x.ReportReceivedDate), component: clean(x.Component),
      summary: clean(x.Summary), consequence: clean(x.Consequence ?? x.Conequence), remedy: clean(x.Remedy), parkIt: !!x.parkIt,
    }));
  });
}

/** Z3 without a key: the public FMCSA SAFER snapshot page for a USDOT number (no login). Staff open it from Verification. */
export const saferUrl = (usdot: string) =>
  `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=USDOT&query_string=${encodeURIComponent(usdot)}`;
