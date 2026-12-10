import { useEffect, useRef, useState, type ReactNode } from "react";
import { MapContainer, TileLayer, CircleMarker, Popup, useMap, useMapEvents, Circle } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { QUICK_REPLIES, REQUEST_STATUS_LABEL, SERVICES, activeServices, ACH_PROMPT_CENTS, MONEY_CODE_ISSUERS, PAY_METHODS } from "../../../shared/constants";
import { post, uploadFile, usd, when } from "../api";
import { t } from "../i18n";
import { Link } from "react-router-dom";
import { useApi, useNow } from "../hooks";
import { useAuth } from "../auth";
import { brand } from "../../../shared/brand";

export const SERVICE_ICON: Record<string, string> = { repair: "🔧", towing: "🚛", tires: "🛞", parts: "⚙️", rental: "🔑", financing: "💵" };
export const serviceLabel = (id: string) => t(SERVICES.find((s) => s.id === id)?.label ?? id);
/** D3: the services customers and providers can pick right now (Repair, Tires, Towing in the pilot). */
export function useServices() { const { config } = useAuth(); return activeServices(!!config.features.extraServices); }

export function Wordmark() {
  return <span className="wordmark"><img className="logo" src={brand.logo.onLight} alt="HeyBigTruck" /></span>;
}

export function Loading({ rows = 3 }: { rows?: number }) {
  return <div className="list" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }).map((_, i) => <div key={i} className="skeleton" />)}</div>;
}
export function ErrorBox({ error, retry }: { error: string | null; retry?: () => void }) {
  if (!error) return null;
  return <div className="alert error" role="alert">{error} {retry && <button className="btn-link" onClick={retry}>Try again</button>}</div>;
}
export function Empty({ icon = "📭", title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return <div className="empty"><div style={{ fontSize: "2rem" }}>{icon}</div><div className="bold">{title}</div>{children && <div className="small">{children}</div>}</div>;
}

let toastSet: ((s: string | null) => void) | null = null;
export function toast(msg: string) { toastSet?.(msg); }
export function Toaster() {
  const [msg, setMsg] = useState<string | null>(null);
  toastSet = setMsg;
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 3200); return () => clearTimeout(t); }, [msg]);
  return msg ? <div className="toast" role="status">{msg}</div> : null;
}

/** Button that runs an async action, shows a spinner state and reports errors as a toast. */
export function Action({ run, children, className = "", confirm, disabled }: { run: () => Promise<unknown>; children: ReactNode; className?: string; confirm?: string; disabled?: boolean }) {
  const [busy, setBusy] = useState(false);
  return <button className={className} disabled={busy || disabled} onClick={async () => {
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true);
    try { await run(); } catch (e: any) { toast(e.message); } finally { setBusy(false); }
  }}>{busy ? "Working…" : children}</button>;
}

export function Stars({ value, count }: { value: number; count?: number }) {
  const v = Math.round(value * 2) / 2;
  return <span className="row" style={{ gap: ".3rem" }}><span className="stars" aria-label={`${value.toFixed(1)} out of 5`}>{"★".repeat(Math.floor(v))}{v % 1 ? "½" : ""}{"☆".repeat(5 - Math.ceil(v))}</span>
    <span className="small bold">{value ? value.toFixed(1) : "New"}</span>{count !== undefined && <span className="small muted">({count})</span>}</span>;
}

export function StarInput({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return <div className="row between field"><span className="small bold">{label}</span>
    <span role="radiogroup" aria-label={label}>{[1, 2, 3, 4, 5].map((n) => (
      <button key={n} type="button" role="radio" aria-checked={value === n} className="btn-link" style={{ fontSize: "1.6rem", color: n <= value ? "#F59E0B" : "#CBD5E1" }} onClick={() => onChange(n)}>★</button>))}</span></div>;
}

export function StatusBadge({ status }: { status: string }) {
  const cls = { open: "warn", accepted: "dark", on_the_way: "dark", in_progress: "dark", done: "good", cancelled: "", expired: "bad" }[status] ?? "";
  return <span className={`badge ${cls}`}>{t(REQUEST_STATUS_LABEL[status] ?? status)}</span>;
}

export function Countdown({ until, onEnd }: { until: string; onEnd?: () => void }) {
  const now = useNow(1000);
  const left = Math.max(0, Math.floor((new Date(until).getTime() - now) / 1000));
  const fired = useRef(false);
  useEffect(() => { if (left === 0 && !fired.current) { fired.current = true; onEnd?.(); } }, [left]);
  const h = Math.floor(left / 3600), m = Math.floor((left % 3600) / 60), s = left % 60;
  const txt = h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}:${String(s).padStart(2, "0")}`;
  return <span className={`countdown ${left < 120 ? "low" : ""}`} aria-label="Time left to accept">{left ? txt : "Expired"}</span>;
}

export function Timeline({ events }: { events: { status: string; note: string; created_at: string }[] }) {
  return <ul className="timeline">{events.map((e, i) => <li key={i}><div className="bold small">{t(REQUEST_STATUS_LABEL[e.status] ?? e.status)}</div>
    <div className="tiny muted">{when(e.created_at)}{e.note ? ` · ${e.note}` : ""}</div></li>)}</ul>;
}

/* ---------- Maps (OpenStreetMap; no paid key) ---------- */
function Fit({ points }: { points: [number, number][] }) {
  const map = useMap();
  useEffect(() => { if (points.length > 1) map.fitBounds(points, { padding: [30, 30], maxZoom: 13 }); else if (points[0]) map.setView(points[0], 12); }, [JSON.stringify(points)]);
  return null;
}
export interface Pin { lat: number; lng: number; label?: string; color?: string; onClick?: () => void; radiusMiles?: number }
export function MapView({ pins, tall, center }: { pins: Pin[]; tall?: boolean; center?: [number, number] }) {
  const pts = pins.map((p) => [p.lat, p.lng] as [number, number]);
  return <div className={`map ${tall ? "tall" : ""}`}>
    <MapContainer center={center ?? pts[0] ?? [32.7767, -96.797]} zoom={11} style={{ height: "100%", width: "100%" }} scrollWheelZoom={false}>
      <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      {pins.map((p, i) => <span key={i}>
        {p.radiusMiles && <Circle center={[p.lat, p.lng]} radius={p.radiusMiles * 1609} pathOptions={{ color: p.color ?? brand.colors.accent, weight: 1, fillOpacity: .06 }} />}
        <CircleMarker center={[p.lat, p.lng]} radius={9} pathOptions={{ color: "#fff", weight: 2, fillColor: p.color ?? brand.colors.accent, fillOpacity: 1 }}
          eventHandlers={p.onClick ? { click: p.onClick } : undefined}>{p.label && <Popup>{p.label}</Popup>}</CircleMarker></span>)}
      <Fit points={pts} />
    </MapContainer></div>;
}
function Picker({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}
/** Tap the map to move the pin. */
export function PinPicker({ lat, lng, onChange, radiusMiles }: { lat: number; lng: number; onChange: (lat: number, lng: number) => void; radiusMiles?: number }) {
  return <div className="map">
    <MapContainer center={[lat, lng]} zoom={radiusMiles ? 9 : 12} style={{ height: "100%", width: "100%" }} scrollWheelZoom={false}>
      <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      {radiusMiles && <Circle center={[lat, lng]} radius={radiusMiles * 1609} pathOptions={{ color: brand.colors.accent, weight: 1, fillOpacity: .08 }} />}
      <CircleMarker center={[lat, lng]} radius={11} pathOptions={{ color: "#fff", weight: 3, fillColor: brand.colors.accent, fillOpacity: 1 }} />
      <Picker onPick={onChange} /><Fit points={[[lat, lng]]} />
    </MapContainer></div>;
}

export const directionsUrl = (lat: number, lng: number) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
/** Phone call to the other side of an active job. (Google Meet and FaceTime removed at Kris's request, 2026-11-28.) */
export function CallButton({ phone }: { phone?: string | null }) {
  if (!phone) return null;
  return <div className="row wrap"><a className="btn" href={`tel:${phone}`}>📞 Call</a></div>;
}

/**
 * One price breakdown for every side. Customer sees the all-in total with each fee on its own line.
 * Provider and admin also see the payout (quote minus the discounts the provider funds).
 */
export function PriceBreakdown({ b, view }: { b: any; view: "customer" | "provider" | "admin" }) {
  const discounts: any[] = typeof b.discounts === "string" ? JSON.parse(b.discounts) : b.discounts ?? [];
  const line = (label: ReactNode, cents: number, cls = "") => <div className={`row between small ${cls}`} style={{ padding: ".15rem 0" }}><span>{label}</span><span style={{ whiteSpace: "nowrap" }}>{usd(cents)}</span></div>;
  // All-in price first and most prominent (strictest state rule: Massachusetts 940 CMR 38), fee lines underneath.
  const feeParts = [b.markup_cents > 0 ? `${Number(b.markup_percent)}%` : "", b.fee_cents > 0 ? usd(b.fee_cents) : ""].filter(Boolean).join(" + ");
  return <div className="price">
    <div className="row between" style={{ alignItems: "baseline", paddingBottom: ".35rem", borderBottom: "1px solid var(--line)", marginBottom: ".3rem" }}>
      <span className="bold">{view === "customer" ? t("Total price") : "Customer pays"}</span><span className="bold" style={{ fontSize: "1.5rem" }}>{usd(b.total_cents)}</span></div>
    <div className="tiny muted" style={{ paddingBottom: ".2rem" }}>{t("Includes all fees. Taxes, if any, shown at payment.")}</div>
    {line(view === "customer" ? t("Service (provider's price)") : "Provider quote", b.quote_cents)}
    {(b.markup_cents > 0 || b.fee_cents > 0) && line(`HeyBigTruck platform service fee (${feeParts})`, b.markup_cents + b.fee_cents, "muted")}
    {discounts.map((d) => <div key={d.id} className="row between small good-text" style={{ padding: ".15rem 0" }}><span>🏷️ {d.label}{view !== "customer" ? ` (${d.scope === "customer" ? "customer discount" : "provider discount"}, paid by provider)` : ""}</span><span style={{ whiteSpace: "nowrap" }}>−{usd(d.cents)}</span></div>)}
    {view !== "customer" && <div className="row between small bold" style={{ paddingTop: ".2rem" }}><span>{view === "provider" ? "You receive" : "Provider payout"}</span><span>{usd(b.provider_payout_cents)}</span></div>}
    {view === "admin" && <div className="row between small" style={{ paddingTop: ".2rem" }}><span>HeyBigTruck keeps</span><span>{usd(b.platform_cents)}</span></div>}
  </div>;
}

/** Shown wherever a job price is discussed: the anti-bypass disclaimer (V5 wording, short form). */
export function PaidInAppNote() {
  return <p className="tiny muted" style={{ marginTop: ".4rem" }}><b>{t("🔒 Protected Payment")}</b> · {t("Pay through HeyBigTruck and your payment is covered by our Dispute & Refund Policy. Payments made outside the app are not protected.")}{" "}
    <Link to="/policy/disputes">{t("Dispute & Refund Policy")}</Link></p>;
}

/**
 * H15/H16 pay options, used by the driver's job page and the dispatcher's pay link.
 * Card, Apple Pay, Google Pay and bank (ACH) are simulated in the demo. Fleet money codes always wait for a staff check.
 */
export function PayPanel({ total, onPay, askName }: { total: number; onPay: (body: any) => Promise<void>; askName?: boolean }) {
  const { config } = useAuth();
  const [method, setMethod] = useState<string>("card");
  const [issuer, setIssuer] = useState<string>(MONEY_CODE_ISSUERS[0]);
  const [code, setCode] = useState("");
  const [codeDollars, setCodeDollars] = useState("");
  const [name, setName] = useState("");
  const usesCode = method === "money_code" || method === "split";
  const codeCents = Math.round(Number(codeDollars || 0) * 100);
  const ready = (!askName || name.trim().length >= 2) && (!usesCode || code.trim().length >= 6) && (method !== "split" || (codeCents > 0 && codeCents < total));
  return <div className="stack" style={{ marginTop: ".5rem" }}>
    {total >= ACH_PROMPT_CENTS && method !== "ach" && <div className="alert info small" style={{ margin: 0 }}>💡 {t("Big job: bank transfer (ACH) usually costs your fleet less than a card.")}{" "}
      <button type="button" className="btn-link" onClick={() => setMethod("ach")}>{t("Use bank (ACH)")}</button></div>}
    <div className="bold small">{t("How do you want to pay?")}</div>
    <div className="chips" role="radiogroup" aria-label={t("How do you want to pay?")} style={{ flexWrap: "wrap" }}>{PAY_METHODS.map((m) =>
      <button key={m.id} type="button" role="radio" aria-checked={method === m.id} className={`chip ${method === m.id ? "on" : ""}`} onClick={() => setMethod(m.id)}>{t(m.label)}</button>)}</div>
    {usesCode && <div className="card tight stack" style={{ margin: 0 }}>
      <div className="row"><div className="field" style={{ width: 130, margin: 0 }}><label htmlFor="mci">{t("Money code issuer")}</label>
        <select id="mci" value={issuer} onChange={(e) => setIssuer(e.target.value)}>{MONEY_CODE_ISSUERS.map((x) => <option key={x}>{x}</option>)}</select></div>
        <div className="field grow" style={{ margin: 0 }}><label htmlFor="mc">{t("Money code")}</label><input id="mc" autoComplete="off" inputMode="text" maxLength={24} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></div></div>
      {method === "split" && <div className="row"><div className="field grow" style={{ margin: 0 }}><label htmlFor="mca">{t("Amount on the money code ($)")}</label>
        <input id="mca" type="number" min={1} step="0.01" value={codeDollars} onChange={(e) => setCodeDollars(e.target.value)} /></div>
        <div className="small" style={{ alignSelf: "flex-end", paddingBottom: ".5rem" }}>{t("Rest on card")}: <b>{usd(Math.max(0, total - codeCents))}</b></div></div>}
      <div className="tiny muted">{t("HeyBigTruck checks every money code with the issuer before the provider is paid. This usually takes a few minutes.")}</div></div>}
    {askName && <div className="field" style={{ margin: 0 }}><label htmlFor="pn">{t("Your name")}</label><input id="pn" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} /></div>}
    <Action className="btn-primary btn-block btn-big" disabled={!ready} run={() => onPay({ expectedTotalCents: total, method, ...(usesCode ? { moneyCode: { issuer, code } } : {}),
      ...(method === "split" ? { moneyCodeCents: codeCents } : {}), ...(askName ? { payerName: name } : {}) })}>{t("Approve & pay")} {usd(total)}</Action>
    {config.demoMode && <div className="tiny muted center">{t("Demo: nothing is charged and no card or bank details are collected.")}</div>}
  </div>;
}

/** S2: links in chat are shown as plain, greyed text (never clickable) unless they point at heybigtruck.com. */
const LINK_RE = /\b(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|me|ly|app|link|info|biz|us|xyz|site|online|shop|pay|page|gl|to|cc|ru|cn))(?:\/[^\s]*)?/gi;
export function ChatBody({ body }: { body: string }) {
  const parts: ReactNode[] = []; let last = 0, outside = false;
  for (const m of body.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, (e) => "\u0000".repeat(e.length)).matchAll(LINK_RE)) {
    const i = m.index ?? 0; const host = m[1].toLowerCase().replace(/^www\./, "");
    if (/(^|\.)heybigtruck\.com$/.test(host)) continue;
    parts.push(body.slice(last, i)); outside = true;
    parts.push(<span key={i} className="badlink" title="Outside link: not opened by HeyBigTruck">{body.slice(i, i + m[0].length)}</span>);
    last = i + m[0].length;
  }
  parts.push(body.slice(last));
  return <>{parts}{outside && <div className="tiny" style={{ marginTop: 4 }}>🔗 Outside links can't be opened from chat. HeyBigTruck never asks for card details or codes by link.</div>}</>;
}

/** F4 chat: photos, quick replies, read receipts, and a warning when someone tries to take the job or payment off the app. */
export function Chat({ requestId, canSend = true }: { requestId: number; canSend?: boolean }) {
  const { me } = useAuth();
  const { data, reload } = useApi<any[]>(`/requests/${requestId}/messages`, ["message"]);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [warned, setWarned] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [data?.length]);
  const send = async (payload: { body?: string; photoId?: number }) => {
    setBusy(true);
    try { const r = await post(`/requests/${requestId}/messages`, payload); if (r.flagged) setWarned(true); setBody(""); reload(); } catch (err: any) { toast(err.message); } finally { setBusy(false); }
  };
  const quick = me?.kind === "customer" ? QUICK_REPLIES.customer : me?.kind === "provider" ? QUICK_REPLIES.provider : [];
  const lastMine = [...(data ?? [])].reverse().find((m) => m.sender_id === me?.id);
  return <div className="card">
    <h3>{t("Messages")}</h3>
    <p className="tiny muted" style={{ marginTop: "-.25rem" }}>🔒 Keep the conversation and payment in HeyBigTruck (Protected Payment). Deals made outside the app are not protected. HeyBigTruck staff will never call or text you for your code or card.</p>
    <div className="chat">
      {data?.length === 0 && <div className="small muted">No messages yet.</div>}
      {data?.map((m) => <div key={m.id} className={`bubble ${m.sender_id === me?.id ? "mine" : ""}`}>
        <div className="tiny" style={{ opacity: .7 }}>{m.sender_kind === "admin" ? "HeyBigTruck support" : m.sender_name} · {when(m.created_at)}</div>
        {m.photo_id && <a href={`/api/files/${m.photo_id}`} target="_blank" rel="noreferrer"><img src={`/api/files/${m.photo_id}`} alt="Photo in chat" style={{ maxWidth: 200, borderRadius: 8, display: "block", marginTop: 4 }} /></a>}
        {m.body && <ChatBody body={m.body} />}
        {m.flagged && <div className="tiny" style={{ marginTop: 4, fontWeight: 600 }}>⚠️ {m.flag_reason ? `Flagged: ${m.flag_reason}` : "Off-app deals aren't protected by HeyBigTruck."}</div>}
      </div>)}
      {lastMine?.read_at && <div className="tiny muted" style={{ textAlign: "right" }}>Seen {when(lastMine.read_at)}</div>}
      <div ref={end} />
    </div>
    {warned && <div className="alert warn small" role="alert">This message looks like it moves the job or payment outside the app. HeyBigTruck can't protect payments, discounts or reviews for deals made off the app.</div>}
    {canSend && <>
      {quick.length > 0 && <div className="chips" style={{ marginTop: ".5rem" }}>{quick.map((t) => <button key={t} type="button" className="chip" disabled={busy} onClick={() => send({ body: t })}>{t}</button>)}</div>}
      <form className="row" style={{ marginTop: ".5rem" }} onSubmit={(e) => { e.preventDefault(); if (body.trim()) send({ body }); }}>
        <CameraButton label="📷" ariaLabel="Send a photo" onFile={(id) => send({ photoId: id })} />
        <input aria-label="Message" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a message" maxLength={2000} /><button className="btn-dark" disabled={busy}>Send</button></form></>}
  </div>;
}

/**
 * Opens the phone camera (capture="environment") and uploads the shot. On phones this goes straight to the camera;
 * on a computer it falls back to a file picker, which is why proof photos also carry a capture code, time and GPS.
 */
export function CameraButton({ label = "📷 Take photo", ariaLabel, onFile, className = "btn btn-sm" }: { label?: ReactNode; ariaLabel?: string; onFile: (id: number) => void; className?: string }) {
  const [busy, setBusy] = useState(false);
  return <label className={className} style={{ display: "inline-flex", cursor: "pointer" }} aria-label={ariaLabel}>
    {busy ? "Uploading…" : label}
    <input type="file" accept="image/*" capture="environment" hidden onChange={async (e) => {
      const f = e.target.files?.[0]; if (!f) return;
      setBusy(true);
      try { const r = await uploadFile(f); onFile(r.id); } catch (err: any) { toast(err.message); } finally { setBusy(false); e.target.value = ""; }
    }} /></label>;
}

/** F7 trust score badge. */
export function TrustBadge({ t }: { t?: any }) {
  if (!t) return null;
  const cls = t.label === "High" ? "good" : t.label === "Good" ? "verified" : t.label === "New" ? "" : "warn";
  return <span className={`badge ${cls}`} title="HeyBigTruck trust score: ratings for truck condition and honesty, arrival checks, and verification">🛡️ Trust {t.score}{t.label === "New" ? " · New" : ""}</span>;
}
export function TrustPanel({ t }: { t?: any }) {
  if (!t) return null;
  const p = t.parts;
  return <div className="card stack">
    <div className="row between"><h3 style={{ margin: 0 }}>Trust score</h3><span className="bold" style={{ fontSize: "1.4rem" }}>{t.score}<span className="small muted">/100</span></span></div>
    <div className="small">⭐ Truck condition & honesty: <b>{p.ratings != null ? `${p.ratings}/5` : "no ratings yet"}</b></div>
    <div className="small">📸 Arrival checks ("truck matched the profile"): <b>{p.match_rate != null ? `${p.match_rate}% of ${p.matches}` : "none yet"}</b></div>
    <div className="small">✅ Business documents: <b>{p.docs ? "verified" : "not verified"}</b> · Verified trucks & equipment: <b>{p.verified_assets}</b></div>
    {t.label === "New" && <div className="tiny muted">New on HeyBigTruck (fewer than 3 jobs): missing parts count as neutral until there's data.</div>}
  </div>;
}

/** F3: the customer's tap answers, shown to providers. */
export function IntakeView({ intake }: { intake?: any }) {
  if (!intake || (!intake.symptoms?.length && intake.canMove == null && intake.loaded == null && intake.safeSpot == null)) return null;
  const yn = (v: boolean | null | undefined) => v == null ? "?" : v ? "yes" : "no";
  return <div className="small" style={{ margin: ".25rem 0" }}>
    {intake.symptoms?.length > 0 && <div className="chips" style={{ marginBottom: ".25rem" }}>{intake.symptoms.map((x: string) => <span key={x} className="chip on" style={{ cursor: "default" }}>{x}</span>)}</div>}
    <span className="muted">Moves on its own: <b>{yn(intake.canMove)}</b> · Loaded: <b>{yn(intake.loaded)}</b> · Driver safe: <b>{yn(intake.safeSpot)}</b></span>
  </div>;
}

export function PhotoUpload({ value, onChange, max = 6, accept = "image/*" }: { value: number[]; onChange: (ids: number[]) => void; max?: number; accept?: string }) {
  const [busy, setBusy] = useState(false);
  return <div>
    <div className="photo-row">{value.map((id) => <img key={id} src={`/api/files/${id}`} alt="Uploaded" />)}</div>
    {value.length < max && <label className="btn btn-sm" style={{ marginTop: ".4rem", display: "inline-flex" }}>
      {busy ? "Uploading…" : "+ Add photo"}
      <input type="file" accept={accept} hidden onChange={async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        setBusy(true);
        try { const r = await uploadFile(f); onChange([...value, r.id]); } catch (err: any) { toast(err.message); } finally { setBusy(false); e.target.value = ""; }
      }} /></label>}
  </div>;
}

