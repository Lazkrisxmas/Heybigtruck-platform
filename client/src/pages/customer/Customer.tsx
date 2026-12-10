import { Fragment, useMemo, useState } from "react";
import { useLive } from "../../live";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { post, del, ago, usd, when } from "../../api";
import { useApi, useLocation } from "../../hooks";
import { useAuth } from "../../auth";
import { FreeToolsSection, HelpButton } from "./FreeTools";
import { BRANDS, INTAKE_QUESTIONS, INTAKE_SYMPTOMS, LIVE_SERVICES, TRUCK_TYPES } from "../../../../shared/constants";
import {
  Action, Chat, Countdown, directionsUrl, Empty, ErrorBox, Loading, MapView, PhotoUpload, PinPicker,
  serviceLabel, SERVICE_ICON, StarInput, Stars, StatusBadge, Timeline, toast, CallButton, PriceBreakdown, PaidInAppNote, TrustBadge, TrustPanel,
} from "../../components/ui";

/* ------------------------------ Home ------------------------------ */
export function CustomerHome() {
  const { me } = useAuth();
  const { data } = useApi<any[]>("/customer/requests", ["request"]);
  const active = data?.filter((r) => ["open", "accepted", "on_the_way", "in_progress"].includes(r.status)) ?? [];
  return <div className="page">
    <h1>Hi {me?.name.split(" ")[0]} 👋</h1>
    <p className="muted">What does your truck need?</p>
    <HelpButton />
    <div className="tiles">{LIVE_SERVICES.map((s) => <Link key={s.id} className="tile" to={`/search?service=${s.id}`}><span className="ico">{SERVICE_ICON[s.id]}</span>{s.label}</Link>)}</div>
    {active.length > 0 && <><h2>Active requests</h2><div className="list">{active.map((r) => <RequestRow key={r.id} r={r} />)}</div></>}
    <MyProviders />
    <FreeToolsSection />
  </div>;
}

/** F8: providers you saved or used before, one tap to book again. */
function MyProviders() {
  const { data, reload } = useApi<any[]>("/customer/providers", ["request"]);
  if (!data?.length) return null;
  return <><h2>Book again</h2><div className="list">{data.map((p) => <div key={p.id} className="card tight row between">
    <div><div className="bold">{p.favorite ? "❤️ " : ""}<Link to={`/providers/${p.id}`}>{p.name}</Link></div>
      <div className="small muted">{p.business_type} · {p.jobs_with_me} job{p.jobs_with_me === 1 ? "" : "s"} with you{p.last_job_at ? ` · last ${ago(p.last_job_at)}` : ""}</div>
      <div className="row wrap" style={{ gap: ".3rem", marginTop: ".2rem" }}><TrustBadge t={p.trust} /></div></div>
    <div className="stack" style={{ gap: ".3rem", alignItems: "flex-end" }}>
      {p.bookable && <Link className="btn btn-sm btn-primary" to={bookAgainUrl(p.id, p.last_service ?? p.categories[0], p.last_truck_type, p.last_truck_details)}>Book again</Link>}
      <Action className="btn-link small" run={async () => { p.favorite ? await del(`/customer/favorites/${p.id}`) : await post(`/customer/favorites/${p.id}`); reload(); }}>{p.favorite ? "Unsave" : "Save"}</Action>
    </div></div>)}</div></>;
}
const bookAgainUrl = (pid: number, service?: string, truckType?: string, truckDetails?: string) =>
  `/request?${new URLSearchParams({ provider: String(pid), service: service ?? "", ...(truckType ? { truckType } : {}), ...(truckDetails ? { truckDetails } : {}) })}`;

function RequestRow({ r }: { r: any }) {
  return <Link to={`/requests/${r.id}`} className="card link tight">
    <div className="row between"><span className="bold">{SERVICE_ICON[r.service]} {serviceLabel(r.service)} · {r.truck_type}</span><StatusBadge status={r.status} /></div>
    <div className="small muted">{r.provider_name ? `With ${r.provider_name}` : r.mode === "direct" ? `Sent to ${r.target_provider_name}` : `${r.providers_alerted} providers alerted`} · {ago(r.created_at)}
      {r.status === "open" && <> · <Countdown until={r.expires_at} /> left</>}</div>
  </Link>;
}

/* ------------------------------ Search (Agoda-style) ------------------------------ */
export function Search() {
  const [params, setParams] = useSearchParams();
  const { loc, ask, asking } = useLocation();
  const [view, setView] = useState<"list" | "map">("list");
  const service = params.get("service") ?? "";
  const [f, setF] = useState({ open247: false, mobile: false, verified: false, minRating: 0, maxMiles: 50, brand: "", sort: "recommended" });
  const qs = useMemo(() => {
    const p = new URLSearchParams({ lat: String(loc.lat), lng: String(loc.lng), maxMiles: String(f.maxMiles), sort: f.sort });
    if (service) p.set("service", service);
    if (f.open247) p.set("open247", "1"); if (f.mobile) p.set("mobile", "1"); if (f.verified) p.set("verified", "1");
    if (f.minRating) p.set("minRating", String(f.minRating)); if (f.brand) p.set("brand", f.brand);
    return p.toString();
  }, [loc, service, f]);
  const { data, error, loading, reload } = useApi<any[]>(`/public/providers?${qs}`);
  const nav = useNavigate();
  return <div className="page">
    <div className="row between"><h1>Find a provider</h1><button className="btn-sm" onClick={ask}>{asking ? "Locating…" : "📍 Use my location"}</button></div>
    <p className="small muted">Near: {loc.label}</p>
    <div className="chips" style={{ marginBottom: ".6rem" }}>
      <button className={`chip ${!service ? "on" : ""}`} onClick={() => setParams({})}>All</button>
      {LIVE_SERVICES.map((s) => <button key={s.id} className={`chip ${service === s.id ? "on" : ""}`} onClick={() => setParams({ service: s.id })}>{SERVICE_ICON[s.id]} {s.label}</button>)}
    </div>
    <div className="chips" style={{ marginBottom: ".6rem" }}>
      <button className={`chip ${f.open247 ? "on" : ""}`} onClick={() => setF({ ...f, open247: !f.open247 })}>Open 24/7</button>
      <button className={`chip ${f.mobile ? "on" : ""}`} onClick={() => setF({ ...f, mobile: !f.mobile })}>Comes to you</button>
      <button className={`chip ${f.verified ? "on" : ""}`} onClick={() => setF({ ...f, verified: !f.verified })}>Verified only</button>
      <button className={`chip ${f.minRating ? "on" : ""}`} onClick={() => setF({ ...f, minRating: f.minRating ? 0 : 4 })}>4★ and up</button>
      <select aria-label="Distance" className="chip" style={{ width: "auto" }} value={f.maxMiles} onChange={(e) => setF({ ...f, maxMiles: Number(e.target.value) })}>
        {[10, 25, 50, 100, 200].map((m) => <option key={m} value={m}>Within {m} mi</option>)}</select>
      <select aria-label="Truck brand" className="chip" style={{ width: "auto" }} value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })}>
        <option value="">Any brand</option>{BRANDS.map((b) => <option key={b}>{b}</option>)}</select>
    </div>
    <div className="row between" style={{ marginBottom: ".6rem" }}>
      <select aria-label="Sort" style={{ width: "auto" }} value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })}>
        <option value="recommended">Recommended</option><option value="nearest">Nearest</option><option value="rating">Top rated</option><option value="reply">Fastest reply</option></select>
      <div className="seg" style={{ width: 170 }}><button className={view === "list" ? "on" : ""} onClick={() => setView("list")}>List</button><button className={view === "map" ? "on" : ""} onClick={() => setView("map")}>Map</button></div>
    </div>
    <ErrorBox error={error} retry={reload} />
    {loading ? <Loading /> : !data?.length ? <Empty icon="🔍" title="No providers match">Try a wider distance or fewer filters.</Empty> :
      view === "map" ? <MapView tall pins={[{ lat: loc.lat, lng: loc.lng, label: "You", color: "#2F6BFF" },
        ...data.map((p) => ({ lat: p.lat, lng: p.lng, label: p.name, color: p.preferred ? "#2F6BFF" : "#F2A900", onClick: () => nav(`/providers/${p.id}`) }))]} />
      : <div className="list">{data.map((p) => <ProviderCard key={p.id} p={p} />)}</div>}
  </div>;
}

function ProviderCard({ p }: { p: any }) {
  return <Link to={`/providers/${p.id}`} className="card link tight">
    <div className="row" style={{ alignItems: "flex-start" }}>
      <div className="avatar">{p.name.split(" ").slice(0, 2).map((w: string) => w[0]).join("")}</div>
      <div className="grow">
        <div className="row between"><span className="bold">{p.name}</span><span className="small muted">{p.distance.toFixed(1)} mi</span></div>
        <div className="small muted">{p.business_type} · {p.city}, {p.state}</div>
        <div className="row wrap" style={{ marginTop: ".25rem", gap: ".35rem" }}>
          <Stars value={p.rating} count={p.review_count} />
          <TrustBadge t={p.trust} />
          {p.verified_trucks > 0 && <span className="badge verified">🚛 {p.verified_trucks} verified truck{p.verified_trucks > 1 ? "s" : ""}</span>}
          {p.discount && <span className="badge deal">🏷️ {p.discount}</span>}
          {p.preferred && <span className="badge preferred">★ Preferred</span>}
          {p.verified && <span className="badge verified">✓ Docs verified</span>}
          {p.open_24_7 && <span className="badge">24/7</span>}
          {p.mobile_service && <span className="badge">Comes to you</span>}
        </div>
        <div className="tiny muted" style={{ marginTop: ".2rem" }}>{p.jobs_completed} job{p.jobs_completed === 1 ? "" : "s"} done{p.avg_reply_minutes ? ` · replies in ~${p.avg_reply_minutes} min` : ""}</div>
      </div>
    </div>
  </Link>;
}

/* ------------------------------ Provider profile ------------------------------ */
export function ProviderProfile() {
  const { id } = useParams();
  const { data: p, error, loading } = useApi<any>(`/public/providers/${id}`);
  if (loading) return <div className="page"><Loading /></div>;
  if (error || !p) return <div className="page"><ErrorBox error={error ?? "Not found"} /></div>;
  const bars: [string, number][] = [["Speed", p.speed], ["Price", p.price], ["Quality", p.quality], ["Communication", p.communication]];
  return <div className="page">
    {p.photos?.[0] ? <img className="hero-photo" src={p.photos[0]} alt={p.name} /> : <div className="hero-photo" />}
    <div className="row between" style={{ marginTop: ".75rem", alignItems: "flex-start" }}>
      <div><h1>{p.name}</h1><div className="muted small">{p.business_type} · {p.city}, {p.state} · {p.years_in_business} years in business</div></div>
    </div>
    <div className="row wrap" style={{ margin: ".5rem 0" }}>
      <Stars value={p.rating} count={p.review_count} />
      {p.discount && <span className="badge deal">🏷️ {p.discount} when booked in the app</span>}
      {p.preferred && <span className="badge preferred">★ HeyBigTruck Preferred</span>}
      {p.verified && <span className="badge verified">✓ License & insurance verified</span>}
      <TrustBadge t={p.trust} />
    </div>
    <div className="kpis"><div className="kpi"><div className="v">{p.jobs_completed}</div><div className="l">Jobs done</div></div>
      <div className="kpi"><div className="v">{p.avg_reply_minutes ? `${p.avg_reply_minutes}m` : "—"}</div><div className="l">Avg reply</div></div>
      <div className="kpi"><div className="v">{p.radius_miles} mi</div><div className="l">Service area</div></div></div>
    <div className="stack" style={{ marginTop: "1rem" }}>
      <Link className="btn btn-primary btn-big btn-block" to={`/request?provider=${p.id}&service=${p.categories[0] ?? ""}`}>Request this provider</Link>
    </div>
    <h2>Verified trucks & equipment</h2>
    {!p.assets?.length ? <p className="small muted">No trucks or equipment checked by HeyBigTruck yet. Photos on this page that aren't listed here were not verified.</p>
      : <div className="list">{p.assets.map((a: any) => <div key={a.id} className="card tight">
        <div className="row between"><span className="bold">{a.kind === "truck" ? "🚛" : a.kind === "equipment" ? "🧰" : "🛠️"} {a.title}</span><span className="badge verified">✓ Checked {when(a.verified_at)}</span></div>
        <div className="small muted">{[a.year, a.make, a.model].filter(Boolean).join(" ")}{a.services?.length ? ` · ${a.services.map(serviceLabel).join(", ")}` : ""}</div>
        {a.photo_ids?.length > 0 && <div className="photo-row" style={{ marginTop: ".4rem" }}>{a.photo_ids.slice(0, 4).map((f: number) => <img key={f} src={`/api/files/${f}`} alt={`${a.title} photo taken live in the app`} />)}</div>}
      </div>)}</div>}
    <p className="tiny muted">Verified means HeyBigTruck staff checked live photos taken in the app (with a one-time code, time and GPS), the plate and VIN, and a roadworthiness checklist. Items are re-checked every 6 months.</p>
    <div style={{ marginTop: ".75rem" }}><TrustPanel t={p.trust} /></div>
    <h2>About</h2><p>{p.about}</p>
    <div className="card stack">
      <div><span className="bold small">Services: </span>{p.categories.map(serviceLabel).join(", ")}</div>
      <div><span className="bold small">Hours: </span>{p.open_24_7 ? "Open 24/7" : p.hours}{p.mobile_service ? " · Comes to you" : ""}</div>
      {p.brands.length > 0 && <div><span className="bold small">Brands: </span>{p.brands.join(", ")}</div>}
      {p.rate_guide && <div><span className="bold small">Rate guide: </span>{p.rate_guide} <span className="tiny muted">(plus HeyBigTruck platform service fee; you see the full total before you pay)</span></div>}
    </div>
    <h2>Location</h2>
    <MapView pins={[{ lat: p.lat, lng: p.lng, label: p.name, radiusMiles: p.radius_miles }]} />
    <h2>Reviews</h2>
    {p.review_count > 0 && <div className="card score-bars" style={{ marginBottom: ".75rem" }}>
      {bars.map(([l, v]) => <Fragment key={l}><span>{l}</span><div className="bar"><span style={{ width: `${(v / 5) * 100}%` }} /></div><span className="bold">{v.toFixed(1)}</span></Fragment>)}
    </div>}
    {!p.reviews.length ? <Empty icon="⭐" title="No reviews yet" /> : <div className="list">{p.reviews.map((r: any) => <div key={r.id} className="card tight">
      <div className="row between"><Stars value={(r.speed + r.price + r.quality + r.communication) / 4} /><span className="tiny muted">{when(r.created_at)}</span></div>
      {r.truck_condition && <div className="tiny muted">Truck condition {r.truck_condition}/5 · Honesty {r.honesty}/5</div>}
      <p style={{ margin: ".3rem 0" }}>{r.body}</p><div className="tiny muted">{r.customer_first_name} · {serviceLabel(r.service)}</div>
      {r.reply && <div className="small" style={{ marginTop: ".4rem", paddingLeft: ".6rem", borderLeft: "3px solid var(--line)" }}><b>Reply from {p.name}:</b> {r.reply}</div>}</div>)}</div>}
  </div>;
}

/* ------------------------------ New request ------------------------------ */
export function NewRequest() {
  const [params] = useSearchParams();
  const providerId = params.get("provider") ? Number(params.get("provider")) : undefined;
  const { data: provider } = useApi<any>(providerId ? `/public/providers/${providerId}` : null);
  const { loc, ask, asking } = useLocation();
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const here = pin ?? { lat: loc.lat, lng: loc.lng };
  const [f, setF] = useState({ service: params.get("service") || "repair", truckType: (params.get("truckType") || TRUCK_TYPES[0]) as string, truckDetails: params.get("truckDetails") ?? "", description: "", urgency: "urgent", address: "", unitNumber: "" });
  const [truckId, setTruckId] = useState<number | null>(null);
  const { data: myTrucks } = useApi<any[]>("/customer/trucks");
  const [intake, setIntake] = useState<{ symptoms: string[]; canMove: boolean | null; loaded: boolean | null; safeSpot: boolean | null }>({ symptoms: [], canMove: null, loaded: null, safeSpot: null });
  const toggleSymptom = (x: string) => setIntake({ ...intake, symptoms: intake.symptoms.includes(x) ? intake.symptoms.filter((y) => y !== x) : [...intake.symptoms, x] });
  const [photos, setPhotos] = useState<number[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const set = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });
  return <div className="page">
    <h1>{provider ? `Request ${provider.name}` : "Request help"}</h1>
    <p className="muted small">{provider ? "This goes to this provider only. If they don't accept in time, you can send it to everyone nearby." : "Nearby providers get an alert. The first one to accept takes the job."}</p>
    <ErrorBox error={err} />
    <form onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      try {
        // Phone GPS (if allowed) goes along so a pin far from the phone can be flagged. It is never shown to providers.
        const device = loc.gps ? { deviceLat: loc.lat, deviceLng: loc.lng } : {};
        const symptoms = intake.symptoms.filter((x) => INTAKE_SYMPTOMS[f.service]?.includes(x));
        const r = await post("/customer/requests", { ...f, mode: providerId ? "direct" : "quick", providerId, lat: here.lat, lng: here.lng, photos, intake: { ...intake, symptoms }, customerTruckId: truckId, ...device });
        toast(r.providersAlerted ? `Sent! ${r.providersAlerted} provider${r.providersAlerted === 1 ? "" : "s"} alerted.` : "Sent. No providers cover this spot yet — we'll keep looking.");
        nav(`/requests/${r.id}`);
      } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
    }}>
      <div className="field"><label>How urgent?</label><div className="seg">
        <button type="button" className={f.urgency === "urgent" ? "on" : ""} onClick={() => setF({ ...f, urgency: "urgent" })}>🚨 Urgent (roadside)</button>
        <button type="button" className={f.urgency === "planned" ? "on" : ""} onClick={() => setF({ ...f, urgency: "planned" })}>📅 Planned</button></div>
        <div className="tiny muted" style={{ marginTop: ".25rem" }}>{f.urgency === "urgent" ? "Providers have 10 minutes to accept." : "Providers have 24 hours to accept."}</div></div>
      <div className="field"><label htmlFor="svc">Service</label><select id="svc" value={f.service} onChange={set("service")}>{LIVE_SERVICES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
      {!!myTrucks?.length && <div className="field"><label htmlFor="mt">Which truck? (from your Truck File)</label>
        <select id="mt" value={truckId ?? ""} onChange={(e) => {
          const t = myTrucks.find((x) => x.id === Number(e.target.value));
          setTruckId(t ? t.id : null);
          if (t) setF({ ...f, truckType: TRUCK_TYPES.includes(t.truck_type) ? t.truck_type : f.truckType, truckDetails: [t.year, t.make, t.model].filter(Boolean).join(" ") + (t.vin ? ` · VIN ${t.vin}` : ""),
            unitNumber: f.unitNumber || (t.nickname ?? "").slice(0, 20) });
        }}><option value="">Another truck</option>{myTrucks.map((t) => <option key={t.id} value={t.id}>{t.nickname || [t.year, t.make, t.model].filter(Boolean).join(" ") || t.truck_type}</option>)}</select></div>}
      <div className="field"><label htmlFor="un">Unit number (optional)</label><input id="un" placeholder="Fleet unit #, e.g. 214" value={f.unitNumber} onChange={set("unitNumber")} maxLength={20} />
        <div className="tiny muted" style={{ marginTop: ".25rem" }}>Shows on the receipt, so your office can match the bill to the truck.</div></div>
      <div className="field"><label htmlFor="tt">Truck type</label><select id="tt" value={f.truckType} onChange={set("truckType")}>{TRUCK_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
      <div className="field"><label htmlFor="td">Year, make, model (optional)</label><input id="td" placeholder="2019 Freightliner Cascadia" value={f.truckDetails} onChange={set("truckDetails")} maxLength={200} /></div>
      <div className="field"><label>What's happening? (tap all that fit)</label>
        <div className="chips" style={{ flexWrap: "wrap" }}>{(INTAKE_SYMPTOMS[f.service] ?? []).map((x) => <button type="button" key={x} className={`chip ${intake.symptoms.includes(x) ? "on" : ""}`} onClick={() => toggleSymptom(x)}>{x}</button>)}</div>
        <div className="tiny muted" style={{ marginTop: ".25rem" }}>This helps the provider bring the right parts and tools the first time.</div></div>
      {INTAKE_QUESTIONS.map((qq) => <div key={qq.id} className="field row between"><span className="small bold">{qq.label}</span>
        <div className="seg" style={{ width: 150 }}>{[true, false].map((v) => <button type="button" key={String(v)} className={intake[qq.id] === v ? "on" : ""} onClick={() => setIntake({ ...intake, [qq.id]: intake[qq.id] === v ? null : v })}>{v ? "Yes" : "No"}</button>)}</div></div>)}
      <div className="field"><label htmlFor="ds">What's wrong?</label><textarea id="ds" required minLength={5} maxLength={2000} placeholder="Blowout on steer tire, parked on the shoulder." value={f.description} onChange={set("description")} /></div>
      <div className="field"><label>Photos (optional)</label><PhotoUpload value={photos} onChange={setPhotos} /></div>
      <div className="field"><div className="row between"><label>Where is the truck?</label><button type="button" className="btn-sm" onClick={() => { setPin(null); ask(); }}>{asking ? "Locating…" : "📍 Use GPS"}</button></div>
        <PinPicker lat={here.lat} lng={here.lng} onChange={(lat, lng) => setPin({ lat, lng })} />
        <div className="tiny muted" style={{ marginTop: ".25rem" }}>Tap the map to move the pin. Your exact spot and phone are shared only with the provider who accepts.</div>
        <div className="tiny muted" style={{ marginTop: ".25rem" }}>📍 If you allow location, we also save where your phone is when you send this, to stop fake bookings. It's deleted after 90 days. You can say no and just use the pin. <a href="/policy/privacy" target="_blank">Privacy notice</a></div></div>
      <div className="field"><label htmlFor="ad">Landmark or address (optional)</label><input id="ad" placeholder="I-20 WB near exit 470, Pilot fuel island" value={f.address} onChange={set("address")} maxLength={200} /></div>
      <button className="btn-primary btn-block btn-big" disabled={busy}>{busy ? "Sending…" : provider ? "Send to this provider" : "Send to nearby providers"}</button>
    </form>
  </div>;
}

/* ------------------------------ My requests ------------------------------ */
export function MyRequests() {
  const { data, error, loading, reload } = useApi<any[]>("/customer/requests", ["request"]);
  const [tab, setTab] = useState<"active" | "history">("active");
  const isActive = (r: any) => ["open", "accepted", "on_the_way", "in_progress"].includes(r.status);
  const list = data?.filter((r) => tab === "active" ? isActive(r) : !isActive(r)) ?? [];
  return <div className="page">
    <h1>My requests</h1>
    <div className="seg" style={{ marginBottom: ".75rem" }}><button className={tab === "active" ? "on" : ""} onClick={() => setTab("active")}>Active</button><button className={tab === "history" ? "on" : ""} onClick={() => setTab("history")}>Job history</button></div>
    <ErrorBox error={error} retry={reload} />
    {loading ? <Loading /> : !list.length ? <Empty icon="🚚" title={tab === "active" ? "No active requests" : "No past jobs yet"}><Link to="/request">Request help</Link></Empty>
      : <div className="list">{list.map((r) => <RequestRow key={r.id} r={r} />)}</div>}
  </div>;
}

export function RequestDetail() {
  const { id } = useParams();
  const { config } = useAuth();
  const { data: r, error, loading, reload, setData } = useApi<any>(`/customer/requests/${id}`, ["request"]);
  const [rv, setRv] = useState({ speed: 0, price: 0, quality: 0, communication: 0, truck_condition: 0, honesty: 0, body: "" });
  const [mismatch, setMismatch] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reporting, setReporting] = useState(false);
  // F2: move the provider's pin as live updates arrive, without reloading the page.
  useLive(["track"], (d) => { if (String(d.requestId) === id) setData((cur: any) => cur && { ...cur, tracking: { lat: d.lat, lng: d.lng, eta_minutes: d.eta_minutes, at: new Date().toISOString() } }); });
  if (loading) return <div className="page"><Loading /></div>;
  if (error || !r) return <div className="page"><ErrorBox error={error ?? "Not found"} /></div>;
  const active = ["accepted", "on_the_way", "in_progress"].includes(r.status);
  return <div className="page">
    <Link to="/requests" className="small">← My requests</Link>
    <div className="row between" style={{ marginTop: ".5rem" }}><h1>{SERVICE_ICON[r.service]} {serviceLabel(r.service)}</h1><StatusBadge status={r.status} /></div>
    <div className="muted small">{r.truck_type}{r.truck_details ? ` · ${r.truck_details}` : ""} · {r.urgency === "urgent" ? "Urgent" : "Planned"} · {when(r.created_at)}</div>
    <p>{r.description}</p>

    {r.status === "open" && <div className="alert info">
      {r.mode === "direct" ? <>Waiting for <b>{r.target_provider?.name}</b> to accept. </> : <>{r.providers_alerted} provider{r.providers_alerted === 1 ? "" : "s"} alerted. </>}
      Time left: <Countdown until={r.expires_at} onEnd={reload} />
      {r.mode === "direct" && <div style={{ marginTop: ".5rem" }}><Action className="btn-sm btn-dark" run={async () => { await post(`/customer/requests/${r.id}/broadcast`); reload(); }}>Send to all nearby providers instead</Action></div>}
    </div>}
    {r.status === "expired" && <div className="alert warn">No one accepted in time.{" "}
      {r.mode === "direct" ? <Action className="btn-sm btn-dark" run={async () => { await post(`/customer/requests/${r.id}/broadcast`); reload(); }}>Send to all nearby providers</Action>
        : <Link to={`/request?service=${r.service}`}>Post a new request</Link>}</div>}

    {r.provider && <div className="card stack">
      <div className="row between"><div><div className="bold">{r.provider.name}</div><div className="small muted">{r.provider.business_type} · {r.provider.city}, {r.provider.state}</div></div>
        <Link to={`/providers/${r.provider.id}`} className="small">Profile</Link></div>
      <div className="row wrap" style={{ gap: ".3rem" }}><TrustBadge t={r.provider.trust} /></div>
      {active && <CallButton phone={r.provider.phone} />}
      {r.tracking ? <>
        <div className="alert info" style={{ margin: 0 }}>🚚 <b>{r.provider.name}</b> is on the way · about <b>{r.tracking.eta_minutes} min</b> · updated {ago(r.tracking.at)}</div>
        <MapView pins={[{ lat: r.lat, lng: r.lng, label: "Your truck", color: "#2F6BFF" }, { lat: r.tracking.lat, lng: r.tracking.lng, label: `${r.provider.name} (live)` }]} />
      </> : <>
        {r.status === "on_the_way" && <div className="small muted">On the way. The live location shows here when the provider shares it.</div>}
        <MapView pins={[{ lat: r.lat, lng: r.lng, label: "Your truck", color: "#2F6BFF" }, { lat: r.provider.lat, lng: r.provider.lng, label: `${r.provider.name} (base)` }]} />
      </>}
    </div>}

    {r.prep_items?.length > 0 && <div className="card" style={{ marginTop: "1rem" }}><h3>🧰 Bringing to your truck</h3>
      <div className="chips" style={{ flexWrap: "wrap" }}>{r.prep_items.map((x: string) => <span key={x} className="chip on" style={{ cursor: "default" }}>{x}</span>)}</div>
      {r.prep_note && <p className="small" style={{ marginBottom: 0 }}>{r.prep_note}</p>}</div>}

    {r.arrived_at && <div className="card" style={{ marginTop: "1rem" }}><h3>📸 Arrival check</h3>
      <div className="row wrap" style={{ gap: ".75rem", alignItems: "flex-start" }}>
        <figure style={{ margin: 0 }}><img src={`/api/files/${r.arrival_photo}`} alt="Truck that arrived" style={{ width: 140, height: 105, objectFit: "cover", borderRadius: 8 }} /><figcaption className="tiny muted">Arrived {when(r.arrived_at)}</figcaption></figure>
        {r.arrival_asset ? <figure style={{ margin: 0 }}>{r.arrival_asset.photo_id ? <img src={`/api/files/${r.arrival_asset.photo_id}`} alt="Verified truck on the profile" style={{ width: 140, height: 105, objectFit: "cover", borderRadius: 8 }} /> : null}
          <figcaption className="tiny muted">Profile: {r.arrival_asset.title} {r.arrival_asset.status === "approved" ? "✓ verified" : ""}</figcaption></figure>
          : <div className="small muted" style={{ maxWidth: 140 }}>The provider didn't pick a verified truck for this job.</div>}
      </div>
      {r.arrival_far && <div className="alert warn small" style={{ marginTop: ".6rem" }}>📍 The provider tapped "Arrived" about <b>{Number(r.arrival_miles).toFixed(1)} miles</b> from your pin. If they aren't at your truck, tap "No" below or report a problem.</div>}
      {r.arrived_at && !r.arrival_gps && <div className="tiny muted" style={{ marginTop: ".4rem" }}>The provider's phone didn't share a location at arrival.</div>}
      {r.customer_match == null ? <div style={{ marginTop: ".6rem" }}><div className="bold small">Does the truck that came match the profile and look roadworthy?</div>
        {mismatch == null ? <div className="row" style={{ marginTop: ".4rem" }}>
          <Action className="btn-good" run={async () => { await post(`/customer/requests/${r.id}/arrival-check`, { match: true }); toast("Thanks!"); reload(); }}>Yes, it matches</Action>
          <button className="btn-bad" onClick={() => setMismatch("")}>No</button></div>
          : <div className="stack" style={{ marginTop: ".4rem" }}><textarea aria-label="What didn't match" placeholder="What was different? (older truck, damage, different company…)" value={mismatch} onChange={(e) => setMismatch(e.target.value)} maxLength={500} />
            <Action className="btn-bad" disabled={mismatch.trim().length < 3} run={async () => { await post(`/customer/requests/${r.id}/arrival-check`, { match: false, note: mismatch }); toast("Sent to HeyBigTruck for review"); reload(); }}>Send to HeyBigTruck</Action></div>}</div>
        : <div className={`alert ${r.customer_match ? "ok" : "warn"} small`} style={{ marginTop: ".6rem" }}>{r.customer_match ? "You confirmed the truck matches." : "You reported it didn't match. HeyBigTruck is reviewing."}</div>}
    </div>}

    {r.provider && (r.quote || active) && <div className="card" style={{ marginTop: "1rem" }}>
      <h3>Price & payment</h3>
      {r.payment ? <><div className="alert ok small">✅ Paid {usd(r.payment.total_cents)} in the app · {r.payment.card_brand} ····{r.payment.card_last4}{r.payment.simulated ? " (demo, no real charge)" : ""}</div>
          {r.quote && <PriceBreakdown b={r.quote} view="customer" />}
          <Link className="btn btn-sm" style={{ marginTop: ".5rem" }} to={`/requests/${r.id}/receipt`}>🧾 Receipt</Link></>
        : r.quote?.status === "sent" ? <>
          {r.quote.jump_percent >= (config.features.priceJumpPercent ?? 25) && <div className="alert warn small" role="alert">⚠️ This price is <b>{r.quote.jump_percent}% higher</b> than the first quote ({usd(r.first_quote_cents)}). You don't have to accept it: ask for a new quote, or report a problem if you feel pressured.</div>}
          <PriceBreakdown b={r.quote} view="customer" />
          {r.quote.note && <p className="small" style={{ marginTop: ".4rem" }}>Included: {r.quote.note}</p>}
          {config.features.payments ? <><Action className="btn-primary btn-block btn-big" confirm={`Pay ${usd(r.quote.total_cents)} now? (Demo: test card, no real charge)`} run={async () => {
            await post(`/customer/requests/${r.id}/quotes/${r.quote.id}/pay`, { expectedTotalCents: r.quote.total_cents }); toast("Paid. Thank you!"); reload();
          }}>Approve & pay {usd(r.quote.total_cents)}</Action>
            <SendToPayer requestId={r.id} quoteId={r.quote.id} /></>
            : <div className="alert info small">In-app payment is paused right now. This price stays on record here; settle it with the provider.</div>}
          <Action className="btn-link" run={async () => { await post(`/customer/requests/${r.id}/quotes/${r.quote.id}/decline`); toast("We asked the provider for a new quote"); reload(); }}>Ask for a new quote</Action>
        </> : <p className="small muted">The provider will send a price here. You approve and pay in the app.</p>}
      <PaidInAppNote />
    </div>}

    {r.status === "done" && !r.reviewed && <div className="card" style={{ marginTop: "1rem" }}>
      <h3>Rate {r.provider?.name}</h3>
      {([["truck_condition", "Truck condition (roadworthy, clean)"], ["honesty", "Honesty (price, photos, promises)"], ["speed", "Speed"], ["price", "Price"], ["quality", "Quality of work"], ["communication", "Communication"]] as const)
        .map(([k, label]) => <StarInput key={k} label={label} value={rv[k]} onChange={(n) => setRv({ ...rv, [k]: n })} />)}
      <div className="field"><textarea aria-label="Review" placeholder="How did it go? (optional)" value={rv.body} onChange={(e) => setRv({ ...rv, body: e.target.value })} maxLength={1500} /></div>
      <Action className="btn-primary btn-block" disabled={!rv.speed || !rv.price || !rv.quality || !rv.communication || !rv.truck_condition || !rv.honesty}
        run={async () => { await post(`/customer/requests/${r.id}/review`, rv); toast("Thanks for your review!"); reload(); }}>Post review</Action>
    </div>}
    {r.reviewed && <div className="alert ok" style={{ marginTop: "1rem" }}>Thanks — you reviewed this job.</div>}
    {r.status === "done" && r.provider && <div className="row wrap" style={{ marginTop: "1rem" }}>
      <Link className="btn btn-primary" to={bookAgainUrl(r.provider.id, r.service, r.truck_type, r.truck_details)}>🔁 Book {r.provider.name} again</Link>
      <Action className="btn" run={async () => { r.favorite ? await del(`/customer/favorites/${r.provider.id}`) : await post(`/customer/favorites/${r.provider.id}`); reload(); }}>{r.favorite ? "❤️ Saved" : "🤍 Save provider"}</Action></div>}

    {r.accepted_provider_id && <div style={{ marginTop: "1rem" }}><Chat requestId={r.id} canSend={!["cancelled", "expired"].includes(r.status)} /></div>}

    {r.accepted_provider_id && <div className="card" style={{ marginTop: "1rem" }}>
      {r.my_report ? <div className="small">🚩 You reported: <b>{r.my_report.detail}</b>. HeyBigTruck support is reviewing it.</div>
        : !reporting ? <button className="btn-link small" onClick={() => setReporting(true)}>🚩 Report a problem with this provider</button>
        : <ReportForm requestId={r.id} done={() => { setReporting(false); reload(); }} />}
    </div>}

    <h2>Timeline</h2><div className="card"><Timeline events={r.events} /></div>
    {cancelling && <CancelForm requestId={r.id} late={r.status === "on_the_way"} provider={r.provider?.name} done={() => { setCancelling(false); reload(); }} />}
    <div className="row" style={{ marginTop: "1rem" }}>
      <a className="btn" href={directionsUrl(r.lat, r.lng)} target="_blank" rel="noopener noreferrer">Open my pin in Maps</a>
      {["open", "accepted", "on_the_way"].includes(r.status) && !r.payment && !cancelling && (r.status === "on_the_way"
        ? <button className="btn-bad" onClick={() => setCancelling(true)}>Cancel request</button>
        : <Action className="btn-bad" confirm="Cancel this request?" run={async () => { await post(`/customer/requests/${r.id}/cancel`); reload(); }}>Cancel request</Action>)}
    </div>
  </div>;
}

const CANCEL_REASONS = ["Fixed it myself", "Found help another way", "Provider is taking too long", "Price too high", "Booked by mistake", "Other"];
/** S6: once the provider is driving over, cancelling asks why (fair to providers who spend fuel and time). */
function CancelForm({ requestId, late, provider, done }: { requestId: number; late: boolean; provider?: string; done: () => void }) {
  const { config } = useAuth();
  const [reason, setReason] = useState("");
  return <div className="card stack" style={{ marginTop: "1rem" }} role="dialog" aria-label="Cancel request">
    <h3 style={{ margin: 0 }}>Cancel this request?</h3>
    {late && <p className="small" style={{ margin: 0 }}>{provider ?? "The provider"} is already driving to you. Tell them why so they can plan.</p>}
    {late && config.features.tripFee > 0 && <div className="alert warn small" style={{ margin: 0 }}>A trip fee of {usd(config.features.tripFee)} applies when you cancel after the provider is on the way.</div>}
    <div className="chips" style={{ flexWrap: "wrap" }}>{CANCEL_REASONS.map((x) => <button key={x} type="button" className={`chip ${reason === x ? "on" : ""}`} onClick={() => setReason(x)}>{x}</button>)}</div>
    <div className="row"><Action className="btn-bad" disabled={late && !reason} run={async () => { await post(`/customer/requests/${requestId}/cancel`, reason ? { reason } : {}); toast("Request cancelled"); done(); }}>Cancel request</Action>
      <button className="btn" onClick={done}>Keep it</button></div>
  </div>;
}

const REPORT_TOPICS = ["Price raised after arrival", "Pressured to pay outside the app", "Didn't show up", "Different truck or company", "Safety concern", "Other"];
/** S7: the customer's side of reporting (providers already could report customers). Goes to a person at HeyBigTruck. */
function ReportForm({ requestId, done }: { requestId: number; done: () => void }) {
  const [topic, setTopic] = useState(""); const [details, setDetails] = useState("");
  return <div className="stack">
    <div className="bold small">What happened?</div>
    <div className="chips" style={{ flexWrap: "wrap" }}>{REPORT_TOPICS.map((x) => <button key={x} type="button" className={`chip ${topic === x ? "on" : ""}`} onClick={() => setTopic(x)}>{x}</button>)}</div>
    <textarea aria-label="Details" placeholder="Details (optional)" value={details} onChange={(e) => setDetails(e.target.value)} maxLength={800} />
    <div className="tiny muted">A person at HeyBigTruck reviews every report. Nothing happens to the provider automatically. If you're in danger, call 911.</div>
    <div className="row"><Action className="btn-dark" disabled={!topic} run={async () => { await post(`/customer/requests/${requestId}/report`, { topic, details }); toast("Sent to HeyBigTruck support"); done(); }}>Send report</Action>
      <button className="btn" onClick={done}>Close</button></div>
  </div>;
}

/* ------------------------------ F8 receipt ------------------------------ */
export function Receipt() {
  const { id } = useParams();
  const { data: r, error, loading } = useApi<any>(`/customer/requests/${id}/receipt`);
  if (loading) return <div className="page"><Loading /></div>;
  if (error || !r) return <div className="page"><ErrorBox error={error ?? "Not found"} /></div>;
  return <div className="page">
    <Link to={`/requests/${r.id}`} className="small hide-print">← Back to the job</Link>
    <div className="card" style={{ marginTop: ".5rem" }}>
      <div className="row between"><h1 style={{ margin: 0 }}>Receipt</h1><span className="small muted">{r.receipt_no}</span></div>
      <div className="small muted">Paid {when(r.payment.created_at)} · {r.payment.card_brand} ····{r.payment.card_last4}{r.payment.simulated ? " · DEMO, no real charge" : ""}</div>
      <hr className="divider" />
      <div className="small"><b>Billed to:</b> {r.customer_name}{r.customer_company ? `, ${r.customer_company}` : ""}</div>
      <div className="small"><b>Provider:</b> {r.provider_name} · {r.provider_city}, {r.provider_state}</div>
      <div className="small"><b>Job:</b> {serviceLabel(r.service)} · {r.truck_type}{r.truck_details ? ` · ${r.truck_details}` : ""} · request #{r.id}{r.completed_at ? ` · completed ${when(r.completed_at)}` : ""}</div>
      {r.unit_number && <div className="small"><b>Unit #:</b> {r.unit_number}</div>}
      {r.payment.paid_by_link && <div className="small"><b>Paid by:</b> {r.payment.payer_name || "dispatcher"} (pay link)</div>}
      {r.quote?.note && <div className="small"><b>Included:</b> {r.quote.note}</div>}
      <hr className="divider" />
      <PriceBreakdown b={r.quote} view="customer" />
      {r.first_quote_total_cents != null && r.first_quote_total_cents !== r.payment.total_cents && <div className="small" style={{ marginTop: ".4rem" }}>
        <b>First quote:</b> {usd(r.first_quote_total_cents)} · <b>Paid:</b> {usd(r.payment.total_cents)} ({r.payment.total_cents > r.first_quote_total_cents ? "+" : "−"}{usd(Math.abs(r.payment.total_cents - r.first_quote_total_cents))})</div>}
      <p className="tiny muted">Paid through HeyBigTruck. Keep this receipt for your records. Questions: contact HeyBigTruck support with the receipt number. See the <a href="/policy/disputes">dispute & refund policy</a>.</p>
      <button className="btn hide-print" onClick={() => window.print()}>Print or save as PDF</button>
    </div>
  </div>;
}

/** Batch 1: send the quote to whoever pays (dispatcher, fleet office, owner). They open a link and pay; no account needed. */
function SendToPayer({ requestId, quoteId }: { requestId: number; quoteId: number }) {
  const [open, setOpen] = useState(false);
  const { data: saved } = useApi<any>(open ? "/customer/pay-link-contact" : null);
  const [f, setF] = useState<{ payerName: string; payerContact: string } | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const v = f ?? { payerName: saved?.name ?? "", payerContact: saved?.contact ?? "" };
  if (!open) return <button className="btn btn-block" style={{ marginTop: ".5rem" }} onClick={() => setOpen(true)}>📨 Send to dispatcher to pay</button>;
  return <div className="card tight" style={{ marginTop: ".5rem" }}>
    <div className="bold small">Send this quote to whoever pays</div>
    <div className="tiny muted">They get a link to see the quote and pay. It works for 48 hours. A new quote cancels the link.</div>
    {link ? <div className="stack" style={{ marginTop: ".4rem" }}>
      <input readOnly value={link} aria-label="Pay link" onFocus={(e) => e.target.select()} />
      <div className="row wrap">
        <button className="btn-sm btn-primary" onClick={async () => { await navigator.clipboard?.writeText(link); toast("Link copied"); }}>Copy link</button>
        {"share" in navigator && <button className="btn-sm" onClick={() => (navigator as any).share({ title: "HeyBigTruck quote to pay", url: link }).catch(() => {})}>Share…</button>}
      </div>
      <div className="tiny muted">Text it to {v.payerName || "your dispatcher"}. Text messages from HeyBigTruck come later.</div>
    </div> : <>
      <div className="row wrap" style={{ marginTop: ".4rem" }}>
        <div className="field grow"><label htmlFor="pn">Name</label><input id="pn" value={v.payerName} maxLength={80} placeholder="Maria (dispatch)" onChange={(e) => setF({ ...v, payerName: e.target.value })} /></div>
        <div className="field grow"><label htmlFor="pc">Phone or email (for your records)</label><input id="pc" value={v.payerContact} maxLength={120} onChange={(e) => setF({ ...v, payerContact: e.target.value })} /></div>
      </div>
      <Action className="btn-primary btn-sm" disabled={v.payerName.trim().length < 2} run={async () => {
        const r = await post(`/customer/requests/${requestId}/quotes/${quoteId}/pay-link`, { ...v, remember: true });
        setLink(window.location.origin + r.url);
      }}>Create pay link</Action>
    </>}
  </div>;
}
