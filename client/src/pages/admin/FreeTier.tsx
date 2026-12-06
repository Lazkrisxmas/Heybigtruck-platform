import { useState } from "react";
import { post, put, usd, when } from "../../api";
import { useApi } from "../../hooks";
import { useAuth } from "../../auth";
import { Action, ErrorBox, Loading, toast } from "../../components/ui";

/** D5/D6: progress against the launch gates, the "Request help" switch, and the Tow Bill Check queue. */
export function FreeTier() {
  const { me, config, refresh } = useAuth();
  const { data, loading, error, reload } = useApi<any>("/admin/free-tier", ["tow_bill"]);
  const canSwitch = me?.admin_role === "owner" || me?.admin_role === "operations";
  if (loading) return <div className="page wide"><Loading /></div>;
  if (error || !data) return <div className="page wide"><ErrorBox error={error} /></div>;
  const m = data.metrics, g = data.gates;
  const activePct = m.truck_owners ? Math.round((m.active_30d / Math.max(m.truck_owners, 1)) * 100) : 0;
  const wouldPay = m.survey_n ? Math.round((m.survey_yes / m.survey_n) * 100) : 0;
  const gates: [string, number, number, string][] = [
    ["Registered trucks", m.trucks, g.registeredTrucks, ""],
    ["Active in last 30 days (of truck owners)", activePct, g.monthlyActivePercent, "%"],
    ["\"Request help\" taps", m.help_taps, g.helpTaps, ""],
    ["Would pay $29 (survey \"yes\")", wouldPay, g.wouldPayPercent, "%"],
    ["Approved providers", m.providers, g.providersSigned, ""],
  ];
  const met = gates.filter(([, v, t]) => v >= t).length;
  return <div className="page wide"><h1>Free tier and launch gates</h1>
    <p className="muted">Booking opens in a metro when all five gates are met (D5, approved 6 Dec 2026).</p>
    <div className="card stack" style={{ maxWidth: 760 }}>
      <div className="row between"><h3 style={{ margin: 0 }}>{met} of 5 gates met</h3>
        <label className="check"><input type="checkbox" checked={config.features.requestHelp} disabled={!canSwitch}
          onChange={async (e) => { try { await put("/admin/settings", { request_help_enabled: e.target.checked }); toast("Saved"); refresh(); } catch (x: any) { toast(x.message); } }} />
          "Request help" {config.features.requestHelp ? "On" : "Off"}</label></div>
      {gates.map(([label, v, t, u]) => <div key={label}>
        <div className="row between small"><span>{label}</span><b style={{ color: v >= t ? "var(--good)" : "var(--ink)" }}>{v.toLocaleString()}{u} / {t.toLocaleString()}{u}</b></div>
        <div className="bar" aria-hidden><span style={{ width: `${Math.min(100, (v / t) * 100)}%`, background: v >= t ? "var(--good)" : undefined }} /></div></div>)}
      <p className="tiny muted" style={{ margin: 0 }}>Survey: {m.survey_n} answers ({m.survey_yes} yes, {m.survey_maybe} maybe). Profiles with consent: {m.profiles}. Only Owner or Operations can flip the switch.</p>
    </div>
    <div className="row wrap" style={{ gap: "1rem", marginTop: "1rem", alignItems: "flex-start" }}>
      <div className="card" style={{ minWidth: 260 }}><h3>Help taps by ZIP</h3>{!data.byZip.length ? <p className="small muted">None yet.</p>
        : data.byZip.map((z: any) => <div key={z.zip} className="row between small"><span>{z.zip}</span><b>{z.taps}</b></div>)}</div>
      <div className="card" style={{ minWidth: 260 }}><h3>Trucks by type</h3>{!data.byType.length ? <p className="small muted">None yet.</p>
        : data.byType.map((t: any) => <div key={t.truck_type} className="row between small"><span>{t.truck_type}</span><b>{t.n}</b></div>)}</div>
    </div>
    <BillQueue onChange={reload} />
  </div>;
}

function BillQueue({ onChange }: { onChange: () => void }) {
  const { data, reload } = useApi<any[]>("/admin/tow-bill-checks", ["tow_bill"]);
  return <><h2>Tow bill checks</h2>
    {!data?.length ? <p className="small muted">No bills yet.</p> : <div className="list" style={{ maxWidth: 760 }}>{data.map((c) => <BillRow key={c.id} c={c} done={() => { reload(); onChange(); }} />)}</div>}</>;
}

function BillRow({ c, done }: { c: any; done: () => void }) {
  const [verdict, setVerdict] = useState("ask_questions");
  const [reply, setReply] = useState("");
  return <div className="card stack tight">
    <div className="row between"><span className="bold">{c.customer_name} · {usd(c.amount_cents)}{c.miles != null ? ` · ${c.miles} mi` : ""}{c.city ? ` · ${c.city}` : ""}</span>
      <span className="badge">{c.status === "open" ? "Open" : `Answered by ${c.answered_by_name ?? "staff"}`}</span></div>
    <div className="small muted">{when(c.created_at)} · {c.language === "es" ? "Prefers Spanish" : "English"}{c.file_id && <> · <a href={`/api/files/${c.file_id}`} target="_blank" rel="noreferrer">Open bill</a></>}</div>
    {c.notes && <p className="small" style={{ margin: 0 }}>{c.notes}</p>}
    {c.status === "open" ? <>
      <div className="seg">{[["looks_fair", "Looks fair"], ["ask_questions", "Ask questions"], ["looks_high", "Looks high"]].map(([v, l]) =>
        <button key={v} type="button" className={verdict === v ? "on" : ""} onClick={() => setVerdict(v)}>{l}</button>)}</div>
      <textarea rows={3} aria-label="Answer" placeholder="Compare to the rate card and Texas rules. Not legal advice." value={reply} onChange={(e) => setReply(e.target.value)} />
      <Action className="btn btn-primary btn-sm" run={async () => { try { await post(`/admin/tow-bill-checks/${c.id}/answer`, { verdict, reply }); toast("Answer sent"); done(); } catch (e: any) { toast(e.message); } }}>Send answer</Action>
    </> : <p className="small" style={{ margin: 0 }}><b>{c.verdict?.replace("_", " ")}:</b> {c.reply}</p>}
  </div>;
}
