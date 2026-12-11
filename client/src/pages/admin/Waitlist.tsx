import { useState } from "react";
import { post, put, ago } from "../../api";
import { useApi } from "../../hooks";
import { useAuth } from "../../auth";
import { Action, Empty, ErrorBox, Loading, toast } from "../../components/ui";
import { CLIENT_ROLES, POLL, PROVIDER_ROLES, WAITLIST_SERVICES, type Side } from "../../../../shared/waitlist";

/* Admin > Waitlist (W7): sign-ups, poll results, "vote for your city", CSV export and the public page settings. */

const ROLE = Object.fromEntries([...CLIENT_ROLES, ...PROVIDER_ROLES].map((r) => [r.id, r.label]));
const SERVICE = Object.fromEntries(WAITLIST_SERVICES.map((s) => [s.id, s.label]));
const STATUSES = [["new", "New"], ["contacted", "Contacted"], ["qualified", "Qualified"], ["not_a_fit", "Not a fit"], ["removed", "Remove from list"]] as const;

function Bars({ title, counts, options }: { title: string; counts: Record<string, number>; options: { id: string; label: string }[] }) {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...Object.values(counts));
  return <div className="card tight stack" style={{ gap: ".4rem" }}>
    <div className="bold small">{title}</div>
    {!total ? <div className="tiny muted">No answers yet</div> : options.map((o) => <div key={o.id} style={{ display: "grid", gridTemplateColumns: "minmax(0,10em) minmax(0,1fr) 2.5em", gap: ".5rem", alignItems: "center" }}>
      <span className="tiny">{o.label}</span>
      <span style={{ height: 10, borderRadius: 5, background: "var(--line)" }}><span style={{ display: "block", height: 10, borderRadius: 5, width: `${((counts[o.id] ?? 0) / max) * 100}%`, background: "var(--accent)" }} /></span>
      <span className="tiny bold" style={{ textAlign: "right" }}>{counts[o.id] ?? 0}</span></div>)}
  </div>;
}

function SettingsCard({ s, reload }: { s: any; reload: () => void }) {
  const [f, setF] = useState({ ...s, metro_zip3: s.metro_zip3.join(", ") });
  const save = async () => {
    try {
      await put("/admin/waitlist/settings", { ...f, provider_goal: Number(f.provider_goal), count_threshold: Number(f.count_threshold),
        metro_zip3: String(f.metro_zip3).split(/[\s,]+/).filter(Boolean) });
      toast("Saved"); reload();
    } catch (e: any) { toast(e.message); }
  };
  return <div className="card stack" style={{ maxWidth: 640 }}>
    <h3 style={{ margin: 0 }}>Public page settings (Owner)</h3>
    <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">Launch metro name</span><input value={f.metro_name} onChange={(e) => setF({ ...f, metro_name: e.target.value })} /></label>
    <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">Metro ZIP prefixes (first 3 digits)</span><input value={f.metro_zip3} onChange={(e) => setF({ ...f, metro_zip3: e.target.value })} />
      <span className="tiny muted">Default is the Dallas–Fort Worth area (LIKELY close; check edge suburbs before relying on it).</span></label>
    <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">Line above the headline</span><input placeholder="Empty = Launching soon. Don't name a city (Dec 10 decision)." value={f.beta_text} onChange={(e) => setF({ ...f, beta_text: e.target.value })} maxLength={120} />
      <span className="tiny muted">Leave empty to show "Launching first in {f.metro_name}". Only add a date you're sure of.</span></label>
    <div className="row wrap" style={{ gap: "1rem" }}>
      <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">Founding Provider goal</span><input type="number" min={1} style={{ width: 110 }} value={f.provider_goal} onChange={(e) => setF({ ...f, provider_goal: e.target.value })} /></label>
      <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">Show counters after</span><input type="number" min={0} style={{ width: 110 }} value={f.count_threshold} onChange={(e) => setF({ ...f, count_threshold: e.target.value })} /><span className="tiny muted">total sign-ups</span></label>
    </div>
    <label className="check"><input type="checkbox" checked={f.show_counts} onChange={(e) => setF({ ...f, show_counts: e.target.checked })} /> Show live counters on the public page (real numbers only, once past the threshold)</label>
    <div><button className="btn-primary" onClick={save}>Save settings</button></div>
  </div>;
}

/* LP11: questions sent from the public page's "Ask us a question" form. Staff answer by email or text, then mark them answered. */
function Questions() {
  const qs = useApi<any[]>("/admin/waitlist/questions");
  const set = async (id: number, body: object) => { try { await post(`/admin/waitlist/questions/${id}`, body); qs.reload(); } catch (e: any) { toast(e.message); } };
  const open = (qs.data ?? []).filter((x) => x.status === "new").length;
  return <>
    <h2>Questions from the website {open ? <span className="badge">{open} new</span> : null}</h2>
    {qs.error ? <ErrorBox error={qs.error} /> : !qs.data ? <Loading rows={1} /> : !qs.data.length ? <Empty title="No questions yet" /> :
      <div className="list">{qs.data.map((x) => <div key={x.id} className="card tight stack" style={{ gap: ".3rem" }}>
        <div className="row between wrap"><b>{x.name}</b><span className="tiny muted">{x.side === "provider" ? "Shop / tow" : "Driver / fleet"} · {x.lang.toUpperCase()} · {ago(x.created_at)}</span></div>
        <div className="small">{x.question}</div>
        <div className="tiny">Reply to: <b>{x.contact}</b></div>
        <div className="row wrap">{x.status === "new"
          ? <><Action className="btn small" run={() => set(x.id, { status: "answered" })}>Mark answered</Action><Action className="btn small" run={() => set(x.id, { status: "spam" })}>Spam</Action></>
          : <span className="tiny muted">Answered</span>}</div>
      </div>)}</div>}
  </>;
}

export function Waitlist() {
  const { me } = useAuth();
  const [side, setSide] = useState<"all" | Side>("all");
  const [metro, setMetro] = useState<"all" | "in" | "out">("all");
  const [search, setSearch] = useState("");
  const qs = `side=${side}&metro=${metro}&q=${encodeURIComponent(search)}`;
  const sum = useApi<any>("/admin/waitlist/summary");
  const list = useApi<any[]>(`/admin/waitlist?${qs}`);
  if (sum.error) return <div className="page wide"><ErrorBox error={sum.error} /></div>;
  const s = sum.data;
  const update = async (id: number, body: object) => { try { await post(`/admin/waitlist/${id}`, body); list.reload(); sum.reload(); } catch (e: any) { toast(e.message); } };
  return <div className="page wide">
    <div className="row between wrap"><h1>Waitlist</h1><a className="btn" href="/waitlist" target="_blank" rel="noopener">Open public page ↗</a></div>
    {!s ? <Loading /> : <>
      <div className="kpis">
        <div className="kpi"><div className="v">{s.totals.total}</div><div className="l">Sign-ups</div></div>
        <div className="kpi"><div className="v">{s.totals.metro_providers}/{s.settings.provider_goal}</div><div className="l">Providers in {s.settings.metro_name}</div></div>
        <div className="kpi"><div className="v">{s.totals.metro_clients}</div><div className="l">Drivers/fleets in metro</div></div>
        <div className="kpi"><div className="v">{s.totals.last_7d}</div><div className="l">Last 7 days</div></div>
        <div className="kpi"><div className="v">{s.totals.total ? Math.round(100 * s.totals.referred / s.totals.total) : 0}%</div><div className="l">Came by referral</div></div>
        <div className="kpi"><div className="v">{s.totals.polled}</div><div className="l">Answered poll</div></div>
        <div className="kpi"><div className="v">{s.totals.interview_ok}</div><div className="l">OK to interview</div></div>
      </div>
      <p className="tiny muted">Headline number: verified providers per metro. Driver sign-ups are a demand signal, not users.</p>
      <h2>Poll results</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(18rem, 1fr))", gap: ".75rem" }}>
        {(["client", "provider"] as Side[]).flatMap((sd) => POLL[sd].map((qn) => <Bars key={sd + qn.id} title={`${sd === "client" ? "Drivers/fleets" : "Providers"}: ${qn.q}`} counts={s.poll[`${sd}.${qn.id}`] ?? {}} options={qn.options ?? []} />))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(18rem, 1fr))", gap: ".75rem", marginTop: ".75rem" }}>
        <div className="card tight"><div className="bold small">Vote for your city: outside {s.settings.metro_name}</div>
          {!s.outside.length ? <div className="tiny muted">None yet</div> : <table className="table"><thead><tr><th>ZIP starts</th><th>Sign-ups</th><th>Providers</th></tr></thead>
            <tbody>{s.outside.map((r: any) => <tr key={r.zip3}><td>{r.zip3}xx</td><td>{r.n}</td><td>{r.providers}</td></tr>)}</tbody></table>}</div>
        <div className="card tight"><div className="bold small">"What should we build?"</div>
          {!s.wishes.length ? <div className="tiny muted">No answers yet</div> : <ul className="small" style={{ margin: ".4rem 0 0", paddingLeft: "1.1rem" }}>{s.wishes.map((w: any, i: number) => <li key={i}>{w.wish} <span className="tiny muted">· {w.name}, {ago(w.created_at)}</span></li>)}</ul>}</div>
      </div>
    </>}
    <Questions />
    <h2>Sign-ups</h2>
    <div className="row wrap" style={{ marginBottom: ".75rem" }}>
      <select aria-label="Side" value={side} onChange={(e) => setSide(e.target.value as any)}><option value="all">Everyone</option><option value="client">Drivers & fleets</option><option value="provider">Providers</option></select>
      <select aria-label="Area" value={metro} onChange={(e) => setMetro(e.target.value as any)}><option value="all">All areas</option><option value="in">In launch metro</option><option value="out">Outside metro</option></select>
      <input style={{ maxWidth: 260 }} placeholder="Search name, email, ZIP" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search waitlist" />
      <a className="btn" href={`/api/admin/waitlist/export.csv?${qs}`}>Export CSV</a>
    </div>
    {list.loading ? <Loading /> : !list.data?.length ? <Empty icon="📋" title="No sign-ups yet">Share the public page to start the list.</Empty>
      : <div className="table-wrap"><table className="table"><thead><tr><th>Name</th><th>Type</th><th>Contact</th><th>ZIP</th><th>Poll</th><th>Referrals</th><th>Status</th><th>Joined</th></tr></thead><tbody>
        {list.data.map((w) => <tr key={w.id}>
          <td><b>{w.name}</b>{w.company && <div className="tiny muted">{w.company}</div>}{w.referred_by_name && <div className="tiny muted">via {w.referred_by_name}</div>}</td>
          <td className="small">{w.side === "provider" ? "Provider" : "Driver/fleet"}<div className="tiny muted">{ROLE[w.role] ?? w.role}{w.services?.length ? " · " + w.services.map((x: string) => SERVICE[x] ?? x).join(", ") : ""}</div></td>
          <td className="small">{w.phone}{w.consent_sms && <span className="badge" style={{ marginLeft: 4 }}>SMS ok</span>}<div>{w.email}{w.consent_email && <span className="badge" style={{ marginLeft: 4 }}>Email ok</span>}</div></td>
          <td className="small">{w.zip}{w.in_launch_metro && <div className="tiny muted">in metro</div>}</td>
          <td className="tiny">{Object.keys(w.poll ?? {}).length ? Object.entries(w.poll).map(([k, v]) => <div key={k}>{k}: {Array.isArray(v) ? v.join(", ") : String(v)}</div>) : <span className="muted">—</span>}{w.interview_ok && <span className="badge good">Call OK</span>}</td>
          <td>{w.referrals}</td>
          <td><select aria-label={`Status for ${w.name}`} value={w.status} onChange={(e) => update(w.id, { status: e.target.value })}>{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></td>
          <td className="small">{ago(w.created_at)}</td>
        </tr>)}</tbody></table></div>}
    {s && me?.admin_role === "owner" && <div style={{ marginTop: "1.5rem" }}><SettingsCard key={JSON.stringify(s.settings)} s={s.settings} reload={sum.reload} /></div>}
    {s && <p className="tiny muted" style={{ marginTop: "1rem" }}>Every CSV export is written to the audit log. <Action className="btn-link" run={async () => { sum.reload(); list.reload(); }}>Refresh</Action></p>}
  </div>;
}
