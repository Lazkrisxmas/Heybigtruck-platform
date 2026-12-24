import { useState, type FormEvent } from "react";
import { post, put, ago } from "../../api";
import { useApi } from "../../hooks";
import { useAuth } from "../../auth";
import { Action, Empty, ErrorBox, Loading, toast } from "../../components/ui";

/*
 * Admin > Big Earl (AI3, AI4, AI6). This is where Big Earl is trained: knowledge cards, the "to review" list,
 * the on/off switch and budget, and a test console that works before he is switched on.
 */

const KINDS: [string, string, string][] = [
  ["rule", "Extra rules", "Do's and don'ts added to Earl's fixed safety rules. They can't relax a safety rule."],
  ["fact", "Company facts", "What HeyBigTruck is and does. Earl answers business questions only from facts and FAQs."],
  ["faq", "FAQs", "Copied from the approved landing page FAQs."],
  ["symptom", "Truck know-how", "Symptom, safe first checks, when to stop. Drafts stay out of the public chat until a certified diesel mechanic reviews them."],
];
const ROUTE: Record<string, string> = { model: "Answered by AI", guarded: "Blocked a fee % or city", over_budget: "Monthly cap reached", offline: "No AI key",
  error: "AI error", refusal: "AI declined", no_answer: "No usable answer", limit: "Visitor daily limit" };

function Settings({ o, reload }: { o: any; reload: () => void }) {
  const [f, setF] = useState(o.settings);
  const save = async (next = f) => {
    try { await put("/admin/earl/settings", { ...next, monthly_cap_usd: Number(next.monthly_cap_usd), daily_messages_per_visitor: Number(next.daily_messages_per_visitor) }); toast("Saved"); reload(); }
    catch (e: any) { toast(e.message); }
  };
  const blockers = [!o.apiKey && "no AI key on the server (ANTHROPIC_API_KEY)", o.cards.drafts > 0 && o.cards.reviewed === 0 && "no truck cards mechanic-reviewed yet"].filter(Boolean);
  return <div className="card stack" style={{ maxWidth: 680 }}>
    <h3 style={{ margin: 0 }}>Switch and budget (Owner)</h3>
    <label className="check"><input type="checkbox" checked={f.enabled} onChange={(e) => { const n = { ...f, enabled: e.target.checked }; setF(n); save(n); }} />
      <b>Show Big Earl on the public page</b></label>
    {f.enabled && !o.apiKey && <p className="small" style={{ color: "var(--bad)" }}>Switched on, but hidden: the server has no AI key yet.</p>}
    {!f.enabled && blockers.length > 0 && <p className="tiny muted">Before switching on: {blockers.join("; ")}. Pass the 100-question test (npm run earl:eval) first.</p>}
    <div className="row wrap" style={{ gap: "1rem" }}>
      <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">AI model</span>
        <select value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })}>{o.models.map((m: string) => <option key={m} value={m}>{m}</option>)}</select>
        <span className="tiny muted">Approved: claude-sonnet-5-5.</span></label>
      <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">Effort</span>
        <select value={f.effort} onChange={(e) => setF({ ...f, effort: e.target.value })}><option value="low">Low (cheapest, fastest)</option><option value="medium">Medium</option><option value="high">High</option></select></label>
      <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">Monthly cap (USD)</span><input type="number" min={0} style={{ width: 110 }} value={f.monthly_cap_usd} onChange={(e) => setF({ ...f, monthly_cap_usd: e.target.value })} /></label>
      <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">Messages per visitor per day</span><input type="number" min={1} style={{ width: 110 }} value={f.daily_messages_per_visitor} onChange={(e) => setF({ ...f, daily_messages_per_visitor: e.target.value })} /></label>
    </div>
    <p className="tiny muted">Also set a monthly spend limit in the Anthropic Console itself, so a bug here can never run up a bill.</p>
    <div><button className="btn-primary" onClick={() => save()}>Save settings</button></div>
  </div>;
}

function CardEditor({ card, onDone }: { card: any; onDone: () => void }) {
  const [f, setF] = useState({ kind: card.kind ?? "fact", title: card.title ?? "", body: card.body ?? "", lang: card.lang ?? "en", active: card.active ?? true });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try { card.id ? await put(`/admin/earl/cards/${card.id}`, f) : await post("/admin/earl/cards", f); toast("Saved. Live on the next chat."); onDone(); }
    catch (err: any) { toast(err.message); }
  };
  return <form className="card stack" onSubmit={submit} style={{ gap: ".5rem" }}>
    <div className="row wrap" style={{ gap: ".8rem" }}>
      <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">Type</span>
        <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">Language</span>
        <select value={f.lang} onChange={(e) => setF({ ...f, lang: e.target.value })}><option value="en">English</option><option value="es">Spanish</option></select></label>
      <label className="check" style={{ alignSelf: "end" }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> On</label>
    </div>
    <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">Title</span><input value={f.title} maxLength={160} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
    <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">What Earl should know</span><textarea rows={6} maxLength={3000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></label>
    {card.id && f.kind === "symptom" && card.reviewed_by && <p className="tiny muted">Changing the wording sends this card back for mechanic review.</p>}
    <div className="row" style={{ gap: ".5rem" }}><button className="btn-primary" type="submit">Save card</button><button type="button" onClick={onDone}>Cancel</button></div>
  </form>;
}

function Cards({ reloadOverview }: { reloadOverview: () => void }) {
  const cards = useApi<any[]>("/admin/earl/cards");
  const [kind, setKind] = useState("symptom");
  const [editing, setEditing] = useState<any | null>(null);
  const done = () => { setEditing(null); cards.reload(); reloadOverview(); };
  const review = async (c: any) => {
    const reviewer = c.reviewed_by ? "" : window.prompt("Name of the certified diesel mechanic who reviewed this card:")?.trim();
    if (reviewer === undefined || (!c.reviewed_by && !reviewer)) return;
    try { await post(`/admin/earl/cards/${c.id}/review`, { reviewer }); done(); } catch (e: any) { toast(e.message); }
  };
  const list = (cards.data ?? []).filter((c) => c.kind === kind);
  return <>
    <div className="row between wrap"><h2 style={{ margin: 0 }}>Knowledge cards</h2><button className="btn-primary" onClick={() => setEditing({ kind })}>Add a card</button></div>
    <div className="row wrap" style={{ gap: ".4rem", margin: ".6rem 0" }}>{KINDS.map(([k, l]) => <button key={k} className={kind === k ? "btn-primary" : ""} onClick={() => setKind(k)}>
      {l} ({(cards.data ?? []).filter((c) => c.kind === k).length})</button>)}</div>
    <p className="small muted">{KINDS.find((k) => k[0] === kind)![2]}</p>
    {editing && <CardEditor card={editing} onDone={done} />}
    {cards.error ? <ErrorBox error={cards.error} /> : !cards.data ? <Loading rows={2} /> : !list.length ? <Empty title="No cards of this type yet" /> :
      <div className="list">{list.map((c) => <div key={c.id} className="card tight stack" style={{ gap: ".3rem", opacity: c.active ? 1 : .6 }}>
        <div className="row between wrap"><b>{c.title}</b><span className="tiny muted">{c.lang.toUpperCase()} · {c.active ? "On" : "Off"} · edited {ago(c.updated_at)}{c.updated_by_name ? ` by ${c.updated_by_name}` : ""}</span></div>
        <div className="small" style={{ whiteSpace: "pre-wrap" }}>{c.body}</div>
        {c.kind === "symptom" && <div className="tiny">{c.reviewed_by ? <span style={{ color: "var(--good)" }}>Mechanic-reviewed by {c.reviewed_by}</span> : <span style={{ color: "var(--bad)" }}>Draft: not shown to the public until a mechanic reviews it</span>}</div>}
        <div className="row wrap" style={{ gap: ".5rem" }}>
          <button onClick={() => setEditing(c)}>Edit</button>
          <Action run={async () => { await put(`/admin/earl/cards/${c.id}`, { kind: c.kind, title: c.title, body: c.body, lang: c.lang, active: !c.active }); done(); }}>{c.active ? "Switch off" : "Switch on"}</Action>
          {c.kind === "symptom" && <button onClick={() => review(c)}>{c.reviewed_by ? "Remove review" : "Mark mechanic-reviewed"}</button>}
        </div>
      </div>)}</div>}
  </>;
}

function Review({ onMakeCard }: { onMakeCard: () => void }) {
  const r = useApi<any[]>("/admin/earl/review");
  return <>
    <h2>To review</h2>
    <p className="small muted">Answers Earl couldn't give and answers visitors marked "Not helpful". Turn the good questions into cards, then mark them done. This weekly loop is how Earl learns.</p>
    {r.error ? <ErrorBox error={r.error} /> : !r.data ? <Loading rows={1} /> : !r.data.length ? <Empty title="Nothing to review" /> :
      <div className="list">{r.data.map((m) => <div key={m.id} className="card tight stack" style={{ gap: ".3rem" }}>
        <div className="row between wrap"><span className="small bold">{m.unhelpful ? "Marked not helpful" : "Earl couldn't answer"}</span>
          <span className="tiny muted">{m.source === "admin_test" ? "Test console · " : ""}{m.lang.toUpperCase()} · {ROUTE[m.route] ?? m.route} · {ago(m.created_at)}</span></div>
        <div className="small"><b>Question:</b> {m.question}</div>
        <div className="small muted" style={{ whiteSpace: "pre-wrap" }}><b>Earl:</b> {m.answer}</div>
        <div className="row" style={{ gap: ".5rem" }}><button onClick={onMakeCard}>Write a card</button>
          <Action run={async () => { await post(`/admin/earl/review/${m.id}`); r.reload(); }}>Mark done</Action></div>
      </div>)}</div>}
  </>;
}

function TestConsole({ apiKey }: { apiKey: boolean }) {
  const [token, setToken] = useState("");
  const [lang, setLang] = useState("en");
  const [text, setText] = useState("");
  const [log, setLog] = useState<{ q: string; t: any }[]>([]);
  const [busy, setBusy] = useState(false);
  const send = async (e: FormEvent) => {
    e.preventDefault(); if (!text.trim()) return;
    setBusy(true);
    try { const r = await post("/admin/earl/test", { ...(token ? { token } : {}), message: text, lang }); setToken(r.token); setLog((x) => [...x, { q: text, t: r.turn }]); setText(""); }
    catch (err: any) { toast(err.message); } finally { setBusy(false); }
  };
  return <div className="card stack" style={{ maxWidth: 760 }}>
    <h3 style={{ margin: 0 }}>Test console</h3>
    <p className="tiny muted">Talk to Earl as a visitor would. Works while the public chat is off, and also uses draft truck cards. Each answer counts toward this month's spend.</p>
    {!apiKey && <p className="small" style={{ color: "var(--bad)" }}>No AI key on the server yet, so the console can't answer.</p>}
    {log.map((x, i) => <div key={i} className="stack" style={{ gap: ".2rem", borderTop: "1px solid var(--line)", paddingTop: ".5rem" }}>
      <div className="small"><b>You:</b> {x.q}</div>
      {x.t.emergencyLine && <div className="small" style={{ color: "var(--bad)", fontWeight: 700 }}>{x.t.emergencyLine}</div>}
      {x.t.stopLine && <div className="small" style={{ color: "var(--bad)" }}>{x.t.stopLine}</div>}
      <div className="small" style={{ whiteSpace: "pre-wrap" }}><b>Earl:</b> {x.t.reply}</div>
      {x.t.note && <div className="tiny muted">{x.t.note}</div>}
      <div className="tiny muted">{ROUTE[x.t.route] ?? x.t.route}{x.t.offerWaitlist ? " · offers waitlist" : ""}{x.t.offerPerson ? " · offers a person" : ""}</div>
    </div>)}
    <form className="row wrap" onSubmit={send} style={{ gap: ".5rem" }}>
      <select style={{ width: "auto" }} value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Language"><option value="en">EN</option><option value="es">ES</option></select>
      <input style={{ flex: 1, minWidth: 220 }} value={text} maxLength={800} onChange={(e) => setText(e.target.value)} placeholder="e.g. My air pressure keeps dropping" />
      <button className="btn-primary" type="submit" disabled={busy || !apiKey}>{busy ? "Asking…" : "Ask"}</button>
      {token && <button type="button" onClick={() => { setToken(""); setLog([]); }}>New chat</button>}
    </form>
  </div>;
}

export function Earl() {
  const { me } = useAuth();
  const o = useApi<any>("/admin/earl/overview");
  const [tab, setTab] = useState<"cards" | "review" | "test">("cards");
  if (o.error) return <ErrorBox error={o.error} />;
  if (!o.data) return <Loading rows={3} />;
  const d = o.data;
  const pct = d.settings.monthly_cap_usd ? Math.min(100, (d.spend.usd / d.settings.monthly_cap_usd) * 100) : 100;
  return <div className="stack">
    <h1 style={{ marginBottom: 0 }}>Big Earl, AI helper</h1>
    <p className="small muted" style={{ marginTop: 0 }}>The AI chat on the public page. He answers only from the cards below, follows fixed safety rules, and is labeled as AI everywhere.</p>
    <div className="row wrap" style={{ gap: ".8rem" }}>
      <div className="card tight"><div className="tiny muted">Public chat</div><b style={{ color: d.settings.enabled && d.apiKey ? "var(--good)" : "var(--bad)" }}>{d.settings.enabled ? (d.apiKey ? "On" : "On, but no AI key") : "Off"}</b></div>
      <div className="card tight"><div className="tiny muted">Spend {d.spend.month}</div><b>${d.spend.usd.toFixed(2)}</b> <span className="tiny muted">of ${d.settings.monthly_cap_usd} ({pct.toFixed(0)}%) · {d.spend.replies} answers</span></div>
      <div className="card tight"><div className="tiny muted">Last 30 days</div><b>{d.stats.chats}</b> <span className="tiny muted">chats · {d.stats.signups} sign-ups · {d.stats.handoffs} to a person</span></div>
      <div className="card tight"><div className="tiny muted">Truck cards</div><b>{d.cards.reviewed}</b> <span className="tiny muted">reviewed · {d.cards.drafts} drafts</span></div>
    </div>
    {me?.admin_role === "owner" && <Settings key={JSON.stringify(d.settings)} o={d} reload={o.reload} />}
    <div className="row wrap" style={{ gap: ".4rem" }}>
      <button className={tab === "cards" ? "btn-primary" : ""} onClick={() => setTab("cards")}>Cards</button>
      <button className={tab === "review" ? "btn-primary" : ""} onClick={() => setTab("review")}>To review {d.toReview ? <span className="badge">{d.toReview}</span> : null}</button>
      <button className={tab === "test" ? "btn-primary" : ""} onClick={() => setTab("test")}>Test console</button>
    </div>
    {tab === "cards" && <Cards reloadOverview={o.reload} />}
    {tab === "review" && <Review onMakeCard={() => setTab("cards")} />}
    {tab === "test" && <TestConsole apiKey={d.apiKey} />}
  </div>;
}
