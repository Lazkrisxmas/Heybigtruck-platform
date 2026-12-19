import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, money, post, put, ago, usd, when } from "../../api";
import { useApi } from "../../hooks";
import { useAuth } from "../../auth";
import { useLive } from "../../live";
import { BRANDS, BUSINESS_TYPES, PREP_SUGGESTIONS, REQUIRED_SHOTS, ROADWORTHY_CHECKS, SERVICES, SHOT_LABEL, PILOT_BUSINESS_TYPES, POLICY_KINDS, requiredPolicies } from "../../../../shared/constants";
import {
  Action, Chat, Countdown, directionsUrl, Empty, ErrorBox, Loading, MapView, PhotoUpload, PinPicker,
  serviceLabel, SERVICE_ICON, Stars, StatusBadge, Timeline, toast, CallButton, PriceBreakdown, PaidInAppNote, CameraButton, IntakeView, TrustBadge, TrustPanel,
} from "../../components/ui";

const canAccept = (role?: string | null) => role === "owner" || role === "dispatcher";

function PendingBanner({ status }: { status?: string }) {
  if (status === "approved" || !status) return null;
  const text = status === "pending" ? "Your business is waiting for HeyBigTruck approval. Finish your profile and upload your license and insurance. You'll get alerts once approved."
    : status === "suspended" ? "Your business is suspended. Contact HeyBigTruck support." : "Your application was not approved. Contact HeyBigTruck support.";
  return <div className="alert warn">{text} <Link to="/business">Open profile</Link></div>;
}

/** Plays a short beep and vibrates on a new job alert (where the phone allows it). */
function useAlertSound() {
  useLive(["offer"], () => {
    try { navigator.vibrate?.([200, 100, 200]); } catch { /* not supported */ }
    try {
      const ctx = new AudioContext(); const o = ctx.createOscillator(); o.frequency.value = 880; o.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.25);
    } catch { /* blocked until user interacts */ }
    toast("🚨 New job request nearby");
  });
}

/* ------------------------------ Home ------------------------------ */
export function ProviderHome() {
  const { me, config } = useAuth();
  useAlertSound();
  const { data: biz } = useApi<any>("/provider/business", ["business"]);
  const { data: offers } = useApi<any>("/provider/offers", ["offer", "taken", "business"]);
  const { data: jobs } = useApi<any[]>("/provider/jobs", ["request"]);
  const active = jobs?.filter((j) => ["accepted", "on_the_way", "in_progress"].includes(j.status)) ?? [];
  const doneMonth = jobs?.filter((j) => j.status === "done" && Date.now() - new Date(j.accepted_at).getTime() < 30 * 864e5).length ?? 0;
  return <div className="page">
    <h1>{biz?.name ?? me?.company}</h1>
    <div className="row wrap small muted" style={{ marginBottom: ".75rem" }}>
      {config.features.subscriptions ? <><span className="badge dark">{biz?.plan_name} plan</span>{biz?.subscription === "trial" && biz?.trial_ends_at && <span className="badge warn">Free trial · ends {new Date(biz.trial_ends_at).toLocaleDateString()}</span>}</>
        : <span className="badge good">No monthly fee</span>}
      {biz?.badge && <span className="badge preferred">★ Preferred</span>}
    </div>
    <PendingBanner status={biz?.status} />
    {biz && !biz.trust?.parts?.verified_assets && <div className="alert info">🚛 Get the <b>Verified truck</b> badge: take live photos of each truck and piece of equipment in the app. Customers pick verified providers first. <Link to="/fleet">Verify my trucks</Link></div>}
    <div className="kpis">
      <div className="kpi"><div className="v">{offers?.offers?.length ?? 0}</div><div className="l">New requests</div></div>
      <div className="kpi"><div className="v">{active.length}</div><div className="l">Active jobs</div></div>
      <div className="kpi"><div className="v">{doneMonth}</div><div className="l">Done (30d)</div></div>
      <div className="kpi"><div className="v">{biz?.rating ? biz.rating.toFixed(1) : "—"}</div><div className="l">Rating</div></div>
      <div className="kpi"><div className="v">{biz?.trust?.score ?? "—"}</div><div className="l">Trust score</div></div>
    </div>
    <h2>New requests</h2>
    <OfferList limit={3} />
    {active.length > 0 && <><h2>Active jobs</h2><div className="list">{active.map((j) => <JobRow key={j.id} j={j} />)}</div></>}
  </div>;
}

/* ------------------------------ Grab-style request feed ------------------------------ */
function OfferList({ limit }: { limit?: number }) {
  const { me } = useAuth();
  const { data, error, loading, reload } = useApi<any>("/provider/offers", ["offer", "taken", "business"]);
  const [gone, setGone] = useState<Set<number>>(new Set());
  useLive(["taken"], (d) => setGone((s) => new Set(s).add(d.requestId)));
  if (loading) return <Loading rows={2} />;
  const list = (data?.offers ?? []).filter((o: any) => !gone.has(o.id) && new Date(o.expires_at) > new Date()).slice(0, limit);
  return <>
    <ErrorBox error={error} retry={reload} />
    {data?.status && data.status !== "approved" ? <Empty icon="⏳" title="Alerts start after approval" />
      : !list.length ? <Empty icon="📡" title="No open requests right now">You'll get an alert the moment a truck nearby needs you.</Empty>
      : <div className="list">{list.map((o: any) => <div key={o.id} className={`card tight offer ${o.urgency}`}>
        <div className="row between"><span className="bold">{SERVICE_ICON[o.service]} {serviceLabel(o.service)} · {o.truck_type}</span>
          {o.urgency === "urgent" ? <span className="badge urgent">URGENT</span> : <span className="badge">Planned</span>}</div>
        <div className="small" style={{ margin: ".25rem 0" }}>{o.description}</div>
        <IntakeView intake={o.intake} />
        {o.location_warning && <div className="small" style={{ color: "var(--bad)", fontWeight: 600 }}>⚠️ The pin is far from where the customer's phone is. Call before driving out.</div>}
        {o.discounts?.length > 0 && <div className="small good-text" style={{ margin: ".2rem 0" }}>🏷️ This job carries {o.discounts.map((d: any) => d.label).join(" + ")} (you fund it, taken off your payout)</div>}
        <div className="row between small muted"><span>{o.distance_miles.toFixed(1)} mi away · {o.truck_details || "details on accept"}{o.photo_count ? ` · ${o.photo_count} photo${o.photo_count > 1 ? "s" : ""}` : ""}{o.mode === "direct" ? " · Sent to you directly" : ""}</span>
          <span>⏱ <Countdown until={o.expires_at} onEnd={reload} /></span></div>
        <div className="row" style={{ marginTop: ".5rem" }}>
          {canAccept(me?.provider_role) ? <>
            <Action className="btn-good grow" run={async () => {
              try { await post(`/provider/offers/${o.id}/accept`); toast("Accepted! Customer details are now unlocked."); location.href = `/jobs/${o.id}`; }
              catch (e: any) { if (e.code === "taken") { setGone((s) => new Set(s).add(o.id)); } throw e; }
            }}>Accept</Action>
            <Action className="btn" run={async () => { await post(`/provider/offers/${o.id}/decline`); setGone((s) => new Set(s).add(o.id)); }}>Decline</Action>
          </> : <span className="small muted">Ask your dispatcher or owner to accept.</span>}
        </div>
      </div>)}</div>}
    {limit && list.length >= limit && <p className="center"><Link to="/requests">See all requests</Link></p>}
  </>;
}

export function ProviderRequests() {
  useAlertSound();
  return <div className="page"><h1>Requests</h1><p className="small muted">First to accept gets the job. Customer phone and exact location unlock after you accept.</p><OfferList /></div>;
}

/* ------------------------------ Jobs ------------------------------ */
function JobRow({ j }: { j: any }) {
  return <Link to={`/jobs/${j.id}`} className="card link tight">
    <div className="row between"><span className="bold">{SERVICE_ICON[j.service]} {serviceLabel(j.service)} · {j.customer_name}</span><StatusBadge status={j.status} /></div>
    <div className="small muted">{j.truck_type} · {j.address || "pin on map"} · accepted {ago(j.accepted_at)}
      {j.payout_cents != null ? <> · <span className="good-text bold">paid, you receive {usd(j.payout_cents)}</span>{j.commission_cents > 0 && <span className="tiny muted"> (after {usd(j.commission_cents)} HeyBigTruck commission)</span>}</> : j.quote_status === "sent" ? " · quote sent" : ""}</div>
  </Link>;
}

export function ProviderJobs() {
  const { data, error, loading, reload } = useApi<any[]>("/provider/jobs", ["request"]);
  const [tab, setTab] = useState<"active" | "done">("active");
  const list = data?.filter((j) => tab === "active" ? ["accepted", "on_the_way", "in_progress"].includes(j.status) : !["accepted", "on_the_way", "in_progress"].includes(j.status)) ?? [];
  return <div className="page">
    <h1>Jobs</h1>
    <div className="seg" style={{ marginBottom: ".75rem" }}><button className={tab === "active" ? "on" : ""} onClick={() => setTab("active")}>Active</button><button className={tab === "done" ? "on" : ""} onClick={() => setTab("done")}>History</button></div>
    <ErrorBox error={error} retry={reload} />
    {loading ? <Loading /> : !list.length ? <Empty icon="🧰" title={tab === "active" ? "No active jobs" : "No past jobs yet"} /> : <div className="list">{list.map((j) => <JobRow key={j.id} j={j} />)}</div>}
  </div>;
}

export function JobDetail() {
  const { id } = useParams();
  const { data: j, error, loading, reload } = useApi<any>(`/provider/jobs/${id}`, ["request", "review"]);
  const [reason, setReason] = useState("");
  const [showReport, setShowReport] = useState(false);
  const { config } = useAuth();
  if (loading) return <div className="page"><Loading /></div>;
  if (error || !j) return <div className="page"><ErrorBox error={error ?? "Not found"} /></div>;
  // Driving to the truck: "Arrived" goes through the arrival photo (F6) instead of a plain status button.
  const next: Record<string, [string, string][]> = { accepted: [["on_the_way", "I'm on the way"], ["in_progress", "Start work (truck is at my shop)"]], on_the_way: [], in_progress: [["done", "Mark job done"]] };
  const needsPay = config.features.payments;
  const active = ["accepted", "on_the_way", "in_progress"].includes(j.status);
  return <div className="page">
    <Link to="/jobs" className="small">← Jobs</Link>
    <div className="row between" style={{ marginTop: ".5rem" }}><h1>{SERVICE_ICON[j.service]} {serviceLabel(j.service)}</h1><StatusBadge status={j.status} /></div>
    <div className="small muted">{j.truck_type}{j.truck_details ? ` · ${j.truck_details}` : ""}{j.unit_number ? ` · Unit ${j.unit_number}` : ""}{j.vin ? ` · VIN ${j.vin}` : ""} · {j.urgency} · posted {when(j.created_at)}</div>
    <p>{j.description}</p>
    <IntakeView intake={j.intake} />
    {j.location_warning && <div className="alert warn small">⚠️ When this was posted, the pin was far from the customer's phone. Confirm the location by phone or chat.</div>}
    {j.photos?.length > 0 && <div className="photo-row" style={{ marginBottom: ".75rem" }}>{j.photos.map((p: number) => <a key={p} href={`/api/files/${p}`} target="_blank"><img src={`/api/files/${p}`} alt="Truck photo" /></a>)}</div>}
    <div className="card stack">
      <div><div className="bold">{j.customer_name}</div><div className="small muted">{j.customer_company}{j.customer_phone ? ` · ${j.customer_phone}` : ""}</div></div>
      {active && <CallButton phone={j.customer_phone} />}
      <MapView pins={[{ lat: j.lat, lng: j.lng, label: j.customer_name }]} />
      <div className="small">{j.address}</div>
      {active ? <a className="btn btn-dark" href={directionsUrl(j.lat, j.lng)} target="_blank" rel="noopener noreferrer">🧭 Directions</a>
        : <div className="tiny muted">The exact spot and phone number were shared for the job only. This record keeps an approximate area.</div>}
    </div>
    {active && <PrepCard j={j} onDone={reload} />}
    {j.status === "on_the_way" && <><LiveShare j={j} demo={config.demoMode} /><ArrivalCard j={j} onDone={reload} /></>}
    {j.arrived_at && <div className="card" style={{ marginTop: "1rem" }}><h3>📸 Arrival</h3>
      <div className="row" style={{ gap: ".75rem" }}><img src={`/api/files/${j.arrival_photo}`} alt="Arrival photo" style={{ width: 120, height: 90, objectFit: "cover", borderRadius: 8 }} />
        <div className="small">Arrived {when(j.arrived_at)}<br />{j.customer_match == null ? "Waiting for the customer's check" : j.customer_match ? "✅ Customer: the truck matches your profile" : `⚠️ Customer: it didn't match (${j.customer_match_note}). HeyBigTruck will review.`}</div></div></div>}
    <QuoteCard j={j} active={active} onDone={reload} />
    {next[j.status] && <div className="stack" style={{ marginTop: "1rem" }}>{next[j.status].map(([st, label]) =>
      <Action key={st} className={st === "done" ? "btn-good btn-big" : "btn-primary btn-big"} confirm={st === "done" ? "Mark this job as done?" : undefined} disabled={st === "done" && needsPay && !j.payment}
        run={async () => { await post(`/provider/jobs/${j.id}/status`, { status: st }); reload(); }}>{label}</Action>)}
      {j.status === "in_progress" && needsPay && !j.payment && <p className="tiny muted center">You can mark the job done once the customer pays in the app.</p>}</div>}
    {j.review && <div className="card" style={{ marginTop: "1rem" }}><h3>Customer review</h3><Stars value={(j.review.speed + j.review.price + j.review.quality + j.review.communication) / 4} />
      {j.review.truck_condition && <div className="tiny muted">Truck condition {j.review.truck_condition}/5 · Honesty {j.review.honesty}/5</div>}<p>{j.review.body}</p></div>}
    {j.dispute && <DisputeReply j={j} done={reload} />}
    <div style={{ marginTop: "1rem" }}><Chat requestId={j.id} canSend={j.status !== "cancelled"} /></div>
    <h2>Timeline</h2><div className="card"><Timeline events={j.events} /></div>
    <div style={{ marginTop: "1rem" }}>
      {j.report ? <div className="alert info">You reported this request ({j.report.status}).</div>
        : !showReport ? <button className="btn-bad btn-sm" onClick={() => setShowReport(true)}>Report fake request</button>
        : <div className="card"><h3>Report fake request</h3><p className="small muted">HeyBigTruck reviews every report and can block the phone number. There's no monthly fee. Money disputes on paid jobs follow the <a href="/policy/disputes" target="_blank">Dispute & Refund Policy</a>.</p>
          <textarea aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What happened?" maxLength={1000} />
          <div className="row" style={{ marginTop: ".5rem" }}><Action className="btn-bad" disabled={reason.trim().length < 5} run={async () => { await post(`/provider/jobs/${j.id}/report`, { reason }); toast("Report sent to HeyBigTruck"); reload(); }}>Send report</Action>
            <button className="btn" onClick={() => setShowReport(false)}>Cancel</button></div></div>}
    </div>
  </div>;
}

/** F3: tell the customer which parts and tools you're bringing (suggested from their answers). */
function PrepCard({ j, onDone }: { j: any; onDone: () => void }) {
  const suggested = [...new Set((j.intake?.symptoms ?? []).flatMap((x: string) => PREP_SUGGESTIONS[x] ?? []))] as string[];
  const [items, setItems] = useState<string[]>(j.prep_items ?? []);
  const [extra, setExtra] = useState("");
  const [note, setNote] = useState(j.prep_note ?? "");
  const toggle = (x: string) => setItems(items.includes(x) ? items.filter((y) => y !== x) : [...items, x]);
  const all = [...new Set([...suggested, ...items])];
  return <div className="card" style={{ marginTop: "1rem" }}><h3>🧰 Bringing these parts and tools</h3>
    <p className="small muted" style={{ marginTop: "-.25rem" }}>The customer sees this list. Bring what fixes it the first time.</p>
    <div className="chips" style={{ flexWrap: "wrap" }}>{all.map((x) => <button key={x} type="button" className={`chip ${items.includes(x) ? "on" : ""}`} onClick={() => toggle(x)}>{items.includes(x) ? "✓ " : ""}{x}</button>)}</div>
    <div className="row" style={{ marginTop: ".4rem" }}><input aria-label="Add a part or tool" placeholder="Add a part or tool" value={extra} maxLength={60} onChange={(e) => setExtra(e.target.value)} />
      <button className="btn btn-sm" type="button" disabled={!extra.trim()} onClick={() => { setItems([...items, extra.trim()]); setExtra(""); }}>Add</button></div>
    <div className="field" style={{ marginTop: ".4rem" }}><input aria-label="Note for the customer" placeholder="Note (optional), e.g. bringing the 50-ton rotator" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} /></div>
    <Action className="btn-dark btn-sm" run={async () => { await post(`/provider/jobs/${j.id}/prep`, { items, note }); toast("Sent to the customer"); onDone(); }}>Share list with the customer</Action>
  </div>;
}

/** F2: share live location while on the way (only while this screen is open; web apps can't track in the background). */
function LiveShare({ j, demo }: { j: any; demo: boolean }) {
  const [on, setOn] = useState(true);
  const [eta, setEta] = useState<number | null>(j.eta_minutes ?? null);
  const [err, setErr] = useState<string | null>(null);
  const sim = useRef<{ lat: number; lng: number } | null>(null);
  const send = async (lat: number, lng: number) => {
    try {
      const r = await post(`/provider/jobs/${j.id}/location`, { lat, lng });
      if (r.eta_minutes) setEta(r.eta_minutes);
      // S3: a jump no truck can make is ignored by HeyBigTruck; the customer keeps seeing the last good spot.
      setErr(r.ignored ? "Weak or jumpy GPS signal: the customer still sees your last good location." : "");
    } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => {
    if (!on || !navigator.geolocation) return;
    const w = navigator.geolocation.watchPosition((p) => send(p.coords.latitude, p.coords.longitude), (e) => setErr(e.message), { enableHighAccuracy: true, maximumAge: 5000 });
    return () => navigator.geolocation.clearWatch(w);
  }, [on]);
  return <div className="card" style={{ marginTop: "1rem" }}><div className="row between"><h3 style={{ margin: 0 }}>📍 Live location</h3>
    <label className="check small"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} /> Share with customer</label></div>
    <p className="small" style={{ marginBottom: ".3rem" }}>{on ? <>The customer sees you moving on the map{eta ? <> · ETA about <b>{eta} min</b></> : ""}. Keep this screen open while driving (hands-free).</> : "Not sharing. The customer only sees that you're on the way."}</p>
    {err && <p className="tiny muted">Location: {err}</p>}
    {demo && <Action className="btn-sm" run={async () => {
      // Demo only: move 25% closer to the customer each tap, starting 8 miles out.
      const cur = sim.current ?? { lat: j.lat + 0.1, lng: j.lng + 0.06 };
      const nextPt = { lat: cur.lat + (j.lat - cur.lat) * 0.25, lng: cur.lng + (j.lng - cur.lng) * 0.25 };
      sim.current = nextPt; await send(nextPt.lat, nextPt.lng);
    }}>Demo: simulate driving closer</Action>}
  </div>;
}

/** F6: arrival photo of the truck that came, plus which verified truck it is. This also starts the work. */
/** S4: the phone's position when "Arrived" is tapped (8 s max). No GPS is allowed but noted for staff. */
function currentPosition(): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), () => resolve(null), { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 });
  });
}

function ArrivalCard({ j, onDone }: { j: any; onDone: () => void }) {
  const { config } = useAuth();
  const [demoAtPin, setDemoAtPin] = useState(false);
  const { data: assets } = useApi<any[]>("/provider/assets");
  const approved = assets?.filter((a) => a.status === "approved") ?? [];
  const [photo, setPhoto] = useState<number | null>(null);
  const [assetId, setAssetId] = useState<string>("");
  useEffect(() => { if (approved.length === 1 && !assetId) setAssetId(String(approved[0].id)); }, [approved.length]);
  return <div className="card" style={{ marginTop: "1rem", borderColor: "var(--accent)", borderWidth: 2 }}><h3>📸 Arrived? Take the arrival photo</h3>
    <p className="small muted" style={{ marginTop: "-.25rem" }}>Photo of your truck at the customer's truck, taken now. The customer compares it with your verified truck.</p>
    <div className="row wrap" style={{ alignItems: "center" }}>
      {photo ? <img src={`/api/files/${photo}`} alt="Arrival" style={{ width: 120, height: 90, objectFit: "cover", borderRadius: 8 }} /> : null}
      <CameraButton label={photo ? "Retake" : "📷 Take arrival photo"} onFile={setPhoto} className="btn" />
    </div>
    <div className="field" style={{ marginTop: ".5rem" }}><label>Which truck came?</label>
      <select value={assetId} onChange={(e) => setAssetId(e.target.value)}><option value="">Not a verified truck</option>{approved.map((a) => <option key={a.id} value={a.id}>{a.title}{a.plate ? ` · ${a.plate}` : ""}</option>)}</select>
      {!approved.length && <div className="tiny muted"><Link to="/fleet">Verify your trucks</Link> so customers see a match.</div>}</div>
    <p className="tiny muted">Your phone's location is checked against the customer's pin when you tap Arrived.</p>
    {config.demoMode && <label className="check tiny"><input type="checkbox" checked={demoAtPin} onChange={(e) => setDemoAtPin(e.target.checked)} /> Demo only: pretend my phone is at the customer's pin</label>}
    <Action className="btn-primary btn-block btn-big" disabled={!photo} run={async () => {
      const pos = demoAtPin && j.lat != null ? { lat: Number(j.lat), lng: Number(j.lng) } : await currentPosition();
      const r = await post(`/provider/jobs/${j.id}/arrive`, { fileId: photo, assetId: assetId ? Number(assetId) : null, ...(pos ?? {}) });
      toast(r.far ? `Arrived. Note: you're ${r.arrival_miles.toFixed(1)} mi from the pin; the customer will see this.` : "Arrived. Work started."); onDone();
    }}>Arrived · start work</Action>
  </div>;
}

/** V21a: send a quote, see exactly what the customer pays and what the business receives, then wait for in-app payment. */
function QuoteCard({ j, active, onDone }: { j: any; active: boolean; onDone: () => void }) {
  const { me, config } = useAuth();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<any>(null);
  const cents = Math.round(Number(amount) * 100);
  useEffect(() => {
    if (!cents || cents < 100) { setPreview(null); return; }
    const t = setTimeout(() => post(`/provider/jobs/${j.id}/quote-preview`, { amountCents: cents }).then(setPreview).catch(() => setPreview(null)), 300);
    return () => clearTimeout(t);
  }, [cents, j.id]);
  const q = j.quote;
  const canQuote = canAccept(me?.provider_role) && active && !j.payment;
  return <div className="card" style={{ marginTop: "1rem" }}>
    <h3>Price & payment</h3>
    {j.payment ? <>{j.payment.status === "pending_verification"
          ? <div className="alert warn small">⏳ Paid with a fleet money code ({j.payment.card_brand}{j.payment.payer === "dispatcher" ? `, by dispatcher ${j.payment.payer_name}` : ""}). HeyBigTruck is checking it with the issuer. You receive {usd(j.payment.provider_payout_cents)} once it's checked.</div>
          : <div className="alert ok small">✅ Protected Payment: {usd(j.payment.total_cents)}{j.payment.payer === "dispatcher" ? ` paid by the fleet's dispatcher (${j.payment.payer_name})` : " paid by the customer"}{j.payment.simulated ? " (demo, no real charge)" : ""}.{j.payment.commission_cents > 0 ? ` HeyBigTruck commission: ${usd(j.payment.commission_cents)}.` : ""} You receive {usd(j.payment.provider_payout_cents - (j.payment.refunded_cents ?? 0) > 0 ? j.payment.provider_payout_cents - (j.payment.refunded_cents ?? 0) : 0)}.
            {j.payment.payout_hold && <div><b>Payout on hold</b> while HeyBigTruck reviews.</div>}</div>}
        {q && <PriceBreakdown b={q} view="provider" />}</>
      : q && q.status === "sent" ? <><p className="small">Quote sent {ago(q.created_at)}. Waiting for {j.pay_link ? `the fleet's dispatcher (${j.pay_link.sent_to_name}) to pay from the link the driver sent` : "the customer to approve and pay in the app"}.</p><PriceBreakdown b={q} view="provider" /></>
      : q && q.status === "declined" ? <div className="alert warn small">The customer asked for a new quote.</div>
      : <p className="small muted">{config.features.payments ? "Send your price. The customer approves and pays in the app before you mark the job done." : "Send your price so it's on record. In-app payment is paused right now."}</p>}
    {j.discounts?.length > 0 && !j.payment && <p className="small good-text">🏷️ Discounts on this job: {j.discounts.map((d: any) => d.label).join(" + ")}. HeyBigTruck set these with you; they come off your payout.</p>}
    {canQuote && <div style={{ marginTop: ".75rem" }}>
      <div className="row" style={{ gap: ".5rem" }}>
        <div className="field grow"><label>{q?.status === "sent" ? "New price (replaces the quote)" : "Your price (USD)"}</label><input type="number" min={1} step="1" inputMode="decimal" placeholder="e.g. 500" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
      </div>
      <div className="field"><label>What's included (optional)</label><input maxLength={500} placeholder="Tow to shop, 2 hrs labor, parts" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      {preview && <PriceBreakdown b={preview} view="provider" />}
      <Action className="btn-primary btn-block" disabled={!preview} run={async () => { await post(`/provider/jobs/${j.id}/quote`, { amountCents: cents, note }); toast("Quote sent to the customer"); setAmount(""); setNote(""); onDone(); }}>Send quote</Action>
    </div>}
    <PaidInAppNote />
  </div>;
}

/** D2: the provider sees a dispute on their job and gives their side once. */
function DisputeReply({ j, done }: { j: any; done: () => void }) {
  const { me } = useAuth();
  const [text, setText] = useState("");
  const d = j.dispute;
  return <div className="card stack" style={{ marginTop: "1rem", borderColor: d.status === "open" ? "var(--warn)" : undefined }}>
    <h3 style={{ margin: 0 }}>⚖️ Dispute: {d.reason}</h3>
    <div className="small">{d.details}</div>
    {d.status === "open" ? <div className="small muted">Your payout for this job waits while HeyBigTruck reviews (decision within 5 business days).</div>
      : <div className={`alert ${d.status === "denied" ? "ok" : "warn"} small`} style={{ margin: 0 }}>Decided: <b>{d.status === "refund_full" ? "full refund" : d.status === "refund_partial" ? `partial refund ${usd(d.refund_cents)}` : "no refund"}</b> · {d.decision_note}</div>}
    {d.provider_response ? <div className="small"><b>Your side:</b> {d.provider_response}</div>
      : d.status === "open" && canAccept(me?.provider_role) && <>
        <textarea aria-label="Your side" placeholder="Your side: what was done, what was agreed, photos in chat…" value={text} onChange={(e) => setText(e.target.value)} maxLength={1500} />
        <Action className="btn-dark" disabled={text.trim().length < 10} run={async () => { await post(`/provider/jobs/${j.id}/dispute-response`, { response: text }); toast("Sent to HeyBigTruck"); done(); }}>Send my side</Action></>}
    <Link className="small" to="/policy/disputes">Dispute & Refund Policy</Link>
  </div>;
}

/* ------------------------------ Business profile ------------------------------ */
export function BusinessProfile() {
  const { me, config } = useAuth();
  const pilot = !config.features.subscriptions;
  const { data: b, loading, reload } = useApi<any>("/provider/business", ["business"]);
  const [f, setF] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (b) setF({ name: b.name, businessType: b.business_type, categories: b.categories, about: b.about, city: b.city, state: b.state || "TX", lat: b.lat, lng: b.lng,
    radiusMiles: b.radius_miles, open247: b.open_24_7, hours: b.hours, mobileService: b.mobile_service, brands: b.brands, yearsInBusiness: b.years_in_business, rateGuide: b.rate_guide,
    photos: (b.photos ?? []).map((u: string) => Number(u.split("/").pop())).filter(Boolean), licenseFile: b.license_file, insuranceFile: b.insurance_file,
    usdot: b.usdot ?? "", insuranceExpiresAt: b.insurance_expires_at ? String(b.insurance_expires_at).slice(0, 10) : null,
    policies: POLICY_KINDS.map((k) => { const p = b.policies?.find((x: any) => x.kind === k.id); return { kind: k.id, fileId: p?.file_id ?? null, expiresAt: p?.expires_at ? String(p.expires_at).slice(0, 10) : null }; }) }); }, [b]);
  if (loading || !f) return <div className="page"><Loading /></div>;
  const owner = me?.provider_role === "owner";
  const toggle = (k: "categories" | "brands", v: string) => setF({ ...f, [k]: f[k].includes(v) ? f[k].filter((x: string) => x !== v) : [...f[k], v] });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.type === "number" ? Number(e.target.value) : e.target.value });
  return <div className="page">
    <div className="row between"><h1>Business profile</h1><Link to={`/providers/${b.id}`} className="small">View public page</Link></div>
    <PendingBanner status={b.status} />
    {!owner && <div className="alert info">Only the business owner can edit the profile.</div>}
    <ErrorBox error={err} />
    <fieldset disabled={!owner} style={{ border: "none", padding: 0, margin: 0 }}>
      <div className="field"><label>Business name</label><input value={f.name} onChange={set("name")} /></div>
      <div className="field"><label>Business type</label><select value={f.businessType} onChange={set("businessType")}>{(config.features.extraServices ? BUSINESS_TYPES : BUSINESS_TYPES.filter((x) => (PILOT_BUSINESS_TYPES as readonly string[]).includes(x) || x === b.business_type)).map((t) => <option key={t}>{t}</option>)}</select></div>
      <div className="field"><label>Services{pilot ? "" : ` (${b.plan_name} plan allows ${b.max_categories >= 99 ? "all" : b.max_categories})`}</label>
        <div className="chips" style={{ flexWrap: "wrap" }}>{SERVICES.filter((s) => config.features.extraServices || ["repair", "tires", "towing"].includes(s.id) || b.categories.includes(s.id)).map((s) => <button type="button" key={s.id} className={`chip ${f.categories.includes(s.id) ? "on" : ""}`} onClick={() => toggle("categories", s.id)}>{SERVICE_ICON[s.id]} {s.label}</button>)}</div>
        {!config.features.extraServices && <div className="tiny muted" style={{ marginTop: ".25rem" }}>The pilot covers Repair, Tires and Towing. Parts, rental and financing come later.</div>}</div>
      <div className="field"><label>About</label><textarea value={f.about} onChange={set("about")} maxLength={1500} /></div>
      <div className="row"><div className="field grow"><label>City</label><input value={f.city} onChange={set("city")} /></div><div className="field" style={{ width: 90 }}><label>State</label><input value={f.state} maxLength={2} onChange={set("state")} /></div></div>
      <div className="field"><label>Base location and service area: {f.radiusMiles} miles{pilot ? "" : ` (plan max ${b.plan_radius})`}</label>
        <PinPicker lat={f.lat} lng={f.lng} radiusMiles={f.radiusMiles} onChange={(lat, lng) => setF({ ...f, lat, lng })} />
        <input type="range" min={5} max={pilot ? 300 : b.plan_radius} value={Math.min(f.radiusMiles, pilot ? 300 : b.plan_radius)} onChange={set("radiusMiles")} aria-label="Service radius" style={{ marginTop: ".5rem", padding: 0 }} /></div>
      <label className="check field"><input type="checkbox" checked={f.open247} onChange={set("open247")} /> Open 24/7</label>
      {!f.open247 && <div className="field"><label>Hours</label><input value={f.hours} onChange={set("hours")} placeholder="Mon–Sat 7 AM – 7 PM" /></div>}
      <label className="check field"><input type="checkbox" checked={f.mobileService} onChange={set("mobileService")} /> We come to the truck (mobile service)</label>
      <div className="field"><label>Brands serviced</label><div className="chips" style={{ flexWrap: "wrap" }}>{BRANDS.map((x) => <button type="button" key={x} className={`chip ${f.brands.includes(x) ? "on" : ""}`} onClick={() => toggle("brands", x)}>{x}</button>)}</div></div>
      <div className="field"><label>Years in business</label><input type="number" min={0} max={150} value={f.yearsInBusiness} onChange={set("yearsInBusiness")} /></div>
      <div className="field"><label>Rate guide</label><input value={f.rateGuide} onChange={set("rateGuide")} placeholder="Shop rate $145/hr · Road call $195" />
        <div className="tiny muted">Customers see this as your price. They pay no HeyBigTruck fee; our commission comes out of your payout. Your final price is the quote you send in the app.</div></div>
      <div className="field"><label>Photos</label><PhotoUpload value={f.photos} onChange={(photos) => setF({ ...f, photos })} max={8} /></div>
      <div className="card field"><div className="row between"><h3 style={{ margin: 0 }}>Verification documents</h3>
        <span className={`badge ${b.docs_status === "approved" ? "good" : b.docs_status === "pending" ? "warn" : "bad"}`}>{({ approved: "✓ verified", pending: "under review", rejected: "fix needed", expired: "expired", missing: "missing" } as any)[b.docs_status]}</span></div>
        {b.docs_note && b.docs_status !== "approved" && <div className="alert warn small">{b.docs_note}</div>}
        <p className="small muted">Upload your business license and each insurance policy your services need (PDF or photo), with its expiry date. HeyBigTruck checks them and your USDOT number on the public FMCSA SAFER site; changes go back to review. Review starts once everything required is uploaded.</p>
        <div className="field"><label>USDOT number</label><input inputMode="numeric" value={f.usdot} maxLength={8} onChange={set("usdot")} /></div>
        <div className="row wrap"><span className="small">License: {f.licenseFile ? "✓ uploaded" : "missing"}</span><PhotoUpload value={[]} max={1} accept="image/*,application/pdf" onChange={([id]) => setF({ ...f, licenseFile: id })} /></div>
        {POLICY_KINDS.map((k) => { const need = requiredPolicies(f.categories).includes(k.id); const pol = f.policies.find((x: any) => x.kind === k.id);
          const setPol = (patch: object) => setF({ ...f, policies: f.policies.map((x: any) => x.kind === k.id ? { ...x, ...patch } : x) });
          if (!need && !pol.fileId) return null;
          return <div key={k.id} className="card tight" style={{ marginTop: ".5rem" }}>
            <div className="row between"><span className="small bold">{k.label}{need ? "" : " (optional)"}</span><span className={`small ${pol.fileId ? "good-text" : need ? "bad-text" : "muted"}`}>{pol.fileId ? "✓ uploaded" : "missing"}</span></div>
            <div className="tiny muted">Needed by: {k.needed}</div>
            <div className="row wrap" style={{ alignItems: "flex-end" }}><PhotoUpload value={[]} max={1} accept="image/*,application/pdf" onChange={([id]) => setPol({ fileId: id })} />
              <div className="field" style={{ margin: 0 }}><label>Expires</label><input type="date" value={pol.expiresAt ?? ""} onChange={(e) => setPol({ expiresAt: e.target.value || null })} /></div></div></div>; })}</div>
      {owner && <Action className="btn-primary btn-block btn-big" run={async () => {
        setErr(null);
        try { const r = await put("/provider/business", f);
          toast(r.radiusCapped ? `Saved. Area capped at ${r.radiusCapped} mi by your plan.` : r.missingInsurance?.length ? `Saved. Still needed for review: ${r.missingInsurance.map((k: string) => POLICY_KINDS.find((x) => x.id === k)?.label ?? k).join(", ")} insurance.` : "Profile saved"); reload(); }
        catch (e: any) { setErr(e.message); }
      }}>Save profile</Action>}
    </fieldset>
    <div className="card" style={{ marginTop: "1rem" }}><h3>Discounts on your business</h3>
      <p className="small muted">HeyBigTruck sets these with you (for example a slow-month promo). Customers see them; you fund them from your payout. Contact HeyBigTruck to add or remove one.</p>
      {!b.discounts?.length ? <p className="small">No discounts right now.</p> : <div className="list">{b.discounts.map((d: any) => <div key={d.id} className="row between small">
        <span>🏷️ <b>{d.display}</b> · {d.services.length ? d.services.map(serviceLabel).join(", ") : "all services"}{d.ends_at ? ` · until ${when(d.ends_at)}` : ""}</span>
        <span className={`badge ${d.active ? "good" : ""}`}>{d.active ? "on" : "paused"}</span></div>)}</div>}
      <p className="small" style={{ marginTop: ".5rem" }}>Customer discounts (e.g. fleet rates): <b>{b.accepts_customer_discounts ? "you honor them" : "off"}</b>. HeyBigTruck turns this on or off with your agreement.</p>
    </div>
    <div style={{ marginTop: "1rem" }}><TrustPanel t={b.trust} /></div>
    <div className="row wrap" style={{ marginTop: "1rem" }}><Link className="btn btn-primary" to="/fleet">🚛 Trucks & equipment</Link><Link className="btn" to="/plan">Pricing & payouts</Link><Link className="btn" to="/team">Team</Link><Link className="btn" to="/my-reviews">Reviews</Link></div>
  </div>;
}

/* ------------------------------ Plan & billing ------------------------------ */
export function PlanBilling() {
  const { me, config } = useAuth();
  const { data: b, reload } = useApi<any>("/provider/business", ["business"]);
  const { data: plans } = useApi<any[]>("/provider/plans");
  const owner = me?.provider_role === "owner";
  // LP15 (Kris, Dec 11): no monthly plans. HeyBigTruck's only income is a commission taken from the payout of each job paid in the app.
  if (!config.features.subscriptions) return <div className="page">
    <h1>Pricing & payouts</h1>
    <div className="card" style={{ borderColor: "var(--accent)", borderWidth: 2 }}>
      <div className="row between"><h3 style={{ margin: 0 }}>No monthly fee</h3><div><span className="bold" style={{ fontSize: "1.4rem" }}>$0</span><span className="small muted">/mo</span></div></div>
      <ul className="small" style={{ margin: ".5rem 0", paddingLeft: "1.1rem" }}>
        <li>Free to join. No card needed, no sign-up fee, no per-lead fee.</li>
        <li>All live services (Repair, Tires, Towing) and your full service area.</li>
        <li>Every matching provider gets each alert at the same moment. Paying never buys an earlier alert or a higher place in search.</li>
        <li>HeyBigTruck's only charge is a commission on each job paid in the app. It is taken from your payout, and you see it on every quote before you send it and on every payout.</li>
        <li>Customers pay your price and no HeyBigTruck fee.</li>
        <li>Payouts for jobs paid with Protected Payment go to your bank once Stripe is connected before launch.</li>
      </ul>
    </div>
    <p className="small muted">We'll tell you before any change to the commission takes effect. Nothing changes without notice.</p>
  </div>;
  return <div className="page">
    <h1>Plan & billing</h1>
    <p className="muted small">One monthly subscription. No per-lead fees. Prices shown are demo prices.</p>
    {b?.subscription === "trial" && <div className="alert info">You're on a free trial of {b.plan_name} until {new Date(b.trial_ends_at).toLocaleDateString()}.</div>}
    <div className="list">{plans?.map((p) => <div key={p.tier} className="card" style={{ borderColor: b?.tier === p.tier ? "var(--accent)" : undefined, borderWidth: b?.tier === p.tier ? 2 : 1 }}>
      <div className="row between"><h3>{p.name} {p.badge && <span className="badge preferred">★ Preferred badge</span>}</h3><div><span className="bold" style={{ fontSize: "1.4rem" }}>{money(p.price_cents)}</span><span className="small muted">/mo</span></div></div>
      <ul className="small" style={{ margin: ".5rem 0", paddingLeft: "1.1rem" }}>
        <li>Service area up to {p.radius_miles} miles</li>
        <li>{p.max_categories >= 99 ? "All service categories" : `${p.max_categories} service categor${p.max_categories === 1 ? "y" : "ies"}`}</li>
        <li>Every alert at the same moment as every other provider</li>
      </ul>
      {b?.tier === p.tier ? <span className="badge dark">Current plan</span>
        : owner && <Action className="btn-dark btn-sm" confirm={`Switch to ${p.name} for ${money(p.price_cents)}/month?`} run={async () => { const r = await post("/provider/plan", { tier: p.tier }); toast(r.categoriesTrimmed ? "Plan changed. Some services were removed to fit the plan." : "Plan changed"); reload(); }}>Switch to {p.name}</Action>}
    </div>)}</div>
    <h2>Payment method</h2>
    <div className="card"><p className="small">💳 Credit or debit card. Secure card payments (Stripe) will be connected before launch. No card is charged in the demo.</p>
      <button className="btn" disabled>Add card (coming soon)</button></div>
    <p className="tiny muted">Plan fees are not refundable except where the law requires. See the <Link to="/policy/disputes">Dispute & Refund Policy</Link>.</p>
  </div>;
}

/* ------------------------------ Team ------------------------------ */
export function Team() {
  const { me } = useAuth();
  const { data, reload } = useApi<any[]>("/provider/team");
  const [f, setF] = useState({ name: "", email: "", phone: "", role: "dispatcher", password: "" });
  const owner = me?.provider_role === "owner";
  return <div className="page">
    <h1>Team</h1>
    <p className="small muted">Owner: everything. Dispatcher: accept jobs and update them. Technician: see jobs and update their status.</p>
    <div className="list">{data?.map((u) => <div key={u.id} className="card tight row between"><div><div className="bold">{u.name}</div><div className="small muted">{u.email} · {u.phone}</div></div>
      <div className="row"><span className="badge">{u.provider_role}</span>{owner && u.provider_role !== "owner" && <Action className="btn-sm btn-bad" confirm={`Remove ${u.name}?`} run={async () => { await api_del(`/provider/team/${u.id}`); reload(); }}>Remove</Action>}</div></div>)}</div>
    {owner && <div className="card" style={{ marginTop: "1rem" }}><h3>Add a team member</h3>
      <form onSubmit={async (e) => { e.preventDefault(); try { await post("/provider/team", f); toast("Added"); setF({ name: "", email: "", phone: "", role: "dispatcher", password: "" }); reload(); } catch (x: any) { toast(x.message); } }}>
        <div className="field"><label>Name</label><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></div>
        <div className="field"><label>Email</label><input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></div>
        <div className="field"><label>Mobile (US)</label><input type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} required /></div>
        <div className="field"><label>Role</label><select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="dispatcher">Dispatcher</option><option value="technician">Technician</option></select></div>
        <div className="field"><label>Temporary password (10+ characters)</label><input type="password" minLength={10} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required /></div>
        <button className="btn-dark">Add member</button>
      </form></div>}
  </div>;
}
const api_del = (path: string) => api(path, { method: "DELETE" });

export function MyReviews() {
  const { data, loading, reload } = useApi<any[]>("/provider/reviews", ["review"]);
  return <div className="page"><h1>Reviews</h1>
    {loading ? <Loading /> : !data?.length ? <Empty icon="⭐" title="No reviews yet">Customers can review after a job is marked done.</Empty>
      : <div className="list">{data.map((r) => <div key={r.id} className="card tight"><div className="row between"><Stars value={(r.speed + r.price + r.quality + r.communication) / 4} /><span className="tiny muted">{when(r.created_at)}</span></div>
        <p style={{ margin: ".3rem 0" }}>{r.body}</p><div className="tiny muted">{r.customer_first_name} · {serviceLabel(r.service)} · speed {r.speed} · price {r.price} · quality {r.quality} · communication {r.communication}</div>
        <ReviewReply r={r} onDone={reload} /></div>)}</div>}
    <p className="tiny muted" style={{ marginTop: "1rem" }}>If a customer asks for money or a discount to change a review, don't pay: reply here and tell HeyBigTruck support. Staff can hide a review when there's proof.</p>
  </div>;
}

/** S12: one public reply per review. Calm, factual replies help future customers more than the review itself. */
function ReviewReply({ r, onDone }: { r: any; onDone: () => void }) {
  const { me } = useAuth();
  const [open, setOpen] = useState(false); const [text, setText] = useState("");
  if (r.reply) return <div className="small" style={{ marginTop: ".4rem", paddingLeft: ".6rem", borderLeft: "3px solid var(--line)" }}><b>Your reply:</b> {r.reply}</div>;
  if (me?.provider_role === "technician") return null;
  if (!open) return <button className="btn-link small" onClick={() => setOpen(true)}>Reply publicly</button>;
  return <div className="stack" style={{ marginTop: ".4rem" }}>
    <textarea aria-label="Reply" placeholder="Thank them, or explain what happened. You can reply once." value={text} onChange={(e) => setText(e.target.value)} maxLength={600} />
    <div className="row"><Action className="btn-dark btn-sm" disabled={text.trim().length < 2} run={async () => { await post(`/provider/reviews/${r.id}/reply`, { reply: text }); toast("Reply posted"); onDone(); }}>Post reply</Action>
      <button className="btn btn-sm" onClick={() => setOpen(false)}>Cancel</button></div>
  </div>;
}

/* ------------------------------ F5 Trucks & equipment (verification) ------------------------------ */
const STATUS_BADGE: Record<string, [string, string]> = { draft: ["", "draft"], pending: ["warn", "under review"], approved: ["good", "✓ verified"], rejected: ["bad", "fix needed"], expired: ["bad", "re-check due"] };
const today = () => new Date().toISOString().slice(0, 10);
const blankAsset = { kind: "truck", title: "", year: null as number | null, make: "", model: "", plate: "", vin: "", services: [] as string[], checklist: {} as Record<string, any> };

export function Fleet() {
  const { me } = useAuth();
  const { data, loading, reload } = useApi<any[]>("/provider/assets", ["business"]);
  const [adding, setAdding] = useState(false);
  const owner = me?.provider_role === "owner";
  return <div className="page">
    <h1>Trucks & equipment</h1>
    <p className="small muted">Each truck, piece of equipment and special service is verified on its own. Take the photos live in the app; HeyBigTruck staff check them, the plate and VIN, and your roadworthiness checklist. Verified items show on your profile and are re-checked every 6 months.</p>
    {loading ? <Loading /> : !data?.length && !adding ? <Empty icon="🚛" title="Nothing listed yet">Add your first truck to earn the Verified truck badge.</Empty>
      : <div className="list">{data?.map((a) => <AssetCard key={a.id} a={a} owner={owner} onDone={reload} />)}</div>}
    {owner && (adding ? <AssetForm onDone={() => { setAdding(false); reload(); }} onCancel={() => setAdding(false)} />
      : <button className="btn-primary btn-block" style={{ marginTop: "1rem" }} onClick={() => setAdding(true)}>+ Add a truck, equipment or service</button>)}
  </div>;
}

function AssetForm({ a, onDone, onCancel }: { a?: any; onDone: () => void; onCancel: () => void }) {
  const { config } = useAuth();
  const [f, setF] = useState<any>(a ? { kind: a.kind, title: a.title, year: a.year, make: a.make, model: a.model, plate: a.plate, vin: a.vin, services: a.services, checklist: a.checklist ?? {} } : { ...blankAsset });
  const [err, setErr] = useState<string | null>(null);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: k === "year" ? (e.target.value ? Number(e.target.value) : null) : e.target.value });
  const ck = (k: string, v: any) => setF({ ...f, checklist: { ...f.checklist, [k]: v } });
  return <div className="card" style={{ marginTop: "1rem" }}><h3>{a ? "Edit item" : "New item"}</h3>
    <ErrorBox error={err} />
    <div className="field"><label>Type</label><div className="seg">{(["truck", "equipment", "service"] as const).map((k) => <button type="button" key={k} className={f.kind === k ? "on" : ""} onClick={() => setF({ ...f, kind: k })}>{k === "truck" ? "🚛 Truck" : k === "equipment" ? "🧰 Equipment" : "🛠️ Service"}</button>)}</div></div>
    <div className="field"><label>Name</label><input value={f.title} onChange={set("title")} maxLength={80} placeholder={f.kind === "truck" ? "Heavy wrecker #2" : f.kind === "equipment" ? "50-ton rotator, tire machine…" : "DOT inspections, aftertreatment…"} /></div>
    {f.kind === "truck" && <>
      <div className="row"><div className="field" style={{ width: 110 }}><label>Year</label><input type="number" value={f.year ?? ""} onChange={set("year")} /></div>
        <div className="field grow"><label>Make</label><input value={f.make} onChange={set("make")} /></div><div className="field grow"><label>Model</label><input value={f.model} onChange={set("model")} /></div></div>
      <div className="row"><div className="field grow"><label>Plate</label><input value={f.plate} onChange={set("plate")} maxLength={12} /></div><div className="field grow"><label>VIN (17 characters)</label><input value={f.vin} onChange={set("vin")} maxLength={17} /></div></div>
      <div className="field"><label>Roadworthiness checklist (all must be true)</label>
        {ROADWORTHY_CHECKS.map((c) => <label key={c.id} className="check small"><input type="checkbox" checked={f.checklist[c.id] === true} onChange={(e) => ck(c.id, e.target.checked)} /> {c.label}</label>)}
        <div className="row small" style={{ marginTop: ".3rem" }}><span>Last annual inspection:</span><input type="date" max={today()} style={{ width: "auto" }} value={f.checklist.inspection_date ?? ""} onChange={(e) => ck("inspection_date", e.target.value)} /></div>
        <div className="tiny muted">False answers can get the business removed. Customers rate truck condition after every job.</div></div>
    </>}
    <div className="field"><label>Used for</label><div className="chips" style={{ flexWrap: "wrap" }}>{SERVICES.filter((s) => config.features.extraServices || ["repair", "tires", "towing"].includes(s.id) || f.services.includes(s.id)).map((s) => <button type="button" key={s.id} className={`chip ${f.services.includes(s.id) ? "on" : ""}`}
      onClick={() => setF({ ...f, services: f.services.includes(s.id) ? f.services.filter((x: string) => x !== s.id) : [...f.services, s.id] })}>{s.label}</button>)}</div></div>
    <div className="row"><Action className="btn-primary" run={async () => { setErr(null); try { a ? await put(`/provider/assets/${a.id}`, f) : await post("/provider/assets", f); onDone(); } catch (e: any) { setErr(e.message); } }}>Save</Action>
      <button className="btn" onClick={onCancel}>Cancel</button></div>
  </div>;
}

function AssetCard({ a, owner, onDone }: { a: any; owner: boolean; onDone: () => void }) {
  const [edit, setEdit] = useState(false);
  const [cap, setCap] = useState<{ code: string; expires_at: string } | null>(null);
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(null);
  const editable = ["draft", "rejected", "expired"].includes(a.status);
  const shots: string[] = [...(REQUIRED_SHOTS[a.kind] ?? []), ...(a.kind === "truck" ? ["tires", "inside"] : [])];
  const have = new Set((a.photos ?? []).map((p: any) => p.shot));
  const [cls, label] = STATUS_BADGE[a.status] ?? ["", a.status];
  const start = async () => {
    setCap(await post("/provider/assets/capture-code"));
    navigator.geolocation?.getCurrentPosition((p) => setGps({ lat: p.coords.latitude, lng: p.coords.longitude }), () => setGps(null), { enableHighAccuracy: true, timeout: 8000 });
  };
  if (edit) return <AssetForm a={a} onDone={() => { setEdit(false); onDone(); }} onCancel={() => setEdit(false)} />;
  return <div className="card">
    <div className="row between"><span className="bold">{a.kind === "truck" ? "🚛" : a.kind === "equipment" ? "🧰" : "🛠️"} {a.title}</span><span className={`badge ${cls}`}>{label}</span></div>
    <div className="small muted">{[a.year, a.make, a.model].filter(Boolean).join(" ")}{a.plate ? ` · plate ${a.plate}` : ""}{a.vin ? ` · VIN ${a.vin}` : ""}{a.expires_at && a.status === "approved" ? ` · re-check by ${new Date(a.expires_at).toLocaleDateString()}` : ""}</div>
    {a.admin_note && a.status !== "approved" && <div className="alert warn small">{a.admin_note}</div>}
    {a.photos?.length > 0 && <div className="photo-row" style={{ marginTop: ".4rem" }}>{a.photos.map((p: any) => <figure key={p.id} style={{ margin: 0 }}><img src={`/api/files/${p.file_id}`} alt={SHOT_LABEL[p.shot]} /><figcaption className="tiny muted">{SHOT_LABEL[p.shot]}</figcaption></figure>)}</div>}
    {editable && <div style={{ marginTop: ".6rem" }}>
      {!cap ? <button className="btn btn-dark btn-sm" onClick={start}>📷 Start live photo session</button> : <>
        <div className="democode"><div className="tiny bold">YOUR CAPTURE CODE · valid 15 minutes</div><b>{cap.code}</b>
          <div className="tiny">Write this code on paper and hold it in the <b>license plate</b> photo{a.kind !== "truck" ? " (or in the first photo)" : ""}. Photos must be taken now.</div></div>
        <div className="list" style={{ marginTop: ".4rem" }}>{shots.map((shot) => <div key={shot} className="row between small"><span>{have.has(shot) ? "✅" : REQUIRED_SHOTS[a.kind]?.includes(shot) ? "⬜" : "➕"} {SHOT_LABEL[shot]}{REQUIRED_SHOTS[a.kind]?.includes(shot) ? "" : " (optional)"}</span>
          <CameraButton label={have.has(shot) ? "Add another" : "Take photo"} onFile={async (fileId) => {
            try { await post(`/provider/assets/${a.id}/photos`, { fileId, shot, code: cap.code, lat: gps?.lat ?? null, lng: gps?.lng ?? null }); onDone(); } catch (e: any) { toast(e.message); }
          }} /></div>)}</div>
        <div className="tiny muted" style={{ marginTop: ".3rem" }}>{gps ? "📍 GPS added to each photo." : "📍 Allow location so photos carry GPS (helps approval)."}</div></>}
      {owner && <div className="row wrap" style={{ marginTop: ".6rem" }}>
        <Action className="btn-primary btn-sm" run={async () => { await post(`/provider/assets/${a.id}/submit`); toast("Sent to HeyBigTruck for review"); onDone(); }}>Submit for verification</Action>
        <button className="btn btn-sm" onClick={() => setEdit(true)}>Edit details</button></div>}
    </div>}
    {owner && <div style={{ marginTop: ".4rem" }}><Action className="btn-link small" confirm={`Retire ${a.title}? It leaves your profile.`} run={async () => { await api_del(`/provider/assets/${a.id}`); onDone(); }}>Retire this item</Action></div>}
  </div>;
}
