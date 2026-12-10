import { useState } from "react";
import { Link } from "react-router-dom";
import { del, post, usd, when } from "../../api";
import { useApi } from "../../hooks";
import { useAuth } from "../../auth";
import { SERVICES } from "../../../../shared/constants";
import { Action, Empty, ErrorBox, Loading, PriceBreakdown, serviceLabel, toast } from "../../components/ui";

const can = (role: string | null | undefined, ...roles: string[]) => role === "owner" || roles.includes(role ?? "");
const dollarsToCents = (v: string) => Math.round(Number(v) * 100);
const isoOrNull = (v: string) => (v ? new Date(v + "T00:00:00").toISOString() : null);

/* ------------------------------ V20 Discounts ------------------------------ */
export function Discounts() {
  const { me } = useAuth();
  const editable = can(me?.admin_role, "finance", "operations");
  const { data, loading, error, reload } = useApi<any[]>("/admin/discounts");
  const providers = useApi<any[]>("/admin/providers?status=approved");
  const customers = useApi<any[]>("/admin/customers");
  const blank = { scope: "provider", providerId: "", customerId: "", kind: "percent", value: "10", services: [] as string[], label: "", note: "", startsAt: "", endsAt: "" };
  const [f, setF] = useState(blank);
  const set = (k: string, v: any) => setF({ ...f, [k]: v });

  return <div className="page wide"><h1>Discounts</h1>
    <p className="small muted">Discounts are shown to customers and <b>paid by the provider</b> (taken off the provider payout). The provider sees every discount before accepting a job.
      Customer discounts only apply with providers that have “Customer discounts” ticked on the <Link to="/admin/providers">Providers</Link> page. Removing a discount never changes a quote already sent.</p>

    {editable && <div className="card" style={{ maxWidth: 720, marginBottom: "1rem" }}><h3>Add a discount</h3>
      <div className="row wrap" style={{ gap: ".75rem" }}>
        <div className="field grow"><label>Who gets it</label><select value={f.scope} onChange={(e) => set("scope", e.target.value)}><option value="provider">A provider's customers (provider promo)</option><option value="customer">One customer (e.g. fleet rate)</option></select></div>
        {f.scope === "provider"
          ? <div className="field grow"><label>Provider</label><select value={f.providerId} onChange={(e) => set("providerId", e.target.value)} aria-label="Provider"><option value="">Pick a provider</option>{providers.data?.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.city}</option>)}</select></div>
          : <div className="field grow"><label>Customer</label><select value={f.customerId} onChange={(e) => set("customerId", e.target.value)} aria-label="Customer"><option value="">Pick a customer</option>{customers.data?.map((u) => <option key={u.id} value={u.id}>{u.name}{u.company ? ` · ${u.company}` : ""}</option>)}</select></div>}
      </div>
      <div className="row wrap" style={{ gap: ".75rem" }}>
        <div className="field"><label>Type</label><select value={f.kind} onChange={(e) => set("kind", e.target.value)}><option value="percent">% off</option><option value="amount">$ off</option></select></div>
        <div className="field"><label>{f.kind === "percent" ? "Percent off" : "Dollars off"}</label><input type="number" min={0} step={f.kind === "percent" ? 1 : 5} value={f.value} onChange={(e) => set("value", e.target.value)} /></div>
        <div className="field"><label>Starts (optional)</label><input type="date" value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} /></div>
        <div className="field"><label>Ends (optional)</label><input type="date" value={f.endsAt} onChange={(e) => set("endsAt", e.target.value)} /></div>
      </div>
      <div className="field"><label>Services (none ticked = all services)</label><div className="chips">{SERVICES.map((s) => <button type="button" key={s.id} className={`chip ${f.services.includes(s.id) ? "on" : ""}`}
        onClick={() => set("services", f.services.includes(s.id) ? f.services.filter((x) => x !== s.id) : [...f.services, s.id])}>{s.label}</button>)}</div></div>
      <div className="row wrap" style={{ gap: ".75rem" }}>
        <div className="field grow"><label>Label customers see (optional)</label><input maxLength={60} placeholder="e.g. 10% off this month" value={f.label} onChange={(e) => set("label", e.target.value)} /></div>
        <div className="field grow"><label>What was negotiated (admin only)</label><input maxLength={500} placeholder="e.g. Agreed with owner by phone, Dec slow month" value={f.note} onChange={(e) => set("note", e.target.value)} /></div>
      </div>
      <Action className="btn-dark" run={async () => {
        await post("/admin/discounts", {
          scope: f.scope, kind: f.kind,
          providerId: f.scope === "provider" && f.providerId ? Number(f.providerId) : undefined,
          customerId: f.scope === "customer" && f.customerId ? Number(f.customerId) : undefined,
          percent: f.kind === "percent" ? Number(f.value) : undefined,
          amountCents: f.kind === "amount" ? dollarsToCents(f.value) : undefined,
          services: f.services, label: f.label, note: f.note, startsAt: isoOrNull(f.startsAt), endsAt: isoOrNull(f.endsAt),
        });
        toast("Discount added"); setF(blank); reload();
      }}>Add discount</Action>
    </div>}

    <ErrorBox error={error} retry={reload} />
    {loading ? <Loading /> : !data?.length ? <Empty icon="🏷️" title="No discounts yet" /> : <div className="table-wrap"><table className="table"><thead><tr><th>Discount</th><th>Applies to</th><th>Services</th><th>Dates</th><th>Status</th><th></th></tr></thead><tbody>
      {data.map((d) => <tr key={d.id} style={{ opacity: d.active ? 1 : .55 }}>
        <td><b>{d.label || (d.kind === "percent" ? `${Number(d.percent)}% off` : `${usd(d.amount_cents)} off`)}</b><div className="tiny muted">{d.note}</div></td>
        <td className="small">{d.scope === "provider" ? <>Provider: <Link to={`/providers/${d.provider_id}`}>{d.provider_name}</Link></> : <>Customer: {d.customer_name}{d.customer_company ? ` (${d.customer_company})` : ""}</>}</td>
        <td className="small">{d.services.length ? d.services.map(serviceLabel).join(", ") : "All"}</td>
        <td className="tiny">{d.starts_at ? when(d.starts_at) : "now"} → {d.ends_at ? when(d.ends_at) : "no end"}</td>
        <td><span className={`badge ${d.live ? "good" : ""}`}>{d.live ? "live" : d.active ? "scheduled / ended" : "paused"}</span></td>
        <td>{editable && <div className="row wrap">
          <Action className="btn-sm" run={async () => { await post(`/admin/discounts/${d.id}/active`, { active: !d.active }); reload(); }}>{d.active ? "Pause" : "Resume"}</Action>
          <Action className="btn-sm btn-bad" confirm="Remove this discount? Quotes already sent keep their price." run={async () => { await del(`/admin/discounts/${d.id}`); reload(); }}>Remove</Action>
        </div>}</td></tr>)}
    </tbody></table></div>}
  </div>;
}

/* ------------------------------ V21b Markup & flat service fee ------------------------------ */
export function Markup() {
  const { me } = useAuth();
  const editable = can(me?.admin_role, "finance");
  const { data, loading, error, reload } = useApi<any[]>("/admin/markup");
  const providers = useApi<any[]>("/admin/providers?status=approved");
  const [f, setF] = useState({ scope: "global", service: "repair", providerId: "", percent: "8", fee: "15", note: "" });
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const [pv, setPv] = useState({ providerId: "", service: "repair", amount: "500" });
  const [preview, setPreview] = useState<any>(null);
  const active = data?.filter((m) => m.active) ?? [];

  return <div className="page wide"><h1>Markup & fees</h1>
    <p className="small muted">The platform markup is a % of the provider's quote <b>before</b> any discount, plus an optional flat fee. Customers see the all-in total first, then both as one "HeyBigTruck platform service fee" line. It is never called a convenience fee, so it can't be mistaken for a card surcharge.
      The provider still receives their full quote (minus any discount they fund). The most specific rule wins: provider → service → everyone. {editable ? "" : "Only Owner or Finance can change these."}</p>
    <div className="alert warn small">Check with counsel before launch: several US states (for example California) restrict fees that aren't shown up front. The app always shows the all-in price. (UNVERIFIED for each state.)</div>

    <div className="row wrap" style={{ alignItems: "flex-start", gap: "1rem" }}>
      <div className="grow" style={{ minWidth: 320 }}>
        <h3>Active rules</h3>
        <ErrorBox error={error} retry={reload} />
        {loading ? <Loading /> : !active.length ? <Empty title="No markup set">Customers pay the provider's quote only.</Empty> : <div className="table-wrap"><table className="table"><thead><tr><th>Applies to</th><th>Markup</th><th>Fee</th><th></th></tr></thead><tbody>
          {active.map((m) => <tr key={m.id}><td className="small"><b>{m.scope === "global" ? "Everyone (default)" : m.scope === "service" ? serviceLabel(m.service) : m.provider_name}</b><div className="tiny muted">{m.scope}{m.note ? ` · ${m.note}` : ""}</div></td>
            <td>{Number(m.percent)}%</td><td>{usd(m.fee_cents)}</td>
            <td>{editable && <Action className="btn-sm btn-bad" confirm="Remove this rule? New quotes fall back to the next rule." run={async () => { await del(`/admin/markup/${m.id}`); reload(); }}>Remove</Action>}</td></tr>)}
        </tbody></table></div>}
        {editable && <div className="card" style={{ marginTop: "1rem" }}><h3>Set a rule</h3>
          <div className="row wrap" style={{ gap: ".75rem" }}>
            <div className="field"><label>Applies to</label><select value={f.scope} onChange={(e) => set("scope", e.target.value)}><option value="global">Everyone (default)</option><option value="service">One service</option><option value="provider">One provider</option></select></div>
            {f.scope === "service" && <div className="field"><label>Service</label><select value={f.service} onChange={(e) => set("service", e.target.value)}>{SERVICES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>}
            {f.scope === "provider" && <div className="field grow"><label>Provider</label><select value={f.providerId} onChange={(e) => set("providerId", e.target.value)} aria-label="Provider"><option value="">Pick a provider</option>{providers.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>}
            <div className="field"><label>Markup %</label><input type="number" min={0} max={50} step={0.5} value={f.percent} onChange={(e) => set("percent", e.target.value)} /></div>
            <div className="field"><label>Flat service fee ($)</label><input type="number" min={0} step={1} value={f.fee} onChange={(e) => set("fee", e.target.value)} /></div>
          </div>
          <div className="field"><label>Note (admin only)</label><input maxLength={500} value={f.note} onChange={(e) => set("note", e.target.value)} /></div>
          <Action className="btn-dark" run={async () => {
            await post("/admin/markup", { scope: f.scope, service: f.scope === "service" ? f.service : undefined, providerId: f.scope === "provider" && f.providerId ? Number(f.providerId) : undefined,
              percent: Number(f.percent), feeCents: dollarsToCents(f.fee), note: f.note });
            toast("Saved. Applies to new quotes."); reload();
          }}>Save rule</Action>
        </div>}
      </div>

      <div className="card grow" style={{ minWidth: 300 }}><h3>Price check</h3>
        <p className="tiny muted">See what a customer would pay for a quote, with today's markup and the provider's discounts.</p>
        <div className="field"><label>Provider</label><select value={pv.providerId} onChange={(e) => setPv({ ...pv, providerId: e.target.value })} aria-label="Preview provider"><option value="">Pick a provider</option>{providers.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div className="row" style={{ gap: ".75rem" }}>
          <div className="field grow"><label>Service</label><select value={pv.service} onChange={(e) => setPv({ ...pv, service: e.target.value })}>{SERVICES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
          <div className="field grow"><label>Quote ($)</label><input type="number" min={1} value={pv.amount} onChange={(e) => setPv({ ...pv, amount: e.target.value })} /></div>
        </div>
        <Action className="btn" disabled={!pv.providerId} run={async () => setPreview(await post("/admin/markup/preview", { providerId: Number(pv.providerId), service: pv.service, amountCents: dollarsToCents(pv.amount) }))}>Check price</Action>
        {preview && <div style={{ marginTop: ".75rem" }}><PriceBreakdown b={preview} view="admin" /></div>}
      </div>
    </div>
  </div>;
}

/* ------------------------------ Payments ------------------------------ */
export function Payments() {
  const { data, loading, error, reload } = useApi<any>("/admin/payments", ["request"]);
  return <div className="page wide"><h1>Payments</h1>
    <p className="small muted">Job payments made with Protected Payment (card, Apple Pay, Google Pay, bank, fleet money codes, splits). Demo payments are simulated: nothing is charged and no card or bank data is stored.</p>
    <ErrorBox error={error} retry={reload} />
    {loading || !data ? <Loading /> : <>
      <div className="kpis">
        <div className="kpi"><div className="v">{usd(data.totals.gross)}</div><div className="l">Paid by customers 30d</div></div>
        <div className="kpi"><div className="v">{usd(data.totals.platform)}</div><div className="l">HeyBigTruck markup + fees</div></div>
        <div className="kpi"><div className="v">{usd(data.totals.payouts)}</div><div className="l">Provider payouts</div></div>
        <div className="kpi"><div className="v">{usd(data.totals.discounts)}</div><div className="l">Discounts (provider funded)</div></div>
        <div className="kpi"><div className="v">{data.totals.n}</div><div className="l">Payments 30d</div></div>
      </div>
      <MoneyCodes rows={data.rows.filter((p: any) => p.status === "pending_verification")} canSee={data.can_see_codes} reload={reload} />
      {!data.rows.length ? <Empty icon="💳" title="No payments yet" /> : <div className="table-wrap" style={{ marginTop: "1rem" }}><table className="table"><thead><tr><th>When</th><th>Job</th><th>Customer</th><th>Provider</th><th>Paid</th><th>Method</th><th>Discount</th><th>Platform</th><th>Payout</th></tr></thead><tbody>
        {data.rows.map((p: any) => <tr key={p.id}><td className="small">{when(p.created_at)}</td><td className="small"><Link to={`/admin/requests/${p.request_id}`}>#{p.request_id}</Link> {serviceLabel(p.service)}</td>
          <td className="small">{p.customer_name}</td><td className="small">{p.provider_name}</td><td className="bold">{usd(p.total_cents)}</td>
          <td className="small">{p.card_brand}{p.payer === "dispatcher" ? " · dispatcher" : ""}{p.status !== "paid" ? <> <span className="badge warn">{p.status.replace("_", " ")}</span></> : null}</td>
          <td className="small">{p.discount_cents ? `−${usd(p.discount_cents)}` : "—"}</td><td className="small">{usd(p.platform_cents)}</td><td className="small">{usd(p.provider_payout_cents)}{p.simulated && <> <span className="badge">test</span></>}</td></tr>)}
      </tbody></table></div>}
    </>}
  </div>;
}

/** H16: fleet money codes wait here until Finance confirms each one with Comdata, EFS or WEX. */
function MoneyCodes({ rows, canSee, reload }: { rows: any[]; canSee: boolean; reload: () => void }) {
  const [notes, setNotes] = useState<Record<number, string>>({});
  if (!rows.length) return null;
  return <div className="card stack" style={{ marginTop: "1rem", borderColor: "var(--warn)" }}>
    <h3 style={{ margin: 0 }}>Money codes to check ({rows.length})</h3>
    <p className="small muted" style={{ margin: 0 }}>Call or log in to the issuer and confirm the code and amount before you mark it checked. The provider isn't paid until you do. {canSee ? "The full code is wiped once you decide." : "Only Owner and Finance see full codes."}</p>
    {rows.map((p) => <div key={p.id} className="row wrap between" style={{ borderTop: "1px solid var(--line)", paddingTop: ".5rem", gap: ".5rem" }}>
      <div className="small"><Link to={`/admin/requests/${p.request_id}`}>#{p.request_id}</Link> · <b>{usd(p.total_cents)}</b> · {p.card_brand}{p.payer === "dispatcher" ? ` · dispatcher ${p.payer_name}` : ""}
        {p.parts?.length > 1 && <div className="tiny muted">{p.parts.map((x: any) => `${x.label} ${usd(x.cents)}`).join(" + ")}</div>}
        <div>Code: <b style={{ fontFamily: "monospace" }}>{canSee ? p.money_code : "••••" + p.card_last4}</b></div></div>
      {canSee && <div className="row wrap" style={{ gap: ".4rem" }}>
        <input aria-label="Reason if rejected" placeholder="Reason if rejected" value={notes[p.id] ?? ""} onChange={(e) => setNotes({ ...notes, [p.id]: e.target.value })} style={{ width: 180 }} />
        <Action className="btn-good btn-sm" run={async () => { await post(`/admin/payments/${p.id}/money-code`, { decision: "verified" }); toast("Code checked. Marked paid."); reload(); }}>Checked, it's good</Action>
        <Action className="btn-bad btn-sm" disabled={(notes[p.id] ?? "").trim().length < 3} run={async () => { await post(`/admin/payments/${p.id}/money-code`, { decision: "rejected", note: notes[p.id] }); toast("Rejected. The driver can pay another way."); reload(); }}>Reject</Action></div>}
    </div>)}
  </div>;
}
