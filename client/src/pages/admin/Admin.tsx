import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { money, post, put, ago, usd, when } from "../../api";
import { useApi } from "../../hooks";
import { useAuth } from "../../auth";
import { Action, Empty, ErrorBox, Loading, MapView, serviceLabel, Stars, StatusBadge, Timeline, toast, Chat, PriceBreakdown, IntakeView } from "../../components/ui";

const can = (role: string | null | undefined, ...roles: string[]) => role === "owner" || roles.includes(role ?? "");

export function Overview() {
  const { data: k, loading, error } = useApi<any>("/admin/overview", ["request", "report"]);
  if (loading) return <div className="page wide"><Loading /></div>;
  if (error || !k) return <div className="page wide"><ErrorBox error={error} /></div>;
  return <div className="page wide">
    <h1>Overview</h1>
    <div className="kpis">
      <div className="kpi"><div className="v">{k.requests_today}</div><div className="l">Requests 24h</div></div>
      <div className="kpi"><div className="v">{k.open_now}</div><div className="l">Open now</div></div>
      <div className="kpi"><div className="v">{k.accept_rate ?? "—"}%</div><div className="l">Accept rate 30d</div></div>
      <div className="kpi"><div className="v">{k.avg_accept_minutes ?? "—"}m</div><div className="l">Avg time to accept</div></div>
      <div className="kpi"><div className="v">{money(k.mrr_cents)}</div><div className="l">MRR (paying)</div></div>
      <div className="kpi"><div className="v">{k.on_trial}</div><div className="l">On free trial</div></div>
      <div className="kpi"><div className="v">{money(k.platform_30d_cents)}</div><div className="l">Commission 30d</div></div>
      <div className="kpi"><div className="v">{k.to_verify}</div><div className="l">To verify</div></div>
      <div className="kpi"><div className="v">{k.flags_7d}</div><div className="l">Flags 7d</div></div>
    </div>
    <div className="row wrap" style={{ margin: "1rem 0", gap: ".75rem" }}>
      {k.pending_providers > 0 && <Link to="/admin/providers?status=pending" className="alert warn" style={{ margin: 0 }}>{k.pending_providers} provider{k.pending_providers > 1 ? "s" : ""} waiting for approval →</Link>}
      {k.to_verify > 0 && <Link to="/admin/verification" className="alert warn" style={{ margin: 0 }}>{k.to_verify} truck, equipment or document check{k.to_verify > 1 ? "s" : ""} waiting →</Link>}
      {k.flags_7d > 0 && <Link to="/admin/flags" className="alert warn" style={{ margin: 0 }}>{k.flags_7d} flag{k.flags_7d > 1 ? "s" : ""} this week (off-app chat, far pins, mismatches) →</Link>}
      {k.open_reports > 0 && <Link to="/admin/reports" className="alert error" style={{ margin: 0 }}>{k.open_reports} fake-request report{k.open_reports > 1 ? "s" : ""} to review →</Link>}
    </div>
    <div className="row wrap" style={{ alignItems: "stretch", gap: "1rem" }}>
      <div className="card grow"><h3>Approved providers by plan</h3>{k.tiers.map((t: any) => <div key={t.tier} className="row between small" style={{ padding: ".3rem 0" }}><span>{t.name}</span><b>{t.n}</b></div>)}</div>
      <div className="card grow"><h3>Requests by service (30 days)</h3>{k.byService.map((s: any) => <div key={s.service} className="row between small" style={{ padding: ".3rem 0" }}><span>{serviceLabel(s.service)}</span><b>{s.n}</b></div>)}</div>
    </div>
  </div>;
}

export function Providers() {
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "all";
  const [search, setSearch] = useState("");
  const { data, loading, error, reload } = useApi<any[]>(`/admin/providers?status=${status}&q=${encodeURIComponent(search)}`, ["business"]);
  return <div className="page wide">
    <h1>Providers</h1>
    <div className="row wrap" style={{ marginBottom: ".75rem" }}>
      <div className="chips">{["all", "pending", "approved", "suspended", "rejected"].map((s) => <button key={s} className={`chip ${status === s ? "on" : ""}`} onClick={() => setParams({ status: s })}>{s}</button>)}</div>
      <input style={{ maxWidth: 260 }} placeholder="Search name or city" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search providers" />
    </div>
    <ErrorBox error={error} retry={reload} />
    {loading ? <Loading /> : !data?.length ? <Empty title="No providers" /> : <div className="table-wrap"><table className="table"><thead><tr><th>Business</th><th>Status</th><th>Plan</th><th>Docs</th><th>Discounts</th><th>Rating</th><th>Actions</th></tr></thead><tbody>
      {data.map((p) => <tr key={p.id}>
        <td><Link to={`/providers/${p.id}`} className="bold">{p.name}</Link><div className="tiny muted">{p.business_type} · {p.city}, {p.state} · {p.owner_email}</div><div className="tiny muted">{p.categories.map(serviceLabel).join(", ") || "no services yet"}</div></td>
        <td><span className={`badge ${p.status === "approved" ? "good" : p.status === "pending" ? "warn" : "bad"}`}>{p.status}</span></td>
        <td><TierEdit p={p} canEdit={can(me?.admin_role, "finance", "operations")} onDone={reload} /></td>
        <td className="small"><span className={`badge ${p.docs_status === "approved" ? "good" : p.docs_status === "pending" ? "warn" : ""}`}>{p.docs_status}</span><br />{p.license_file ? <a href={`/api/files/${p.license_file}`} target="_blank">License</a> : "—"} · {p.insurance_file ? <a href={`/api/files/${p.insurance_file}`} target="_blank">GL</a> : "—"}{p.garagekeepers_file ? <> · <a href={`/api/files/${p.garagekeepers_file}`} target="_blank">Garagekeepers</a></> : null}{p.on_hook_file ? <> · <a href={`/api/files/${p.on_hook_file}`} target="_blank">On-hook</a></> : null}
          <div className="tiny muted">{p.verified_assets} verified truck/equipment</div></td>
        <td className="small"><label className="check" title="Honor customer-side discounts (the provider pays for them)">
            <input type="checkbox" aria-label={`Customer discounts for ${p.name}`} checked={p.accepts_customer_discounts} disabled={!can(me?.admin_role, "finance", "operations")}
              onChange={async (e) => { try { await post(`/admin/providers/${p.id}/customer-discounts`, { enabled: e.target.checked }); reload(); } catch (x: any) { toast(x.message); } }} /> Customer discounts</label>
          <div className="tiny muted">{p.discounts ? <Link to="/admin/discounts">{p.discounts} active promo{p.discounts > 1 ? "s" : ""}</Link> : "no promo"}</div></td>
        <td><Stars value={p.rating} /><div className="tiny muted">{p.jobs_completed} jobs</div></td>
        <td>{can(me?.admin_role, "operations") && <div className="row wrap">
          {p.status !== "approved" && <Action className="btn-sm btn-good" run={async () => { await post(`/admin/providers/${p.id}/status`, { status: "approved" }); reload(); }}>Approve</Action>}
          {p.status === "pending" && <Action className="btn-sm btn-bad" confirm="Reject this provider?" run={async () => { await post(`/admin/providers/${p.id}/status`, { status: "rejected" }); reload(); }}>Reject</Action>}
          {p.status === "approved" && <Action className="btn-sm btn-bad" confirm="Suspend this provider? They stop getting alerts." run={async () => { await post(`/admin/providers/${p.id}/status`, { status: "suspended" }); reload(); }}>Suspend</Action>}
        </div>}</td>
      </tr>)}</tbody></table></div>}
  </div>;
}

function TierEdit({ p, canEdit, onDone }: { p: any; canEdit: boolean; onDone: () => void }) {
  if (!canEdit) return <span className="small">{p.tier} · {p.subscription}</span>;
  const save = async (tier: string, subscription: string) => { try { await post(`/admin/providers/${p.id}/tier`, { tier, subscription }); onDone(); } catch (e: any) { toast(e.message); } };
  return <div className="stack" style={{ gap: ".25rem" }}>
    <select aria-label="Plan" className="btn-sm" value={p.tier} onChange={(e) => save(e.target.value, p.subscription)}><option value="basic">Basic</option><option value="pro">Pro</option><option value="premium">Premium</option></select>
    <select aria-label="Subscription" className="btn-sm" value={p.subscription} onChange={(e) => save(p.tier, e.target.value)}><option value="trial">trial</option><option value="active">active</option><option value="past_due">past due</option><option value="cancelled">cancelled</option></select>
  </div>;
}

export function Requests() {
  const [status, setStatus] = useState("all");
  const { data, loading, error, reload } = useApi<any[]>(`/admin/requests?status=${status}`, ["request"]);
  return <div className="page wide">
    <h1>Requests</h1>
    <div className="chips" style={{ marginBottom: ".75rem" }}>{["all", "open", "accepted", "on_the_way", "in_progress", "done", "expired", "cancelled"].map((s) => <button key={s} className={`chip ${status === s ? "on" : ""}`} onClick={() => setStatus(s)}>{s.replace(/_/g, " ")}</button>)}</div>
    <ErrorBox error={error} retry={reload} />
    {loading ? <Loading /> : !data?.length ? <Empty title="No requests" /> : <>
      <MapView pins={data.slice(0, 150).map((r) => ({ lat: r.lat, lng: r.lng, label: `#${r.id} ${serviceLabel(r.service)} · ${r.status}`, color: r.status === "open" ? "#B91C1C" : r.status === "done" ? "#15803D" : "#F2A900" }))} />
      <div className="table-wrap" style={{ marginTop: "1rem" }}><table className="table"><thead><tr><th>#</th><th>Request</th><th>Customer</th><th>Status</th><th>Provider</th><th>Posted</th></tr></thead><tbody>
        {data.map((r) => <tr key={r.id}><td><Link to={`/admin/requests/${r.id}`}>#{r.id}</Link></td>
          <td>{serviceLabel(r.service)} · {r.truck_type}{r.urgency === "urgent" && <> <span className="badge urgent">urgent</span></>}<div className="tiny muted">{r.mode === "direct" ? "direct" : `${r.offers} alerted`} · {r.address}</div></td>
          <td className="small">{r.customer_name}</td><td><StatusBadge status={r.status} /></td><td className="small">{r.provider_name ?? "—"}</td><td className="small">{ago(r.created_at)}</td></tr>)}
      </tbody></table></div></>}
  </div>;
}

export function RequestAdmin() {
  const { id } = useParams();
  const { me } = useAuth();
  const { data: r, loading, error, reload } = useApi<any>(`/admin/requests/${id}`, ["request"]);
  if (loading) return <div className="page wide"><Loading /></div>;
  if (error || !r) return <div className="page wide"><ErrorBox error={error} /></div>;
  return <div className="page wide">
    <Link to="/admin/requests" className="small">← Requests</Link>
    <div className="row between"><h1>#{r.id} · {serviceLabel(r.service)}</h1><StatusBadge status={r.status} /></div>
    <p className="small muted">{r.truck_type} · {r.truck_details} · {r.urgency} · {when(r.created_at)} · customer {r.customer_name} ({r.customer_phone})</p>
    <p>{r.description}</p>
    <IntakeView intake={r.intake} />
    {r.location_flag && <div className={`alert ${r.location_flag.startsWith("mismatch") ? "warn" : "info"} small`}>{r.location_flag.startsWith("mismatch") ? `⚠️ Pin was ${r.location_flag.split(":")[1]} miles from the customer's phone when posted.` : "The customer's phone didn't share GPS when posting (nothing to compare)."}</div>}
    {r.prep_items?.length > 0 && <p className="small"><b>Provider is bringing:</b> {r.prep_items.join(", ")}{r.prep_note ? ` · ${r.prep_note}` : ""}</p>}
    {r.arrived_at && <div className="row small" style={{ gap: ".75rem", marginBottom: ".5rem" }}>{r.arrival_photo && <img src={`/api/files/${r.arrival_photo}`} alt="Arrival" style={{ width: 110, height: 80, objectFit: "cover", borderRadius: 8 }} />}
      <span>Arrived {when(r.arrived_at)} · customer check: <b>{r.customer_match == null ? "not answered" : r.customer_match ? "matches" : `does NOT match (${r.customer_match_note})`}</b></span></div>}
    <div className="row wrap" style={{ alignItems: "flex-start", gap: "1rem" }}>
      <div className="grow" style={{ minWidth: 300 }}><MapView pins={[{ lat: r.lat, lng: r.lng, label: "Truck", color: "#B91C1C" }, ...(r.device_lat != null ? [{ lat: r.device_lat, lng: r.device_lng, label: "Customer's phone when posting", color: "#64748B" }] : [])]} />
        <h2>Timeline</h2><div className="card"><Timeline events={r.events} /></div></div>
      <div className="grow" style={{ minWidth: 300 }}>
        <h3>Alerted providers</h3>
        {!r.offers.length ? <p className="small muted">No providers were alerted (none cover this spot).</p> : <div className="table-wrap"><table className="table"><tbody>{r.offers.map((o: any) => <tr key={o.provider_id}><td>{o.name}</td><td><span className="badge">{o.tier}</span></td><td className="small">{o.distance_miles.toFixed(1)} mi</td><td><span className="badge">{o.status}</span></td></tr>)}</tbody></table></div>}
        {["open", "expired"].includes(r.status) && can(me?.admin_role, "operations", "support") && <>
          <h3 style={{ marginTop: "1rem" }}>Step in: assign to a provider</h3>
          <div className="list">{r.nearby.map((p: any) => <div key={p.id} className="row between card tight"><span>{p.name} <span className="badge">{p.tier}</span> <span className="small muted">{p.distance.toFixed(1)} mi</span></span>
            <Action className="btn-sm btn-dark" confirm={`Assign to ${p.name}?`} run={async () => { await post(`/admin/requests/${r.id}/assign`, { providerId: p.id }); toast("Assigned"); reload(); }}>Assign</Action></div>)}</div></>}
      </div>
    </div>
    {r.accepted_provider_id && <div className="row wrap" style={{ alignItems: "flex-start", gap: "1rem", marginTop: "1rem" }}>
      <div className="card grow" style={{ minWidth: 300 }}><h3>Quote & payment</h3>
        {!r.quotes.length ? <p className="small muted">No quote sent yet.</p> : <>
          <PriceBreakdown b={r.quotes[0]} view="admin" />
          <p className="tiny muted" style={{ marginTop: ".4rem" }}>Latest quote: {r.quotes[0].status} · {when(r.quotes[0].created_at)}{r.quotes.length > 1 ? ` · ${r.quotes.length - 1} earlier quote(s)` : ""}</p></>}
        {r.payment ? <div className={`alert ${r.payment.status === "pending_verification" ? "warn" : "ok"} small`}>{r.payment.status === "pending_verification" ? "Waiting for money code check: " : "Protected Payment: "}{usd(r.payment.total_cents)} · {r.payment.card_brand} ····{r.payment.card_last4}{r.payment.payer === "dispatcher" ? ` · paid by dispatcher ${r.payment.payer_name}` : ""}{r.payment.simulated ? " (simulated)" : ""}{r.payment.refunded_cents > 0 ? ` · refunded ${usd(r.payment.refunded_cents)}` : ""}</div>
          : <p className="small muted">Not paid yet.</p>}
      </div>
      <div className="grow" style={{ minWidth: 300 }}><Chat requestId={r.id} /></div></div>}
  </div>;
}

export function Customers() {
  const { me } = useAuth();
  const [search, setSearch] = useState("");
  const { data, loading, reload } = useApi<any[]>(`/admin/customers?q=${encodeURIComponent(search)}`);
  const [phone, setPhone] = useState("");
  return <div className="page wide">
    <h1>Customers</h1>
    <input style={{ maxWidth: 300, marginBottom: ".75rem" }} placeholder="Search name or phone" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search customers" />
    {loading ? <Loading /> : <div className="table-wrap"><table className="table"><thead><tr><th>Name</th><th>Phone</th><th>Requests</th><th>Reports</th><th>Joined</th><th></th></tr></thead><tbody>
      {data?.map((u) => <tr key={u.id}><td><b>{u.name}</b><div className="tiny muted">{u.company}</div></td><td className="small">{u.phone}</td><td>{u.requests}</td>
        <td>{u.reports ? <span className="badge bad">{u.reports}</span> : 0}</td><td className="small">{ago(u.created_at)}</td>
        <td>{can(me?.admin_role, "operations", "support") && (u.blocked
          ? <Action className="btn-sm" run={async () => { await post(`/admin/customers/${u.id}/block`, { blocked: false }); reload(); }}>Unblock</Action>
          : <Action className="btn-sm btn-bad" confirm={`Block ${u.name}? Their phone number can't be used again.`} run={async () => { await post(`/admin/customers/${u.id}/block`, { blocked: true, reason: "Blocked by admin" }); reload(); }}>Block</Action>)}</td></tr>)}
    </tbody></table></div>}
    {can(me?.admin_role, "operations", "support") && <div className="card" style={{ marginTop: "1rem", maxWidth: 480 }}><h3>Block a phone number</h3>
      <div className="row"><input placeholder="(214) 555-0100" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Phone to block" />
        <Action className="btn-bad" run={async () => { await post("/admin/blocked-phones", { phone, reason: "Blocked by admin" }); toast("Blocked"); setPhone(""); }}>Block</Action></div></div>}
  </div>;
}

export function Reports() {
  const { me } = useAuth();
  const { data, loading, reload } = useApi<any[]>("/admin/reports", ["report"]);
  return <div className="page wide">
    <h1>Fake-request reports</h1>
    <p className="small muted">Fake-request reports from providers. Uphold a report to confirm it, then block the customer if needed. Money problems on paid jobs go to <Link to="/admin/disputes">Disputes</Link> (Dispute & Refund Policy).</p>
    {loading ? <Loading /> : !data?.length ? <Empty icon="✅" title="No reports" /> : <div className="list">{data.map((r) => <div key={r.id} className="card tight">
      <div className="row between"><span className="bold">{r.provider_name} reported {r.customer_name}</span><span className={`badge ${r.status === "open" ? "warn" : r.status === "upheld" ? "bad" : ""}`}>{r.status}</span></div>
      <div className="small">{r.reason}</div><div className="tiny muted"><Link to={`/admin/requests/${r.request_id}`}>Request #{r.request_id}</Link> · {serviceLabel(r.service)} · {r.customer_phone} · {ago(r.created_at)}</div>
      {r.status === "open" && can(me?.admin_role, "operations", "support") && <div className="row wrap" style={{ marginTop: ".5rem" }}>
        <Action className="btn-sm btn-bad" run={async () => { await post(`/admin/reports/${r.id}`, { status: "upheld" }); reload(); }}>Uphold</Action>
        <Action className="btn-sm" run={async () => { await post(`/admin/reports/${r.id}`, { status: "dismissed" }); reload(); }}>Dismiss</Action>
        {!r.customer_blocked && <Action className="btn-sm btn-bad" confirm={`Block ${r.customer_name}?`} run={async () => { await post(`/admin/customers/${r.customer_id}/block`, { blocked: true, reason: `Report #${r.id}` }); await post(`/admin/reports/${r.id}`, { status: "upheld" }); reload(); }}>Uphold + block customer</Action>}
      </div>}
    </div>)}</div>}
  </div>;
}

export function Reviews() {
  const { me } = useAuth();
  const { data, loading, reload } = useApi<any[]>("/admin/reviews", ["review"]);
  const [hiding, setHiding] = useState<number | null>(null); const [why, setWhy] = useState("");
  return <div className="page wide"><h1>Reviews</h1>
    {loading ? <Loading /> : <div className="list">{data?.map((r) => <div key={r.id} className="card tight" style={{ opacity: r.hidden ? .55 : 1 }}>
      <div className="row between"><span className="bold">{r.customer_name} → {r.provider_name}</span><Stars value={(r.speed + r.price + r.quality + r.communication) / 4} /></div>
      <div className="small">{r.body || <i className="muted">No comment</i>}</div>
      {r.reply && <div className="small muted">Provider reply: {r.reply}</div>}
      <div className="row between"><span className="tiny muted">{when(r.created_at)}{r.hidden ? ` · hidden: ${r.hide_reason || "no reason recorded"}` : ""}</span>
        {can(me?.admin_role, "support", "operations") && (r.hidden
          ? <Action className="btn-sm" run={async () => { await post(`/admin/reviews/${r.id}/hide`, { hidden: false }); reload(); }}>Show</Action>
          : hiding === r.id ? null : <button className="btn btn-sm" onClick={() => { setHiding(r.id); setWhy(""); }}>Hide…</button>)}</div>
      {hiding === r.id && <div className="row" style={{ marginTop: ".4rem" }}><input aria-label="Why hide" placeholder="Why? e.g. customer demanded money to remove it (proof in chat)" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={300} />
        <Action className="btn-bad btn-sm" disabled={why.trim().length < 5} run={async () => { await post(`/admin/reviews/${r.id}/hide`, { hidden: true, reason: why }); setHiding(null); reload(); }}>Hide review</Action>
        <button className="btn btn-sm" onClick={() => setHiding(null)}>Cancel</button></div>}
    </div>)}</div>}
  </div>;
}

export function Plans() {
  const { me } = useAuth();
  const { data, reload } = useApi<any[]>("/admin/plans");
  const [edit, setEdit] = useState<Record<string, any>>({});
  useEffect(() => { if (data) setEdit(Object.fromEntries(data.map((p) => [p.tier, { name: p.name, priceCents: p.price_cents, radiusMiles: p.radius_miles, maxCategories: p.max_categories,
    alertDelayUrgentSec: p.alert_delay_urgent_sec, alertDelayPlannedSec: p.alert_delay_planned_sec, badge: p.badge }]))); }, [data]);
  const editable = can(me?.admin_role, "finance");
  return <div className="page wide"><h1>Plans & pricing</h1>
    <p className="small muted">Demo prices ($100–$450). Final pricing is not decided — change it here any time. {editable ? "" : "Only Owner or Finance can edit."}</p>
    <div className="row wrap" style={{ alignItems: "stretch", gap: "1rem" }}>{data?.map((p) => { const e = edit[p.tier]; if (!e) return null; const set = (k: string, v: any) => setEdit({ ...edit, [p.tier]: { ...e, [k]: v } });
      return <div key={p.tier} className="card grow" style={{ minWidth: 240 }}><fieldset disabled={!editable} style={{ border: "none", padding: 0, margin: 0 }}>
        <div className="field"><label>Name</label><input value={e.name} onChange={(x) => set("name", x.target.value)} /></div>
        <div className="field"><label>Price per month (USD)</label><input type="number" min={0} value={e.priceCents / 100} onChange={(x) => set("priceCents", Math.round(Number(x.target.value) * 100))} /></div>
        <div className="field"><label>Max service area (miles)</label><input type="number" value={e.radiusMiles} onChange={(x) => set("radiusMiles", Number(x.target.value))} /></div>
        <div className="field"><label>Max categories (99 = all)</label><input type="number" value={e.maxCategories} onChange={(x) => set("maxCategories", Number(x.target.value))} /></div>
        <div className="field"><label>Alert delay, urgent (seconds)</label><input type="number" value={e.alertDelayUrgentSec} onChange={(x) => set("alertDelayUrgentSec", Number(x.target.value))} /></div>
        <div className="field"><label>Alert delay, planned (seconds)</label><input type="number" value={e.alertDelayPlannedSec} onChange={(x) => set("alertDelayPlannedSec", Number(x.target.value))} /></div>
        <label className="check field"><input type="checkbox" checked={e.badge} onChange={(x) => set("badge", x.target.checked)} /> Preferred badge and top placement</label>
        {editable && <Action className="btn-dark btn-block" run={async () => { await put(`/admin/plans/${p.tier}`, e); toast("Saved"); reload(); }}>Save {e.name}</Action>}
      </fieldset></div>; })}</div>
  </div>;
}

export function Staff() {
  const { me } = useAuth();
  const { data, reload } = useApi<any[]>("/admin/staff");
  return <div className="page wide"><h1>Staff & roles</h1>
    <p className="small muted">Owner: everything. Operations: approve providers, assign requests, block customers. Support: reports, reviews, assign. Finance: plans, markup and fees, discounts. Operations can also add discounts.</p>
    <div className="table-wrap"><table className="table"><tbody>{data?.map((u) => <tr key={u.id}><td><b>{u.name}</b><div className="tiny muted">{u.email}</div></td>
      <td>{me?.admin_role === "owner" && u.id !== me.id ? <select className="btn-sm" value={u.admin_role} onChange={async (e) => { try { await post(`/admin/staff/${u.id}/role`, { role: e.target.value }); reload(); } catch (x: any) { toast(x.message); } }}>
        {["owner", "operations", "support", "finance"].map((r) => <option key={r}>{r}</option>)}</select> : <span className="badge">{u.admin_role}</span>}</td></tr>)}</tbody></table></div>
  </div>;
}

export function Audit() {
  const { data, loading } = useApi<any[]>("/admin/audit");
  return <div className="page wide"><h1>Audit log</h1>
    {loading ? <Loading /> : <div className="table-wrap"><table className="table"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Details</th></tr></thead><tbody>
      {data?.map((a) => <tr key={a.id}><td className="small">{when(a.created_at)}</td><td className="small">{a.actor_name ?? "system"}</td><td className="small bold">{a.action}</td><td className="small">{a.target}</td><td className="tiny muted">{JSON.stringify(a.details)}</td></tr>)}
    </tbody></table></div>}
  </div>;
}

const SWITCHES: [string, string, string][] = [
  ["payments_enabled", "In-app job payment", "Customers approve and pay the provider's quote in the app. Off: quotes stay on record, providers can close jobs without in-app payment."],
  ["discounts_enabled", "Discounts", "Provider and customer discounts show and apply at payment. Off: all discounts are hidden and not applied (nothing is deleted)."],
  ["markup_enabled", "HeyBigTruck commission", "HeyBigTruck's % is taken from the provider's payout on new quotes. Customers never pay a fee. Off: providers keep the full price on new quotes (sent quotes keep their split)."],
  ["trip_fee_enabled", "Trip fee on late cancels (S6)", "Off by default. On: customers who cancel after the provider is on the way see and are recorded for the trip fee below (charged once real payments go live)."],
  ["subscriptions_enabled", "Provider monthly plans (D1)", "Off for the pilot: every provider is on the $0 plan, with no subscription check and no plan caps on services or area. HeyBigTruck earns only its commission on jobs paid in the app. Keep this off: monthly plans are not part of the business model (Kris, Dec 11). On: Basic / Pro / Premium prices show and providers can switch plans."],
  ["extra_services_enabled", "Parts, rental and financing (D3)", "Off for the pilot: customers see Repair, Tires and Towing only. On: the Phase 2 services come back (nothing was deleted). Owner or Operations."],
  ["sms_alerts_enabled", "Urgent-request texts to providers (H17)", "Texts go only to provider staff who opted in. Live sending needs Twilio and A2P 10DLC registration. Owner or Operations."],
];
const OPS_SWITCHES = ["extra_services_enabled", "sms_alerts_enabled"];

/** S3-S10 limits: [key, label, help, min, max, step]. Owner or Operations. */
const LIMITS: [string, string, string, number, number, number][] = [
  ["gps_max_mph", "Ignore live-location jumps faster than (mph)", "S3: such pings are dropped; 2 or more raise a flag. One bad ping is normal in dead zones.", 60, 300, 1],
  ["arrival_max_miles", "Arrival farther than (miles) from the pin is flagged", "S4: the customer and staff see it. It never blocks the job.", 0.1, 10, 0.1],
  ["late_cancel_limit", "Late cancels in 30 days before a customer is limited to 1 active request", "S6: a late cancel is one made after the provider is on the way.", 1, 20, 1],
  ["price_jump_percent", "Warn the customer when a new quote is this % above the first", "S7: the customer must approve the new price; staff get a flag.", 5, 200, 1],
];

export function Settings() {
  const { me, config, refresh } = useAuth();
  const { data, reload } = useApi<any>("/admin/settings");
  const money = can(me?.admin_role, "finance"), safety = can(me?.admin_role, "operations");
  const save = async (body: object) => { try { await put("/admin/settings", body); toast("Saved"); reload(); refresh(); } catch (e: any) { toast(e.message); } };
  const meta = (k: string) => data?.meta?.find((m: any) => m.key === k);
  return <div className="page wide"><h1>Settings</h1>
    <div className="card stack" style={{ maxWidth: 640 }}>
      <h3 style={{ margin: 0 }}>Feature switches</h3>
      <p className="small muted" style={{ margin: 0 }}>Take effect immediately for everyone. Every change is in the audit log. Owner or Finance can change these.</p>
      {data && SWITCHES.map(([k, label, help]) => <div key={k} className="row between" style={{ alignItems: "flex-start", gap: "1rem", borderTop: "1px solid var(--line)", paddingTop: ".6rem" }}>
        <div><div className="bold">{label}</div><div className="small muted">{help}</div>{meta(k)?.updated_by_name && <div className="tiny muted">Changed by {meta(k).updated_by_name} · {when(meta(k).updated_at)}</div>}</div>
        <label className="check" style={{ whiteSpace: "nowrap" }}><input type="checkbox" checked={!!data.values[k]} disabled={OPS_SWITCHES.includes(k) ? !safety : !money} onChange={(e) => save({ [k]: e.target.checked })} /> {data.values[k] ? "On" : "Off"}</label>
      </div>)}
    </div>
    <div className="card stack" style={{ maxWidth: 640, marginTop: "1rem" }}>
      <h3 style={{ margin: 0 }}>Safety limits</h3>
      <p className="small muted" style={{ margin: 0 }}>Owner or Operations can change these.</p>
      {data && <>
        <div className="row between"><div><div className="bold small">Flag pins farther than (miles) from the customer's phone</div><div className="tiny muted">Flags only; providers are warned and staff see it under Flags.</div></div>
          <input type="number" min={1} max={500} style={{ width: 90 }} defaultValue={data.values.location_mismatch_miles} disabled={!safety} onBlur={(e) => Number(e.target.value) !== data.values.location_mismatch_miles && save({ location_mismatch_miles: Number(e.target.value) })} /></div>
        <div className="row between"><div><div className="bold small">Active requests allowed for a new account</div><div className="tiny muted">Accounts under 7 days old with no finished job. Others: 5.</div></div>
          <input type="number" min={1} max={5} style={{ width: 90 }} defaultValue={data.values.new_account_max_active} disabled={!safety} onBlur={(e) => Number(e.target.value) !== data.values.new_account_max_active && save({ new_account_max_active: Number(e.target.value) })} /></div>
      </>}
    </div>
    <div className="card stack" style={{ maxWidth: 640, marginTop: "1rem" }}>
      <h3 style={{ margin: 0 }}>Stress-test protections</h3>
      {data && <>
        {LIMITS.map(([k, label, help, min, max, step]) => <div key={k} className="row between"><div><div className="bold small">{label}</div><div className="tiny muted">{help}</div></div>
          <input type="number" aria-label={label} min={min} max={max} step={step} style={{ width: 90 }} defaultValue={data.values[k]} disabled={!safety}
            onBlur={(e) => Number(e.target.value) !== data.values[k] && save({ [k]: Number(e.target.value) })} /></div>)}
        <div className="row between"><div><div className="bold small">Trip fee amount ($)</div><div className="tiny muted">Only used when the trip fee switch is on. Owner or Finance.</div></div>
          <input type="number" aria-label="Trip fee amount" min={0} max={500} style={{ width: 90 }} defaultValue={data.values.trip_fee_cents / 100} disabled={!money}
            onBlur={(e) => Math.round(Number(e.target.value) * 100) !== data.values.trip_fee_cents && save({ trip_fee_cents: Math.round(Number(e.target.value) * 100) })} /></div>
        <div className="row between"><div><div className="bold small">Longest a payout can be held (hours)</div><div className="tiny muted">S10: after this the payout is released automatically, so honest providers aren't left waiting. Owner or Finance.</div></div>
          <input type="number" aria-label="Payout hold hours" min={1} max={168} style={{ width: 90 }} defaultValue={data.values.payout_hold_max_hours} disabled={!money}
            onBlur={(e) => Number(e.target.value) !== data.values.payout_hold_max_hours && save({ payout_hold_max_hours: Number(e.target.value) })} /></div>
        <div className="row between" style={{ borderTop: "1px solid var(--line)", paddingTop: ".6rem" }}><div><div className="bold small">Risk score enforcement (S10)</div>
          <div className="tiny muted">Watch only: scores are shown in Risk, nothing happens. Enforce: 70+ holds the provider's payout for review; 85+ stops NEW requests or accepts. Jobs under way are never stopped. Owner only.</div></div>
          <select aria-label="Risk mode" value={data.values.risk_mode} disabled={me?.admin_role !== "owner"} onChange={(e) => save({ risk_mode: e.target.value })}>
            <option value="shadow">Watch only</option><option value="enforce">Enforce</option></select></div>
        <div className="tiny muted">Scoring weights are edited on the <Link to="/admin/risk">Risk</Link> page.</div>
      </>}
    </div>
    <div className="card stack" style={{ maxWidth: 640, marginTop: "1rem" }}>
      <div><b>Environment:</b> {config.appEnv} {config.demoMode && <span className="badge warn">demo mode</span>}</div>
      <div className="small muted">Text codes: {config.demoMode ? "shown on screen (demo)" : "sent by text (Twilio)"} · Job payments: {config.demoMode ? "simulated (demo, no charges)" : "off until Stripe is connected"} · Maps: OpenStreetMap · Staff sign-in: code every time, 12-hour sessions</div>
      {config.demoMode && me?.admin_role === "owner" && <div><h3>Reset demo data</h3><p className="small muted">Wipes everything and reloads the sample data. Everyone gets signed out.</p>
        <Action className="btn-bad" confirm="Reset all demo data? This signs everyone out." run={async () => { await post("/admin/reset-demo"); location.href = "/signin"; }}>Reset demo data</Action></div>}
    </div>
    <DataRequests canDecide={safety} />
  </div>;
}

/** L4: privacy requests. Texas law: answer within 45 days. Customers' own deletions show here as done. */
function DataRequests({ canDecide }: { canDecide: boolean }) {
  const { data, reload } = useApi<any[]>("/admin/data-requests", ["privacy"]);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const decide = (id: number, status: "done" | "refused") => async () => { await post(`/admin/data-requests/${id}/decision`, { status, note: notes[id] ?? "" }); toast("Saved"); reload(); };
  const due = (d: string) => Math.ceil((new Date(d).getTime() + 45 * 864e5 - Date.now()) / 864e5);
  return <div className="card stack" style={{ maxWidth: 640, marginTop: "1rem" }}>
    <h3 style={{ margin: 0 }}>Privacy requests</h3>
    <p className="small muted" style={{ margin: 0 }}>Copy-of-data and delete requests. Answer within 45 days (Texas privacy law). Business deletions: close jobs and payouts first, then delete.</p>
    {!data?.length ? <div className="small muted">None yet.</div> : data.map((d) => <div key={d.id} className="row between wrap" style={{ borderTop: "1px solid var(--line)", paddingTop: ".5rem", gap: ".5rem" }}>
      <div><div className="bold small">{d.kind === "delete" ? "Delete account" : "Copy of data"} · {d.who || "unknown"} <span className={`badge ${d.status === "pending" ? "warn" : ""}`}>{d.status}</span></div>
        <div className="tiny muted">{when(d.created_at)}{d.status === "pending" ? ` · ${due(d.created_at)} days left` : d.done_by_name ? ` · by ${d.done_by_name}` : ""}{d.note ? ` · ${d.note}` : ""}</div></div>
      {d.status === "pending" && canDecide && <div className="row wrap">
        <input style={{ width: 160 }} placeholder="Note" aria-label="Note" value={notes[d.id] ?? ""} onChange={(e) => setNotes({ ...notes, [d.id]: e.target.value })} />
        <Action className="btn-good btn-sm" run={decide(d.id, "done")}>Mark done</Action>
        <Action className="btn-bad btn-sm" run={decide(d.id, "refused")}>Refuse</Action></div>}
    </div>)}
  </div>;
}

/* ----- D2 Dispute & Refund Policy queue ----- */
export function Disputes() {
  const { me } = useAuth();
  const { data, loading, error, reload } = useApi<any[]>("/admin/disputes", ["dispute", "request"]);
  const [form, setForm] = useState<Record<number, { note: string; dollars: string }>>({});
  const ok = can(me?.admin_role, "finance", "operations");
  const f = (id: number) => form[id] ?? { note: "", dollars: "" };
  const decide = (d: any, decision: string) => async () => {
    const v = f(d.id);
    await post(`/admin/disputes/${d.id}`, { decision, note: v.note, ...(decision === "refund_partial" ? { refundCents: Math.round(Number(v.dollars) * 100) } : {}) });
    toast("Decision saved"); reload();
  };
  return <div className="page wide"><h1>Disputes</h1>
    <p className="small muted">Dispute & Refund Policy: customers have 7 days after paying to open one. The provider's payout waits while it's open. Decide within 5 business days; both sides see your note. Demo: refunds are recorded, not sent.</p>
    <ErrorBox error={error} retry={reload} />
    {loading ? <Loading /> : !data?.length ? <Empty icon="⚖️" title="No disputes" /> : <div className="list">{data.map((d) => <div key={d.id} className="card stack">
      <div className="row between"><div className="bold">#{d.request_id} {serviceLabel(d.service)} · {d.customer_name} vs {d.provider_name}</div>
        <span className={`badge ${d.status === "open" ? "warn" : d.status === "denied" ? "" : "good"}`}>{d.status.replace("_", " ")}</span></div>
      <div className="small">Paid {usd(d.total_cents)} · {d.card_brand}{d.payer === "dispatcher" ? ` · dispatcher ${d.payer_name}` : ""}{d.unit_number ? ` · Unit ${d.unit_number}` : ""} · opened {ago(d.created_at)}</div>
      <div className="small"><b>{d.reason}:</b> {d.details}</div>
      <div className="small"><b>Provider's side:</b> {d.provider_response || <span className="muted">not answered yet</span>}</div>
      <Link className="small" to={`/admin/requests/${d.request_id}`}>Open the job (chat, photos, arrival check, quotes)</Link>
      {d.status !== "open" ? <div className="small muted">Decided {d.decided_at ? when(d.decided_at) : ""}: {d.refund_cents ? `refund ${usd(d.refund_cents)}` : "no refund"} · {d.decision_note}</div>
        : ok && <div className="stack">
          <textarea aria-label="Decision note" placeholder="Decision note (both sides see it)" value={f(d.id).note} onChange={(e) => setForm({ ...form, [d.id]: { ...f(d.id), note: e.target.value } })} maxLength={1000} />
          <div className="row wrap">
            <Action className="btn-good btn-sm" disabled={f(d.id).note.trim().length < 5} confirm={`Full refund of ${usd(d.total_cents)}?`} run={decide(d, "refund_full")}>Full refund</Action>
            <input aria-label="Partial refund dollars" type="number" min={1} step="0.01" placeholder="$" style={{ width: 90 }} value={f(d.id).dollars} onChange={(e) => setForm({ ...form, [d.id]: { ...f(d.id), dollars: e.target.value } })} />
            <Action className="btn-sm" disabled={f(d.id).note.trim().length < 5 || !Number(f(d.id).dollars)} run={decide(d, "refund_partial")}>Partial refund</Action>
            <Action className="btn-bad btn-sm" disabled={f(d.id).note.trim().length < 5} run={decide(d, "denied")}>No refund</Action></div></div>}
    </div>)}</div>}
  </div>;
}

/* ----- H17 texts log ----- */
export function Texts() {
  const { data, loading } = useApi<any[]>("/admin/sms");
  return <div className="page wide"><h1>Texts sent</h1>
    <p className="small muted">Every text the app sends: urgent-request alerts (only to provider staff who opted in) and dispatcher pay links. Demo: logged, not sent. Live sending needs Twilio and A2P 10DLC registration.</p>
    {loading ? <Loading /> : !data?.length ? <Empty icon="📱" title="No texts yet" /> : <div className="table-wrap"><table className="table"><thead><tr><th>When</th><th>To</th><th>Type</th><th>Message</th><th>Status</th></tr></thead><tbody>
      {data.map((x) => <tr key={x.id}><td className="small">{when(x.send_at)}</td><td className="small">{x.user_name ?? "Dispatcher"} {x.to_phone}</td><td className="small">{x.kind.replace("_", " ")}</td>
        <td className="small">{x.body}</td><td><span className="badge">{x.simulated ? "demo" : x.status}</span></td></tr>)}</tbody></table></div>}
  </div>;
}
