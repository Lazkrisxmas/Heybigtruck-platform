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
  ["reference", "Rules & references", "Federal rules and free reference material in our own words (tread depth, brake linings, triangles, air brake checks). Each cites its source and section. Reviewed before public use."],
  ["manual", "Manual links", "\"See your manual\" cards by truck make, engine and part maker. They point to the maker's own site; no copied text."],
];
const TRUCK = ["symptom", "reference", "manual"];
const isTruck = (k: string) => TRUCK.includes(k);
const TIER: Record<string, string> = { A: "A · free to quote (US government)", B: "B · link + own words (copyrighted)", C: "C · do not use" };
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

const cardPayload = (c: any) => ({ kind: c.kind, title: c.title, body: c.body, lang: c.lang, active: c.active, source_id: c.source_id ?? null, source_ref: c.source_ref ?? "", tags: c.tags ?? [] });

function CardEditor({ card, sources, onDone }: { card: any; sources: any[]; onDone: () => void }) {
  const [f, setF] = useState({ kind: card.kind ?? "fact", title: card.title ?? "", body: card.body ?? "", lang: card.lang ?? "en", active: card.active ?? true,
    source_id: card.source_id ?? null, source_ref: card.source_ref ?? "", tags: (card.tags ?? []).join(", ") });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = { ...f, source_id: isTruck(f.kind) ? f.source_id : null, tags: f.tags.split(",").map((t: string) => t.trim()).filter(Boolean) };
    try { card.id ? await put(`/admin/earl/cards/${card.id}`, body) : await post("/admin/earl/cards", body); toast("Saved. Live on the next chat."); onDone(); }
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
    {isTruck(f.kind) && <>
      <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">Trigger words</span>
        <input value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} placeholder="e.g. cascadia, def, derate, spn 3364, frenos" />
        <span className="tiny muted">Comma-separated. Earl reads this card only when a question contains one of these: makes, models, engines, systems, symptoms, fault codes, Spanish words too.</span></label>
      <div className="row wrap" style={{ gap: ".8rem" }}>
        <label className="stack" style={{ gap: ".2rem", flex: 2, minWidth: 240 }}><span className="small bold">Source</span>
          <select value={f.source_id ?? ""} onChange={(e) => setF({ ...f, source_id: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Pick a source…</option>
            {sources.filter((s) => s.tier !== "C" && s.active).map((s) => <option key={s.id} value={s.id}>[{s.tier}] {s.title}</option>)}</select></label>
        <label className="stack" style={{ gap: ".2rem", flex: 1, minWidth: 160 }}><span className="small bold">Section or page</span>
          <input value={f.source_ref} maxLength={200} onChange={(e) => setF({ ...f, source_ref: e.target.value })} placeholder="e.g. 49 CFR 393.75(b)" /></label>
      </div>
      <p className="tiny muted">Tier B sources are copyrighted: write the card in your own words and never paste text from them.</p>
    </>}
    {card.id && isTruck(f.kind) && card.reviewed_by && <p className="tiny muted">Changing the wording or source sends this card back for review.</p>}
    <div className="row" style={{ gap: ".5rem" }}><button className="btn-primary" type="submit">Save card</button><button type="button" onClick={onDone}>Cancel</button></div>
  </form>;
}

function Cards({ reloadOverview }: { reloadOverview: () => void }) {
  const cards = useApi<any[]>("/admin/earl/cards");
  const sources = useApi<any[]>("/admin/earl/sources");
  const [kind, setKind] = useState("symptom");
  const [editing, setEditing] = useState<any | null>(null);
  const done = () => { setEditing(null); cards.reload(); reloadOverview(); };
  const review = async (c: any) => {
    const who = c.kind === "symptom" ? "Name of the certified diesel mechanic who reviewed this card:" : "Name of the person who checked this card against its source:";
    const reviewer = c.reviewed_by ? "" : window.prompt(who)?.trim();
    if (reviewer === undefined || (!c.reviewed_by && !reviewer)) return;
    try { await post(`/admin/earl/cards/${c.id}/review`, { reviewer }); done(); } catch (e: any) { toast(e.message); }
  };
  const list = (cards.data ?? []).filter((c) => c.kind === kind);
  return <>
    <div className="row between wrap"><h2 style={{ margin: 0 }}>Knowledge cards</h2><button className="btn-primary" onClick={() => setEditing({ kind })}>Add a card</button></div>
    <div className="row wrap" style={{ gap: ".4rem", margin: ".6rem 0" }}>{KINDS.map(([k, l]) => <button key={k} className={kind === k ? "btn-primary" : ""} onClick={() => setKind(k)}>
      {l} ({(cards.data ?? []).filter((c) => c.kind === k).length})</button>)}</div>
    <p className="small muted">{KINDS.find((k) => k[0] === kind)![2]}</p>
    {editing && <CardEditor card={editing} sources={sources.data ?? []} onDone={done} />}
    {cards.error ? <ErrorBox error={cards.error} /> : !cards.data ? <Loading rows={2} /> : !list.length ? <Empty title="No cards of this type yet" /> :
      <div className="list">{list.map((c) => <div key={c.id} className="card tight stack" style={{ gap: ".3rem", opacity: c.active ? 1 : .6 }}>
        <div className="row between wrap"><b>{c.title}</b><span className="tiny muted">{c.lang.toUpperCase()} · {c.active ? "On" : "Off"} · edited {ago(c.updated_at)}{c.updated_by_name ? ` by ${c.updated_by_name}` : ""}</span></div>
        <div className="small" style={{ whiteSpace: "pre-wrap" }}>{c.body}</div>
        {isTruck(c.kind) && <div className="tiny muted">Source: {c.source_title ? `[${c.source_tier}] ${c.source_title}${c.source_ref ? `, ${c.source_ref}` : ""}` : <span style={{ color: "var(--bad)" }}>none</span>}
          {c.tags?.length ? <> · Trigger words: {c.tags.join(", ")}</> : null}</div>}
        {isTruck(c.kind) && <div className="tiny">{c.reviewed_by ? <span style={{ color: "var(--good)" }}>Reviewed by {c.reviewed_by}</span> : <span style={{ color: "var(--bad)" }}>Draft: not shown to the public until it is reviewed</span>}</div>}
        <div className="row wrap" style={{ gap: ".5rem" }}>
          <button onClick={() => setEditing(c)}>Edit</button>
          <Action run={async () => { await put(`/admin/earl/cards/${c.id}`, { ...cardPayload(c), active: !c.active }); done(); }}>{c.active ? "Switch off" : "Switch on"}</Action>
          {isTruck(c.kind) && <button onClick={() => review(c)}>{c.reviewed_by ? "Remove review" : c.kind === "symptom" ? "Mark mechanic-reviewed" : "Mark reviewed"}</button>}
        </div>
      </div>)}</div>}
  </>;
}

function SourceEditor({ src, onDone }: { src: any; onDone: () => void }) {
  const [f, setF] = useState({ tier: src.tier ?? "B", title: src.title ?? "", publisher: src.publisher ?? "", url: src.url ?? "", topics: src.topics ?? "", note: src.note ?? "",
    link_status: src.link_status ?? "found", active: src.active ?? true });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try { src.id ? await put(`/admin/earl/sources/${src.id}`, f) : await post("/admin/earl/sources", f); toast("Saved"); onDone(); } catch (err: any) { toast(err.message); }
  };
  const field = (k: keyof typeof f, label: string, ph = "") => <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">{label}</span>
    <input value={f[k] as string} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>;
  return <form className="card stack" onSubmit={submit} style={{ gap: ".5rem" }}>
    <div className="row wrap" style={{ gap: ".8rem" }}>
      <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">Tier</span>
        <select value={f.tier} onChange={(e) => setF({ ...f, tier: e.target.value })}>{Object.entries(TIER).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="stack" style={{ gap: ".2rem" }}><span className="small bold">Link</span>
        <select value={f.link_status} onChange={(e) => setF({ ...f, link_status: e.target.value })}><option value="checked">Opened and checked</option><option value="found">Found, not opened yet</option><option value="broken">Broken</option></select></label>
      <label className="check" style={{ alignSelf: "end" }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> On</label>
    </div>
    {field("title", "Title")}{field("publisher", "Publisher")}{field("url", "Web address", "https://…")}{field("topics", "Topics it covers")}{field("note", "Note (license, limits)")}
    <div className="row" style={{ gap: ".5rem" }}><button className="btn-primary" type="submit">Save source</button><button type="button" onClick={onDone}>Cancel</button></div>
  </form>;
}

function Sources() {
  const s = useApi<any[]>("/admin/earl/sources");
  const [editing, setEditing] = useState<any | null>(null);
  return <>
    <div className="row between wrap"><h2 style={{ margin: 0 }}>Sources</h2><button className="btn-primary" onClick={() => setEditing({})}>Add a source</button></div>
    <p className="small muted">Where Earl's truck cards come from. Tier A is US government material anyone may quote. Tier B is free to read but copyrighted: cards link to it and use our own words. Tier C is listed so nobody uses it.</p>
    {editing && <SourceEditor src={editing} onDone={() => { setEditing(null); s.reload(); }} />}
    {s.error ? <ErrorBox error={s.error} /> : !s.data ? <Loading rows={2} /> : ["A", "B", "C"].map((tier) => <div key={tier} className="stack" style={{ gap: ".4rem" }}>
      <h3 style={{ margin: ".6rem 0 0" }}>{TIER[tier]} ({s.data!.filter((x) => x.tier === tier).length})</h3>
      <div className="list">{s.data!.filter((x) => x.tier === tier).map((x) => <div key={x.id} className="card tight stack" style={{ gap: ".2rem", opacity: x.active ? 1 : .6 }}>
        <div className="row between wrap"><b>{x.title}</b><span className="tiny muted">{x.cards} cards · {x.link_status === "checked" ? `link checked ${x.checked_on?.slice(0, 10) ?? ""}` : x.link_status === "broken" ? "link broken" : "link found, not opened"}</span></div>
        {x.url && <a className="small" href={x.url} target="_blank" rel="noopener noreferrer" style={{ wordBreak: "break-all" }}>{x.url}</a>}
        <div className="tiny muted">{[x.publisher, x.topics].filter(Boolean).join(" · ")}</div>
        {x.note && <div className="tiny">{x.note}</div>}
        <div><button onClick={() => setEditing(x)}>Edit</button></div>
      </div>)}</div>
    </div>)}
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
    <p className="tiny muted">Talk to Earl as a visitor would. Works while the public chat is off, and also uses draft truck cards. Each AI answer counts toward this month's spend; demo mode (no AI key, EARL_DEMO_MODEL=1) costs $0 and shows which cards the trigger words pick.</p>
    {!apiKey && <p className="small" style={{ color: "var(--bad)" }}>No AI key on the server yet, so the console can't answer.</p>}
    {log.map((x, i) => <div key={i} className="stack" style={{ gap: ".2rem", borderTop: "1px solid var(--line)", paddingTop: ".5rem" }}>
      <div className="small"><b>You:</b> {x.q}</div>
      {x.t.emergencyLine && <div className="small" style={{ color: "var(--bad)", fontWeight: 700 }}>{x.t.emergencyLine}</div>}
      {x.t.stopLine && <div className="small" style={{ color: "var(--bad)" }}>{x.t.stopLine}</div>}
      <div className="small" style={{ whiteSpace: "pre-wrap" }}><b>Earl:</b> {x.t.reply}</div>
      {x.t.note && <div className="tiny muted">{x.t.note}</div>}
      {x.t.sources?.length > 0 && <div className="tiny"><b>Sources:</b>{x.t.sources.map((s: any) => <div key={s.n}>[{s.n}] {s.url ? <a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a> : s.title}{s.ref ? `, ${s.ref}` : ""}</div>)}</div>}
      {x.t.matched && <div className="tiny muted">Trigger words matched: {x.t.matched.length ? x.t.matched.map((m: any) => `${m.title} (${m.hits.join(", ") || "title words"})`).join(" · ") : "no truck cards"}</div>}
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
  const [tab, setTab] = useState<"cards" | "sources" | "review" | "test">("cards");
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
      <button className={tab === "sources" ? "btn-primary" : ""} onClick={() => setTab("sources")}>Sources</button>
      <button className={tab === "review" ? "btn-primary" : ""} onClick={() => setTab("review")}>To review {d.toReview ? <span className="badge">{d.toReview}</span> : null}</button>
      <button className={tab === "test" ? "btn-primary" : ""} onClick={() => setTab("test")}>Test console</button>
    </div>
    {tab === "cards" && <Cards reloadOverview={o.reload} />}
    {tab === "sources" && <Sources />}
    {tab === "review" && <Review onMakeCard={() => setTab("cards")} />}
    {tab === "test" && <TestConsole apiKey={d.apiKey} />}
  </div>;
}
