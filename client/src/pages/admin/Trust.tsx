import { useState } from "react";
import { Link } from "react-router-dom";
import { api, post, put, when } from "../../api";
import { useApi } from "../../hooks";
import { useAuth } from "../../auth";
import { COVERAGE, ROADWORTHY_CHECKS, SHOT_LABEL, POLICY_KINDS } from "../../../../shared/constants";
import { Action, Empty, ErrorBox, Loading, serviceLabel, toast } from "../../components/ui";

const can = (role: string | null | undefined, ...roles: string[]) => role === "owner" || roles.includes(role ?? "");

/* ------------------------------ F5 verification queue ------------------------------ */
export function Verification() {
  const { me } = useAuth();
  const { data, loading, error, reload } = useApi<any>("/admin/verification", ["verification", "flag"]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const decide = (url: string, key: string, decision: "approve" | "reject") => async () => {
    await post(url, { decision, note: notes[key] ?? "" }); toast(decision === "approve" ? "Approved" : "Sent back to the provider"); reload();
  };
  const ops = can(me?.admin_role, "operations");
  if (loading) return <div className="page wide"><Loading /></div>;
  return <div className="page wide">
    <h1>Verification</h1>
    <p className="small muted">Every truck, piece of equipment and service a provider declares is checked here. Approve only if: the capture code is visible in the plate shot, the plate matches, the photos look current (season, plates, location), and the truck looks roadworthy.</p>
    <ErrorBox error={error} retry={reload} />
    <h2>Trucks & equipment waiting ({data?.assets?.length ?? 0})</h2>
    {!data?.assets?.length ? <Empty icon="✅" title="Nothing waiting" /> : <div className="list">{data.assets.map((a: any) => <div key={a.id} className="card">
      <div className="row between"><div><span className="bold">{a.title}</span> <span className="badge">{a.kind}</span><div className="small muted"><Link to={`/providers/${a.provider_id}`}>{a.provider_name}</Link> · {a.city}, {a.state} · submitted {when(a.submitted_at)}</div></div></div>
      {a.kind === "truck" && <div className="small" style={{ margin: ".3rem 0" }}>{[a.year, a.make, a.model].filter(Boolean).join(" ")} · plate <b>{a.plate}</b> · VIN <b>{a.vin}</b> · last inspection {a.checklist?.inspection_date ?? "?"}
        <div className="tiny muted">Checklist: {ROADWORTHY_CHECKS.map((c) => `${a.checklist?.[c.id] ? "✓" : "✗"} ${c.label}`).join(" · ")}</div></div>}
      <div className="row wrap" style={{ gap: ".5rem" }}>{a.photos.map((p: any) => <figure key={p.id} style={{ margin: 0, width: 170 }}>
        <a href={`/api/files/${p.file_id}`} target="_blank" rel="noreferrer"><img src={`/api/files/${p.file_id}`} alt={SHOT_LABEL[p.shot]} style={{ width: 170, height: 120, objectFit: "cover", borderRadius: 8 }} /></a>
        <figcaption className="tiny"><b>{SHOT_LABEL[p.shot]}</b> · code {p.code}<br />{when(p.captured_at)} · {p.lat == null ? "no GPS" : `GPS ${p.gps_miles_from_base} mi from base`}</figcaption></figure>)}</div>
      {ops && <div className="row wrap" style={{ marginTop: ".5rem" }}>
        <input style={{ maxWidth: 360 }} placeholder="Note to the provider (needed to send back)" value={notes[`a${a.id}`] ?? ""} onChange={(e) => setNotes({ ...notes, [`a${a.id}`]: e.target.value })} aria-label="Note" />
        <Action className="btn-good btn-sm" run={decide(`/admin/assets/${a.id}/decision`, `a${a.id}`, "approve")}>Approve</Action>
        <Action className="btn-bad btn-sm" run={decide(`/admin/assets/${a.id}/decision`, `a${a.id}`, "reject")}>Send back</Action></div>}
    </div>)}</div>}

    <h2>Business documents waiting ({data?.docs?.length ?? 0})</h2>
    {!data?.docs?.length ? <Empty icon="📄" title="Nothing waiting" /> : <div className="table-wrap"><table className="table"><thead><tr><th>Business</th><th>USDOT and FMCSA</th><th>Insurance by type</th><th>License</th><th></th></tr></thead><tbody>
      {data.docs.map((p: any) => <tr key={p.id}><td><Link to={`/providers/${p.id}`}>{p.name}</Link><div className="tiny muted">{p.city}, {p.state}</div></td>
        <td className="small">{p.usdot || "—"}<Fmcsa p={p} canRun={ops} onDone={reload} /></td>
        <td className="small">{POLICY_KINDS.filter((k) => p.required_policies.includes(k.id) || p.policies.some((x: any) => x.kind === k.id)).map((k) => {
          const pol = p.policies.find((x: any) => x.kind === k.id);
          const needed = p.required_policies.includes(k.id);
          return <div key={k.id}>{pol?.file_id ? <a href={`/api/files/${pol.file_id}`} target="_blank" rel="noreferrer">{k.label}</a> : <span className={needed ? "bad-text" : "muted"}>{k.label}: missing</span>}
            {pol?.expires_at ? <span className="muted"> · until {new Date(pol.expires_at).toLocaleDateString()}</span> : null}</div>; })}</td>
        <td className="small">{p.license_file ? <a href={`/api/files/${p.license_file}`} target="_blank" rel="noreferrer">License</a> : "—"}</td>
        <td>{ops && <div className="row wrap"><input style={{ width: 180 }} placeholder="Note" aria-label="Note" value={notes[`d${p.id}`] ?? ""} onChange={(e) => setNotes({ ...notes, [`d${p.id}`]: e.target.value })} />
          <Action className="btn-good btn-sm" run={decide(`/admin/providers/${p.id}/docs`, `d${p.id}`, "approve")}>Approve</Action>
          <Action className="btn-bad btn-sm" run={decide(`/admin/providers/${p.id}/docs`, `d${p.id}`, "reject")}>Send back</Action></div>}</td></tr>)}</tbody></table></div>}

    <h2>"Truck didn't match" reports</h2>
    {!data?.mismatches?.length ? <Empty icon="🚛" title="None" /> : <div className="list">{data.mismatches.map((m: any) => <div key={m.id} className="card tight row" style={{ alignItems: "flex-start" }}>
      {m.arrival_photo && <img src={`/api/files/${m.arrival_photo}`} alt="Arrival" style={{ width: 110, height: 80, objectFit: "cover", borderRadius: 8 }} />}
      <div className="grow"><div className="bold"><Link to={`/admin/requests/${m.id}`}>Request #{m.id}</Link> · {m.provider_name}</div>
        <div className="small">Customer: "{m.customer_match_note}"</div><div className="tiny muted">{serviceLabel(m.service)} · arrived {when(m.arrived_at)} · declared truck: {m.asset_title ?? "none"}</div></div></div>)}</div>}

    {data?.expiring?.length > 0 && <><h2>Re-checks due in 14 days</h2><div className="list">{data.expiring.map((a: any) => <div key={a.id} className="small">{a.title} · {a.provider_name} · {new Date(a.expires_at).toLocaleDateString()}</div>)}</div></>}
  </div>;
}

/* ------------------------------ F4 + F9 flags ------------------------------ */
export function Flags() {
  const { data, loading, error, reload } = useApi<any>("/admin/flags", ["flag", "message"]);
  if (loading) return <div className="page wide"><Loading /></div>;
  return <div className="page wide">
    <h1>Flags</h1>
    <p className="small muted">Chats that try to move the job or payment off the app, and requests whose pin was far from the customer's phone. Nothing is blocked automatically; open the request to act (message, block the phone, or warn the provider).</p>
    <ErrorBox error={error} retry={reload} />
    <h2>Off-app chat ({data?.chats?.length ?? 0})</h2>
    {!data?.chats?.length ? <Empty icon="💬" title="No flagged chats" /> : <div className="table-wrap"><table className="table"><thead><tr><th>When</th><th>From</th><th>Message</th><th>Why</th></tr></thead><tbody>
      {data.chats.map((m: any) => <tr key={m.id}><td className="small">{when(m.created_at)}<br /><Link to={`/admin/requests/${m.request_id}`}>#{m.request_id}</Link></td><td className="small">{m.sender_name}<div className="tiny muted">{m.sender_kind}</div></td>
        <td className="small">{m.body}</td><td><span className="badge warn">{m.flag}</span></td></tr>)}</tbody></table></div>}
    <h2>Pin far from the phone ({data?.locations?.length ?? 0})</h2>
    {!data?.locations?.length ? <Empty icon="📍" title="No location flags" /> : <div className="table-wrap"><table className="table"><thead><tr><th>Request</th><th>Customer</th><th>Distance</th><th>Status</th></tr></thead><tbody>
      {data.locations.map((r: any) => <tr key={r.id}><td><Link to={`/admin/requests/${r.id}`}>#{r.id}</Link> {serviceLabel(r.service)}<div className="tiny muted">{when(r.created_at)}</div></td>
        <td className="small">{r.customer_name} · {r.customer_phone}<div className="tiny muted">account since {when(r.customer_since)}</div></td>
        <td><span className="badge bad">{r.location_flag.split(":")[1]} mi</span></td><td className="small">{r.status}</td></tr>)}</tbody></table></div>}
  </div>;
}

/* ------------------------------ Attack lab ------------------------------ */
export function Lab() {
  const { me } = useAuth();
  const { data, loading, reload } = useApi<any>("/admin/lab");
  const [report, setReport] = useState<any>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = async (scenario: string) => {
    setRunning(scenario); setErr(null);
    try { setReport(await post("/admin/lab/run", { scenario })); reload(); } catch (e: any) { setErr(e.message); } finally { setRunning(null); }
  };
  if (loading) return <div className="page wide"><Loading /></div>;
  const canRun = data?.enabled && can(me?.admin_role, "operations");
  return <div className="page wide">
    <h1>Attack lab</h1>
    <p className="small muted">Each scenario plays a realistic attacker against a private copy of the app (same code, same database) using throw-away LAB accounts placed far from real data, then deletes everything it created. Demo app only. Owner or Operations can run it.</p>
    {!data?.enabled && <div className="alert warn">The lab is off in the live app. Run it in the demo app.</div>}
    <ErrorBox error={err} />
    <div className="list">{data?.scenarios.map((s: any) => {
      const last = data.runs.find((r: any) => r.scenario === s.id);
      return <div key={s.id} className="card">
        <div className="row between" style={{ alignItems: "flex-start" }}><div><h3 style={{ margin: 0 }}>{s.title}</h3><p className="small" style={{ margin: ".25rem 0" }}>{s.story}</p>
          {last && <div className="tiny muted">Last run {when(last.created_at)} by {last.run_by_name ?? "—"}: <b className={last.failed ? "" : "good-text"}>{last.passed} passed, {last.failed} failed</b></div>}</div>
          {canRun && <button className="btn-dark" disabled={!!running} onClick={() => run(s.id)}>{running === s.id ? "Running…" : "Run attack"}</button>}</div>
        <details style={{ marginTop: ".4rem" }}><summary className="small bold">Devil's advocate: what this doesn't cover</summary><ul className="small">{s.devil.map((d: string) => <li key={d}>{d}</li>)}</ul></details>
      </div>;
    })}</div>
    {report && <LabReport r={report} />}
    <Coverage scenarios={data?.scenarios ?? []} />
    {data?.runs?.length > 0 && <><h2>History</h2><div className="table-wrap"><table className="table"><thead><tr><th>When</th><th>Scenario</th><th>Result</th><th>By</th></tr></thead><tbody>
      {data.runs.map((r: any) => <tr key={r.id}><td className="small">{when(r.created_at)}</td><td>{data.scenarios.find((s: any) => s.id === r.scenario)?.title ?? r.scenario}</td>
        <td><span className={`badge ${r.failed ? "bad" : "good"}`}>{r.passed} passed · {r.failed} failed</span> <button className="btn-link small" onClick={async () => { const x = await api(`/admin/lab/runs/${r.id}`); setReport(x.report); }}>Open</button></td>
        <td className="small">{r.run_by_name ?? "—"}</td></tr>)}</tbody></table></div></>}
  </div>;
}

function LabReport({ r }: { r: any }) {
  return <div className="card" style={{ marginTop: "1rem" }}>
    <div className="row between"><h2 style={{ margin: 0 }}>{r.title}</h2><span className={`badge ${r.failed ? "bad" : "good"}`}>{r.passed} passed · {r.failed} failed · {(r.ms / 1000).toFixed(1)} s</span></div>
    <div className="table-wrap" style={{ marginTop: ".5rem" }}><table className="table"><thead><tr><th></th><th>Attack</th><th>Expected</th><th>What happened</th></tr></thead><tbody>
      {r.checks.map((c: any, i: number) => <tr key={i}><td>{c.pass ? "✅" : "❌"}</td><td className="small"><b>{c.title}</b><div className="muted">{c.attack}</div></td><td className="small">{c.expect}</td><td className="small">{c.got}</td></tr>)}</tbody></table></div>
    <h3>Devil's advocate</h3><ul className="small">{r.devil.map((d: string) => <li key={d}>{d}</li>)}</ul>
  </div>;
}

/* ------------------------------ S10 Risk queue ------------------------------ */
const BAND_BADGE: Record<string, string> = { allow: "good", extra_check: "warn", hold: "bad", block: "bad" };
export function Risk() {
  const { me } = useAuth();
  const { data, loading, error, reload } = useApi<any>("/admin/risk", ["risk", "flag", "request"]);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [show, setShow] = useState<"open" | "all">("open");
  const ops = can(me?.admin_role, "operations", "support");
  if (loading) return <div className="page wide"><Loading /></div>;
  const flags = (data?.flags ?? []).filter((f: any) => show === "all" || f.status === "open");
  const decide = (id: number, status: "cleared" | "upheld") => async () => { await post(`/admin/risk/${id}`, { status, note: notes[id] ?? "" }); toast(status === "cleared" ? "Cleared (points removed)" : "Upheld"); reload(); };
  return <div className="page wide">
    <h1>Risk</h1>
    <p className="small muted">Every warning sign in one place, each worth points. Scores: 0-39 allow · 40-69 extra check · 70-84 hold payout + review · 85+ block new requests or accepts. A job already under way is never stopped.</p>
    <div className={`alert ${data?.mode === "enforce" ? "warn" : "info"} small`}>Mode: <b>{data?.mode === "enforce" ? "Enforce" : "Watch only"}</b>. {data?.mode === "enforce" ? "Holds and blocks are active." : "Scores are shown; nothing is held or blocked."} Change it in <Link to="/admin/settings">Settings</Link> (Owner).</div>
    <ErrorBox error={error} retry={reload} />

    <h2>Highest scores</h2>
    {!data?.subjects?.length ? <Empty icon="🛡️" title="No open risk signals" /> : <div className="table-wrap"><table className="table"><thead><tr><th>Who / what</th><th>Score</th><th>Signals</th></tr></thead><tbody>
      {data.subjects.map((s: any) => <tr key={s.kind + s.id}><td className="small">{s.kind === "request" ? <Link to={`/admin/requests/${s.id}`}>Job #{s.id} {serviceLabel(s.name)}</Link> : s.kind === "provider" ? <>Provider: <b>{s.name}</b></> : <>Customer: <b>{s.name}</b></>}</td>
        <td><span className={`badge ${BAND_BADGE[s.band]}`}>{s.score} · {data.bands[s.band]}</span></td>
        <td className="small">{s.flags.map((f: any) => `${f.label} (+${f.points})`).join(" · ")}</td></tr>)}</tbody></table></div>}

    <h2>Held payouts ({data?.held?.length ?? 0})</h2>
    {!data?.held?.length ? <p className="small muted">No payouts on hold. Holds are released automatically after {data?.hold_hours} hours.</p> : <div className="table-wrap"><table className="table"><thead><tr><th>Job</th><th>Provider</th><th>Payout</th><th>Why</th><th>Decide by</th><th></th></tr></thead><tbody>
      {data.held.map((h: any) => <tr key={h.id}><td><Link to={`/admin/requests/${h.request_id}`}>#{h.request_id}</Link></td><td className="small">{h.provider_name}</td><td>{usdC(h.provider_payout_cents)}</td><td className="small">{h.hold_reason}</td>
        <td className="small">{when(h.decide_by)}</td><td>{can(me?.admin_role, "finance", "operations") && <Action className="btn-sm btn-good" run={async () => { await post(`/admin/payments/${h.id}/release`); reload(); }}>Release</Action>}</td></tr>)}</tbody></table></div>}

    <div className="row between"><h2>Signals</h2><div className="seg"><button className={show === "open" ? "on" : ""} onClick={() => setShow("open")}>Open</button><button className={show === "all" ? "on" : ""} onClick={() => setShow("all")}>All</button></div></div>
    {!flags.length ? <Empty icon="✅" title="Nothing waiting" /> : <div className="list">{flags.map((f: any) => <div key={f.id} className="card tight">
      <div className="row between" style={{ alignItems: "flex-start" }}><div>
        <div className="bold small">{data.labels[f.kind] ?? f.kind} <span className="badge">+{data.weights[f.kind] ?? 0}</span> {f.status !== "open" && <span className="badge">{f.status}</span>}</div>
        <div className="small">{f.detail}</div>
        <div className="tiny muted">{when(f.created_at)}{f.request_id ? <> · <Link to={`/admin/requests/${f.request_id}`}>job #{f.request_id}</Link></> : null}{f.provider_name ? ` · provider ${f.provider_name}` : ""}{f.user_name ? ` · ${f.user_kind} ${f.user_name}` : ""}{f.decided_by_name ? ` · ${f.status} by ${f.decided_by_name}${f.admin_note ? `: ${f.admin_note}` : ""}` : ""}</div></div>
        {f.status === "open" && ops && <div className="stack" style={{ minWidth: 220 }}><input aria-label="Note" placeholder="Note (optional)" value={notes[f.id] ?? ""} onChange={(e) => setNotes({ ...notes, [f.id]: e.target.value })} />
          <div className="row"><Action className="btn-sm" run={decide(f.id, "cleared")}>False alarm</Action><Action className="btn-sm btn-bad" run={decide(f.id, "upheld")}>Confirm</Action></div></div>}
      </div></div>)}</div>}

    <RiskWeights weights={data?.weights ?? {}} labels={data?.labels ?? {}} editable={can(me?.admin_role, "operations")} onSaved={reload} />
  </div>;
}

const usdC = (c: number) => "$" + (c / 100).toFixed(2);

function RiskWeights({ weights, labels, editable, onSaved }: { weights: Record<string, number>; labels: Record<string, string>; editable: boolean; onSaved: () => void }) {
  const save = async (k: string, v: number) => { try { await put("/admin/settings", { risk_weights: { [k]: v } }); toast("Saved"); onSaved(); } catch (e: any) { toast(e.message); } };
  return <details className="card" style={{ marginTop: "1rem" }}><summary className="bold">Scoring weights (points per signal)</summary>
    <p className="small muted">Tune these during the pilot. Clearing a false alarm removes its points; compare confirmed vs false alarms here before turning enforcement on.</p>
    <div className="table-wrap"><table className="table"><tbody>{Object.keys(weights).map((k) => <tr key={k}><td className="small">{labels[k] ?? k}</td>
      <td><input type="number" aria-label={`Points for ${labels[k] ?? k}`} min={0} max={100} style={{ width: 80 }} defaultValue={weights[k]} disabled={!editable}
        onBlur={(e) => Number(e.target.value) !== weights[k] && save(k, Number(e.target.value))} /></td></tr>)}</tbody></table></div>
  </details>;
}

/* S11: the 50-scenario stress test, and where each one is covered. */
const COV_BADGE: Record<string, [string, string]> = { covered: ["good", "Covered"], partial: ["warn", "Partly"], later: ["", "Not in MVP"], golive: ["warn", "At go-live"] };
function Coverage({ scenarios }: { scenarios: any[] }) {
  const counts = COVERAGE.reduce((m, c) => ({ ...m, [c[2]]: (m[c[2]] ?? 0) + 1 }), {} as Record<string, number>);
  return <details className="card" style={{ marginTop: "1rem" }}><summary className="bold">50-scenario stress test coverage: {counts.covered ?? 0} covered · {counts.partial ?? 0} partly · {counts.golive ?? 0} at go-live · {counts.later ?? 0} not in MVP</summary>
    <div className="table-wrap" style={{ marginTop: ".5rem" }}><table className="table"><thead><tr><th>#</th><th>Scenario</th><th>Status</th><th>How</th><th>Lab</th></tr></thead><tbody>
      {COVERAGE.map(([n, name, status, how, lab]) => <tr key={n}><td>{n}</td><td className="small bold">{name}</td><td><span className={`badge ${COV_BADGE[status][0]}`}>{COV_BADGE[status][1]}</span></td>
        <td className="small">{how}</td><td className="tiny">{lab ? scenarios.find((s) => s.id === lab)?.title ?? lab : ""}</td></tr>)}</tbody></table></div>
  </details>;
}

/** H19: live FMCSA lookup by USDOT (demo result when no FMCSA key is set). */
function Fmcsa({ p, canRun, onDone }: { p: any; canRun: boolean; onDone: () => void }) {
  const f = p.fmcsa;
  return <div style={{ marginTop: ".25rem" }}>
    {f && <div className={`tiny ${f.found && f.allowed_to_operate ? "good-text" : "bad-text"}`}>
      {f.found ? <>{f.allowed_to_operate ? "✓ Allowed to operate" : "✗ NOT allowed to operate"} · {f.status} · {f.legal_name}</> : <>Not found{f.error ? `: ${f.error}` : ""}</>}
      {f.found && f.legal_name && f.legal_name.toUpperCase() !== String(p.name).toUpperCase() && <div className="warn-text">Name on FMCSA differs from the profile name.</div>}
      <div className="muted">{f.source === "demo" ? "DEMO result (no FMCSA key)" : "FMCSA"} · {when(f.checked_at)}</div></div>}
    {canRun && p.usdot && <Action className="btn-sm" run={async () => { await post(`/admin/providers/${p.id}/fmcsa`); onDone(); }}>{f ? "Check again" : "Check FMCSA"}</Action>}
  </div>;
}
