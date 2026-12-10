import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, post, put, del, usd, when } from "../../api";
import { useApi } from "../../hooks";
import { useAuth } from "../../auth";
import { TRUCK_TYPES } from "../../../../shared/constants";
import { FAIR_PRICE, REMINDER_PRESETS, REPAIR_SPEND, SAFE_SPOT_GUIDE } from "../../../../shared/freeTier";
import { Action, Empty, ErrorBox, Loading, PhotoUpload, toast } from "../../components/ui";

/* D1-D6 free tier (approved 2026-12-06): free tools first, "Request help" switched on per metro at the launch gate. */

/** Big red button: real request when help is on; otherwise records demand and says "coming soon". */
export function HelpButton() {
  const { config } = useAuth();
  const [noted, setNoted] = useState(false);
  if (config.features.requestHelp) return <Link to="/request" className="btn btn-primary btn-block btn-big" style={{ margin: ".75rem 0 1rem" }}>🚨 Request help now</Link>;
  return <div className="card stack" style={{ margin: ".75rem 0 1rem", borderColor: "var(--accent)", borderWidth: 2 }}>
    <Action className="btn btn-primary btn-block btn-big" run={async () => { await post("/customer/signals/help-tap", {}); setNoted(true); }}>🚨 Request help</Action>
    {noted ? <p className="small" style={{ margin: 0 }}><b>Coming soon to your area.</b> We noted that you needed help and will text you when booking opens. In danger now? Call 911.</p>
      : <p className="small muted" style={{ margin: 0 }}>Booking opens in Dallas–Fort Worth soon. Tap to tell us you need it; the free tools below work today.</p>}
  </div>;
}

export function FreeToolsSection() {
  return <>
    <h2>Free tools</h2>
    <div className="tiles">
      <Link className="tile" to="/trucks"><span className="ico">🚚</span>My trucks</Link>
      <Link className="tile" to="/tow-bill"><span className="ico">🧾</span>Tow bill check</Link>
      <Link className="tile" to="/fair-price"><span className="ico">⚖️</span>Fair price check</Link>
      <Link className="tile" to="/safe-spot"><span className="ico">🦺</span>Safe spot guide</Link>
    </div>
    <ProfileCard />
    <SurveyCard />
  </>;
}

/** D4: a few details, saved only with consent. */
function ProfileCard() {
  const { data, reload } = useApi<any>("/customer/profile");
  const [f, setF] = useState({ zip: "", language: "en", fleetSize: "1", repairSpend: "", consent: false });
  const [err, setErr] = useState<string | null>(null);
  if (!data || data.data_consent_at) return null;
  return <div className="card stack" style={{ marginTop: "1rem" }}>
    <h3 style={{ margin: 0 }}>Help us open booking near you</h3>
    <p className="small muted" style={{ margin: 0 }}>Four quick answers tell us where to open first and which shops to sign up.</p>
    <ErrorBox error={err} />
    <div className="row wrap" style={{ gap: ".6rem" }}>
      <div className="field grow"><label htmlFor="zip">ZIP code</label><input id="zip" inputMode="numeric" maxLength={5} value={f.zip} onChange={(e) => setF({ ...f, zip: e.target.value })} /></div>
      <div className="field grow"><label htmlFor="fleet">Trucks you run</label><input id="fleet" type="number" min={1} value={f.fleetSize} onChange={(e) => setF({ ...f, fleetSize: e.target.value })} /></div>
    </div>
    <div className="field"><label htmlFor="spend">Repairs and towing per year (about)</label>
      <select id="spend" value={f.repairSpend} onChange={(e) => setF({ ...f, repairSpend: e.target.value })}><option value="">Choose…</option>{REPAIR_SPEND.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
    <div className="field"><label>Language</label><div className="seg">
      <button type="button" className={f.language === "en" ? "on" : ""} onClick={() => setF({ ...f, language: "en" })}>English</button>
      <button type="button" className={f.language === "es" ? "on" : ""} onClick={() => setF({ ...f, language: "es" })}>Español</button></div></div>
    <label className="check small"><input type="checkbox" checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} />
      I agree HeyBigTruck can save these details and my trucks to plan service in my area. We never sell your data.</label>
    <Action className="btn btn-primary" run={async () => {
      try { setErr(null); await put("/customer/profile", { zip: f.zip, language: f.language, fleetSize: Number(f.fleetSize), repairSpend: f.repairSpend, consent: f.consent }); toast("Saved. Thank you."); reload(); }
      catch (e: any) { setErr(e.message); }
    }}>Save</Action>
  </div>;
}

/** D5: would they pay? Asked once, can be changed. */
function SurveyCard() {
  const { data, reload } = useApi<any>("/customer/profile");
  if (!data || data.survey) return null;
  const answer = async (a: string) => { await put("/customer/survey", { answer: a }); toast("Thanks. That helps a lot."); reload(); };
  return <div className="card stack" style={{ marginTop: "1rem" }}>
    <h3 style={{ margin: 0 }}>One question</h3>
    <p className="small" style={{ margin: 0 }}>Would you pay <b>$29 a month per truck</b> for: 10% off repairs and towing, a price locked before work starts (or we refund the difference), a $100 Safe Spot credit twice a year, and free tow bill checks?</p>
    <div className="row wrap">
      <Action className="btn btn-sm" run={() => answer("yes")}>Yes</Action>
      <Action className="btn btn-sm" run={() => answer("maybe")}>Maybe</Action>
      <Action className="btn btn-sm" run={() => answer("no")}>No</Action>
    </div>
  </div>;
}

/* ---------------- Truck File ---------------- */
const blankTruck = { nickname: "", truckType: TRUCK_TYPES[0] as string, year: "", make: "", model: "", vin: "", milesPerYear: "", photos: [] as number[] };
const truckPayload = (f: typeof blankTruck) => ({ nickname: f.nickname, truckType: f.truckType, year: f.year ? Number(f.year) : null, make: f.make, model: f.model,
  vin: f.vin, milesPerYear: f.milesPerYear ? Number(f.milesPerYear) : null, photoId: f.photos[0] ?? null });

function TruckForm({ initial, onSave, label }: { initial: typeof blankTruck; onSave: (f: typeof blankTruck) => Promise<void>; label: string }) {
  const [f, setF] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof blankTruck) => (e: any) => setF({ ...f, [k]: e.target.value });
  return <div className="card stack">
    <ErrorBox error={err} />
    <div className="field"><label htmlFor="tn">Name (optional)</label><input id="tn" placeholder="Unit 12, Blue Pete…" value={f.nickname} onChange={set("nickname")} /></div>
    <div className="field"><label htmlFor="tt">Type</label><select id="tt" value={f.truckType} onChange={set("truckType")}>{TRUCK_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
    <div className="row wrap" style={{ gap: ".6rem" }}>
      <div className="field grow"><label htmlFor="ty">Year</label><input id="ty" type="number" value={f.year} onChange={set("year")} /></div>
      <div className="field grow"><label htmlFor="tm">Make</label><input id="tm" value={f.make} onChange={set("make")} /></div>
      <div className="field grow"><label htmlFor="tmo">Model</label><input id="tmo" value={f.model} onChange={set("model")} /></div>
    </div>
    <div className="field"><label htmlFor="tv">VIN (optional)</label>
      <div className="row" style={{ gap: ".5rem" }}><input id="tv" maxLength={17} style={{ textTransform: "uppercase" }} value={f.vin} onChange={set("vin")} />
        <Action className="btn btn-sm" disabled={f.vin.trim().length !== 17} run={async () => {
          try { setErr(null); const v = await api<any>(`/customer/vin/${encodeURIComponent(f.vin.trim().toUpperCase())}`);
            setF({ ...f, vin: v.vin, year: f.year || (v.year ? String(v.year) : ""), make: f.make || v.make, model: f.model || v.model });
            toast(v.warning ? `Decoded, but check the VIN: ${v.warning}` : `Found: ${[v.year, v.make, v.model].filter(Boolean).join(" ")}`);
          } catch (e: any) { setErr(e.message); } }}>Look up</Action></div>
      <div className="tiny muted">17 characters, on the dash or door frame. "Look up" fills the year, make and model from the U.S. government (NHTSA) vehicle database.</div></div>
    <div className="field"><label htmlFor="tmi">Miles per year (about)</label><input id="tmi" type="number" value={f.milesPerYear} onChange={set("milesPerYear")} /></div>
    <div className="field"><label>Photo (optional)</label><PhotoUpload value={f.photos} max={1} onChange={(ids) => setF({ ...f, photos: ids })} /></div>
    <Action className="btn btn-primary" run={async () => { try { setErr(null); await onSave(f); } catch (e: any) { setErr(e.message); } }}>{label}</Action>
  </div>;
}

export function Trucks() {
  const { data, loading, reload } = useApi<any[]>("/customer/trucks");
  const [adding, setAdding] = useState(false);
  return <div className="page"><h1>My trucks</h1>
    <p className="muted">Your truck file: details, photos and service reminders in one place. Free.</p>
    {loading ? <Loading /> : !data?.length && !adding ? <Empty icon="🚚" title="No trucks yet">Add your first truck to get service reminders.</Empty>
      : <div className="list">{data?.map((t) => <Link key={t.id} to={`/trucks/${t.id}`} className="card link tight">
        <div className="row between"><span className="bold">{t.nickname || `${t.year ?? ""} ${t.make} ${t.model}`.trim() || t.truck_type}</span>
          {t.next_due && <span className="badge">Next: {new Date(t.next_due).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>}</div>
        <div className="small muted">{t.truck_type}{t.vin ? ` · VIN …${t.vin.slice(-6)}` : ""} · {t.open_reminders} reminder{t.open_reminders === 1 ? "" : "s"}</div></Link>)}</div>}
    <div style={{ marginTop: "1rem" }}>{adding
      ? <TruckForm initial={blankTruck} label="Save truck" onSave={async (f) => { await post("/customer/trucks", truckPayload(f)); toast("Truck added"); setAdding(false); reload(); }} />
      : <button className="btn btn-primary btn-block" onClick={() => setAdding(true)}>+ Add a truck</button>}</div>
  </div>;
}

export function TruckDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const { data: t, loading, error, reload } = useApi<any>(`/customer/trucks/${id}`);
  const [editing, setEditing] = useState(false);
  const [rem, setRem] = useState({ title: REMINDER_PRESETS[0] as string, dueOn: "" });
  if (loading) return <div className="page"><Loading /></div>;
  if (error || !t) return <div className="page"><ErrorBox error={error ?? "Not found"} /></div>;
  const title = t.nickname || `${t.year ?? ""} ${t.make} ${t.model}`.trim() || t.truck_type;
  return <div className="page"><Link to="/trucks" className="small">← My trucks</Link><h1>{title}</h1>
    {editing ? <TruckForm label="Save changes" initial={{ nickname: t.nickname, truckType: t.truck_type, year: t.year ?? "", make: t.make, model: t.model, vin: t.vin,
      milesPerYear: t.miles_per_year ?? "", photos: t.photo_id ? [t.photo_id] : [] }}
      onSave={async (f) => { await put(`/customer/trucks/${t.id}`, truckPayload(f)); toast("Saved"); setEditing(false); reload(); }} />
      : <div className="card stack">
        {t.photo_id && <img src={`/api/files/${t.photo_id}`} alt="" style={{ width: "100%", borderRadius: 10, maxHeight: 220, objectFit: "cover" }} />}
        <div className="small"><b>{t.truck_type}</b>{t.vin && <> · VIN {t.vin}</>}{t.miles_per_year != null && <> · {t.miles_per_year.toLocaleString()} mi/yr</>}</div>
        {t.vin_decoded && <div className="small" style={{ background: "var(--bg)", borderRadius: 8, padding: ".5rem .65rem" }}>
          <div className="bold">From the VIN (NHTSA)</div>
          {[["Model", [t.vin_decoded.year, t.vin_decoded.make, t.vin_decoded.model, t.vin_decoded.series].filter(Boolean).join(" ")], ["Body", t.vin_decoded.bodyClass],
            ["Weight class", t.vin_decoded.gvwr], ["Engine", [t.vin_decoded.engine, t.vin_decoded.fuel].filter(Boolean).join(" · ")]]
            .filter(([, v]) => v).map(([k, v]) => <div key={k}><span className="muted">{k}:</span> {v}</div>)}
          {t.vin_decoded.warning && <div className="tiny" style={{ color: "var(--warn)" }}>⚠️ {t.vin_decoded.warning}</div>}</div>}
        <div className="row"><button className="btn btn-sm" onClick={() => setEditing(true)}>Edit</button>
          {t.vin && !t.vin_decoded && <Action className="btn btn-sm" run={async () => { await post(`/customer/trucks/${t.id}/decode-vin`); toast("VIN decoded"); reload(); }}>Decode VIN</Action>}
          <Action className="btn btn-sm" confirm="Delete this truck and its reminders?" run={async () => { await del(`/customer/trucks/${t.id}`); nav("/trucks"); }}>Delete</Action></div>
      </div>}
    <Recalls truck={t} />
    <h2>Service reminders</h2>
    {!t.reminders.length ? <p className="small muted">No reminders yet.</p> : <div className="list">{t.reminders.map((r: any) => <div key={r.id} className="card tight row between">
      <div><div className="bold" style={r.done_at ? { textDecoration: "line-through", color: "var(--muted)" } : {}}>{r.title}</div>
        <div className="small muted">Due {new Date(r.due_on).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })}</div></div>
      {!r.done_at && <Action className="btn btn-sm" run={async () => { await post(`/customer/trucks/${t.id}/reminders/${r.id}/done`); reload(); }}>Done</Action>}</div>)}</div>}
    <div className="card stack" style={{ marginTop: ".75rem" }}>
      <div className="field"><label htmlFor="rt">Add a reminder</label><select id="rt" value={rem.title} onChange={(e) => setRem({ ...rem, title: e.target.value })}>{REMINDER_PRESETS.map((p) => <option key={p}>{p}</option>)}</select></div>
      <div className="field"><label htmlFor="rd">Due date</label><input id="rd" type="date" value={rem.dueOn} onChange={(e) => setRem({ ...rem, dueOn: e.target.value })} /></div>
      <Action className="btn" run={async () => { try { await post(`/customer/trucks/${t.id}/reminders`, rem); setRem({ ...rem, dueOn: "" }); reload(); } catch (e: any) { toast(e.message); } }}>Add reminder</Action>
    </div>
  </div>;
}

/* ---------------- Tow Bill Check ---------------- */
const VERDICT: Record<string, [string, string]> = { looks_fair: ["Looks fair", "var(--good)"], ask_questions: ["Ask questions", "var(--warn)"], looks_high: ["Looks high", "var(--bad)"] };
export function TowBillCheck() {
  const { data, reload } = useApi<any[]>("/customer/tow-bill-checks", ["tow_bill"]);
  const [f, setF] = useState({ amount: "", miles: "", city: "", notes: "", files: [] as number[] });
  const [err, setErr] = useState<string | null>(null);
  return <div className="page"><h1>Tow bill check</h1>
    <p className="muted">Got a tow bill that looks wrong? Send it. A HeyBigTruck person compares it to normal rates and Texas rules and answers you, free. This is not legal advice.</p>
    <div className="card stack"><ErrorBox error={err} />
      <div className="field"><label>Photo or PDF of the bill</label><PhotoUpload value={f.files} max={1} accept="image/*,application/pdf" onChange={(ids) => setF({ ...f, files: ids })} /></div>
      <div className="row wrap" style={{ gap: ".6rem" }}>
        <div className="field grow"><label htmlFor="ba">Bill total ($)</label><input id="ba" type="number" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></div>
        <div className="field grow"><label htmlFor="bm">Miles towed</label><input id="bm" type="number" value={f.miles} onChange={(e) => setF({ ...f, miles: e.target.value })} /></div></div>
      <div className="field"><label htmlFor="bc">City</label><input id="bc" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></div>
      <div className="field"><label htmlFor="bn">What happened? (optional)</label><textarea id="bn" rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
      <Action className="btn btn-primary" run={async () => {
        try { setErr(null); await post("/customer/tow-bill-checks", { fileId: f.files[0] ?? null, amount: Number(f.amount), miles: f.miles ? Number(f.miles) : null, city: f.city, notes: f.notes });
          toast("Sent. We'll answer here."); setF({ amount: "", miles: "", city: "", notes: "", files: [] }); reload(); } catch (e: any) { setErr(e.message); }
      }}>Send for a free check</Action>
    </div>
    {!!data?.length && <><h2>Your checks</h2><div className="list">{data.map((c) => <div key={c.id} className="card stack tight">
      <div className="row between"><span className="bold">{usd(c.amount_cents)}{c.miles != null ? ` · ${c.miles} mi` : ""}{c.city ? ` · ${c.city}` : ""}</span>
        {c.verdict ? <span className="badge" style={{ color: VERDICT[c.verdict][1] }}>{VERDICT[c.verdict][0]}</span> : <span className="badge">Waiting</span>}</div>
      {c.reply && <p className="small" style={{ margin: 0 }}>{c.reply}</p>}
      <div className="tiny muted">Sent {when(c.created_at)}</div></div>)}</div></>}
  </div>;
}

/* ---------------- Fair Price check ---------------- */
export function FairPrice() {
  const [sel, setSel] = useState(FAIR_PRICE[0].id);
  const [quote, setQuote] = useState("");
  const g = FAIR_PRICE.find((x) => x.id === sel)!;
  const n = Number(quote);
  const verdict = !quote || !n ? null : n < g.low * 0.8 ? ["Lower than usual: ask what's not included.", "var(--warn)"] : n <= g.high ? ["Inside the usual range.", "var(--good)"]
    : n <= g.high * 1.3 ? ["Above the usual range: ask why before you agree.", "var(--warn)"] : ["Well above the usual range: get a second price.", "var(--bad)"];
  return <div className="page"><h1>Fair price check</h1>
    <p className="muted">Know the usual price before anyone rolls. Pick the job and type the price you were quoted.</p>
    <div className="card stack">
      <div className="field"><label htmlFor="job">Job</label><select id="job" value={sel} onChange={(e) => setSel(e.target.value)}>{FAIR_PRICE.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></div>
      <div className="bold" style={{ fontSize: "1.4rem" }}>${g.low.toLocaleString()}–${g.high.toLocaleString()} <span className="small muted">{g.unit}</span></div>
      <p className="small" style={{ margin: 0 }}>{g.includes}</p>
      <div className="field"><label htmlFor="q">Price you were quoted ($)</label><input id="q" type="number" inputMode="decimal" value={quote} onChange={(e) => setQuote(e.target.value)} /></div>
      {verdict && <p className="bold" style={{ color: verdict[1], margin: 0 }}>{verdict[0]}</p>}
      <div><div className="small bold">Ask before you agree:</div><ul className="small" style={{ margin: ".25rem 0 0", paddingLeft: "1.2rem" }}>{g.ask.map((a) => <li key={a}>{a}</li>)}</ul></div>
    </div>
    <p className="tiny muted" style={{ marginTop: ".75rem" }}>Early estimates from public price research, not a quote. We update them every month from real Dallas–Fort Worth jobs.</p>
    <Link to="/tow-bill" className="btn btn-block" style={{ marginTop: ".5rem" }}>Already paid? Send the bill for a free check</Link>
  </div>;
}

/* ---------------- Safe Spot guide ---------------- */
export function SafeSpot() {
  return <div className="page"><h1>Broke down? Get safe first</h1>
    <p className="muted">Four steps. Read them now so you know them on the shoulder.</p>
    <div className="stack">{SAFE_SPOT_GUIDE.map((s) => <div key={s.title} className="card"><h3>{s.title}</h3>
      <ul className="small" style={{ margin: ".25rem 0 0", paddingLeft: "1.2rem" }}>{s.steps.map((x) => <li key={x} style={{ marginBottom: ".3rem" }}>{x}</li>)}</ul></div>)}</div>
    <p className="small bold" style={{ marginTop: "1rem" }}>Fire, smoke, fuel leak or someone hurt? Call 911 first.</p>
    <p className="tiny muted">Spanish version coming after professional translation.</p>
  </div>;
}


/** Batch 2 (Z2): recalls for this year/make/model from NHTSA. "May apply": only the maker or NHTSA can confirm one is open on this exact truck. */
function Recalls({ truck }: { truck: any }) {
  const [state, setState] = useState<{ loading?: boolean; err?: string; data?: any }>({});
  const ready = truck.year && truck.make && truck.model;
  return <div className="card stack" style={{ marginTop: ".75rem" }}>
    <div className="row between"><h3 style={{ margin: 0 }}>Safety recalls</h3>
      {ready && <button className="btn btn-sm" disabled={state.loading} onClick={async () => {
        setState({ loading: true });
        try { setState({ data: await api(`/customer/trucks/${truck.id}/recalls`) }); } catch (e: any) { setState({ err: e.message }); }
      }}>{state.loading ? "Checking…" : state.data ? "Check again" : "Check recalls"}</button>}</div>
    {!ready && <div className="small muted">Add the year, make and model (or decode the VIN) to check recalls.</div>}
    {state.err && <div className="alert warn small">{state.err}</div>}
    {state.data && (!state.data.recalls.length
      ? <div className="alert ok small">No recalls found for the {state.data.year} {state.data.make} {state.data.model}.</div>
      : <>
        <div className="small"><b>{state.data.recalls.length}</b> recall{state.data.recalls.length === 1 ? "" : "s"} for the {state.data.year} {state.data.make} {state.data.model} <b>may apply</b> to this truck.</div>
        <div className="list">{state.data.recalls.map((r: any) => <details key={r.campaign} className="card tight">
          <summary className="small"><b>{r.component || "Recall"}</b> · {r.campaign}{r.parkIt ? <span className="badge bad" style={{ marginLeft: ".4rem" }}>Park it</span> : null}</summary>
          <div className="small" style={{ marginTop: ".4rem" }}>{r.summary}</div>
          {r.consequence && <div className="small" style={{ marginTop: ".3rem" }}><b>Risk:</b> {r.consequence}</div>}
          {r.remedy && <div className="small" style={{ marginTop: ".3rem" }}><b>Fix:</b> {r.remedy}</div>}
        </details>)}</div>
      </>)}
    <div className="tiny muted">Source: NHTSA (U.S. Department of Transportation). Recalls are listed by year, make and model, so not every one applies to every truck. To confirm a recall is open on your truck, check the VIN at nhtsa.gov/recalls or ask a dealer. Recall repairs are usually free at an authorized dealer.</div>
  </div>;
}
