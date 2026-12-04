import { StrictMode, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./waitlist.css";
import { brand } from "../../../shared/brand";
import {
  CLIENT_ROLES, CONSENT_EMAIL, CONSENT_SMS, POLL, POLL_OPTIONAL, PROVIDER_ROLES, REFERRAL_JUMP, WAITLIST_SERVICES, type PollQuestion, type Side,
} from "../../../shared/waitlist";

/* Public waitlist (W1-W8). Standalone: no app sign-in, no app code, served outside the demo lock. */

const TOKEN_KEY = "hbt_waitlist_token";
const store = {
  get: () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set: (t: string) => { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* private mode: status still shows this visit */ } },
  clear: () => { try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } },
};

async function call<T>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { "x-hbt": "1" };
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.token) headers["x-waitlist-token"] = init.token;
  const r = await fetch("/api/waitlist" + path, { method: init.method ?? (init.body !== undefined ? "POST" : "GET"), headers, body: init.body !== undefined ? JSON.stringify(init.body) : undefined, credentials: "same-origin" });
  const data = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
  if (!r.ok) { const e: any = new Error(data?.error ?? "Something went wrong. Please try again."); e.code = data?.code; e.status = r.status; throw e; }
  return data as T;
}

interface Stats { metroName: string; providerGoal: number; betaText: string; show: boolean; metroProviders?: number; metroClients?: number }
interface Me { side: Side; firstName: string; refCode: string; referrals: number; position: number | null; pollDone: boolean; inLaunchMetro: boolean; token?: string }

const shareBase = () => location.origin + (location.pathname.startsWith("/waitlist") ? "/waitlist" : "/");
const refFromUrl = () => new URLSearchParams(location.search).get("ref")?.slice(0, 20) ?? "";

/* ---------- Hero picture: a live job alert, as a provider sees it in the app ---------- */
function AlertPhone() {
  return <div className="phone" aria-label="Example of a HeyBigTruck job alert">
    <div className="phone-bar"><span>9:41</span><span>HeyBigTruck</span></div>
    <div className="alert-card">
      <div className="alert-top"><span className="pill urgent">Urgent · roadside</span><span className="timer">9:12 left to accept</span></div>
      <div className="alert-title">Towing · Semi / Class 8</div>
      <div className="alert-meta">I-35E near Lancaster, TX · 6.4 mi away</div>
      <ul className="alert-list"><li>Won't start, air pressure low</li><li>Loaded trailer, needs heavy wrecker</li></ul>
      <div className="alert-lock">Phone and exact pin unlock when you accept</div>
      <div className="alert-actions"><span className="btn-fake primary">Accept job</span><span className="btn-fake">Pass</span></div>
    </div>
    <div className="phone-foot">Example screen. Your alerts show real jobs near you.</div>
  </div>;
}

/* ---------- Sign-up form ---------- */
function JoinForm({ side, setSide, onJoined }: { side: Side; setSide: (s: Side) => void; onJoined: (m: Me) => void }) {
  const [f, setF] = useState({ name: "", company: "", email: "", phone: "", zip: "", role: "", services: [] as string[], consentSms: false, consentEmail: false, website: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: any) => setF((x) => ({ ...x, [k]: v }));
  const roles = side === "client" ? CLIENT_ROLES : PROVIDER_ROLES;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    if (!f.email && !f.phone) return setErr("Enter an email or a US mobile number so we can reach you.");
    if (!f.role) return setErr("Pick what describes you best.");
    if (side === "provider" && !f.services.length) return setErr("Pick at least one service you offer.");
    setBusy(true);
    try {
      const r = await call<Me & { token: string }>("/join", { body: { ...f, side, ref: refFromUrl() } });
      store.set(r.token);
      onJoined(r);
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  }

  return <form className="join" onSubmit={submit} noValidate>
    <div className="seg" role="tablist" aria-label="I am">
      <button type="button" role="tab" aria-selected={side === "client"} className={side === "client" ? "on" : ""} onClick={() => { setSide("client"); set("role", ""); }}>I need truck service</button>
      <button type="button" role="tab" aria-selected={side === "provider"} className={side === "provider" ? "on" : ""} onClick={() => { setSide("provider"); set("role", ""); }}>I run a shop or tow truck</button>
    </div>
    <div className="grid2">
      <label>Your name<input id="wl-name" autoComplete="name" value={f.name} onChange={(e) => set("name", e.target.value)} required maxLength={80} /></label>
      <label>ZIP code<input id="wl-zip" inputMode="numeric" autoComplete="postal-code" pattern="\d{5}" maxLength={5} value={f.zip} onChange={(e) => set("zip", e.target.value.replace(/\D/g, ""))} required /></label>
    </div>
    {side === "provider" && <label>Business name<input id="wl-company" autoComplete="organization" value={f.company} onChange={(e) => set("company", e.target.value)} maxLength={120} /></label>}
    <fieldset><legend>{side === "client" ? "I'm a" : "My business is a"}</legend>
      <div className="chips">{roles.map((r) => <label key={r.id} className={"chip" + (f.role === r.id ? " on" : "")}><input type="radio" name="role" value={r.id} checked={f.role === r.id} onChange={() => set("role", r.id)} />{r.label}</label>)}</div>
    </fieldset>
    {side === "provider" && <fieldset><legend>Services you offer</legend>
      <div className="chips">{WAITLIST_SERVICES.map((s) => { const on = f.services.includes(s.id); return <label key={s.id} className={"chip" + (on ? " on" : "")}>
        <input type="checkbox" checked={on} onChange={() => set("services", on ? f.services.filter((x) => x !== s.id) : [...f.services, s.id])} />{s.label}</label>; })}</div>
    </fieldset>}
    <div className="grid2">
      <label>Mobile number<input id="wl-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(214) 555-0123" value={f.phone} onChange={(e) => set("phone", e.target.value)} maxLength={30} /></label>
      <label>Email<input id="wl-email" type="email" autoComplete="email" value={f.email} onChange={(e) => set("email", e.target.value)} maxLength={160} /></label>
    </div>
    <p className="hint">Phone or email is enough. We never share them, and providers don't see your number until you book.</p>
    <div className="consents">
      <label className="check"><input type="checkbox" checked={f.consentSms} disabled={!f.phone} onChange={(e) => set("consentSms", e.target.checked)} /><span>{CONSENT_SMS}</span></label>
      <label className="check"><input type="checkbox" checked={f.consentEmail} disabled={!f.email} onChange={(e) => set("consentEmail", e.target.checked)} /><span>{CONSENT_EMAIL}</span></label>
    </div>
    {/* Honeypot for bots: hidden from people and screen readers */}
    <div className="hp" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => set("website", e.target.value)} /></label></div>
    {err && <p className="err" role="alert">{err}</p>}
    <button className="cta" type="submit" disabled={busy}>{busy ? "Joining…" : side === "client" ? "Join the waitlist" : "Apply as a Founding Provider"}</button>
    <p className="tiny">By joining you agree to our <a href="/waitlist/privacy">privacy notice</a>. No spam, and you can leave the list any time.</p>
  </form>;
}

/* ---------- After sign-up: the sticky part ---------- */
function Poll({ me, token, onDone }: { me: Me; token: string; onDone: (m: Me) => void }) {
  const qs: PollQuestion[] = [...POLL[me.side], ...POLL_OPTIONAL];
  const [a, setA] = useState<Record<string, any>>({});
  const [interview, setInterview] = useState<boolean | undefined>(undefined);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (id: string, opt: string) => setA((x) => { const cur: string[] = x[id] ?? []; return { ...x, [id]: cur.includes(opt) ? cur.filter((v) => v !== opt) : [...cur, opt] }; });
  async function send() {
    setBusy(true); setErr("");
    try { onDone(await call<Me>("/poll", { body: { token, answers: a, interviewOk: interview } })); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return <div className="poll">
    <h3>Three quick taps to shape what we build first</h3>
    {qs.map((qn) => <fieldset key={qn.id}><legend>{qn.q}{qn.optional && <span className="opt"> (optional)</span>}</legend>
      {qn.kind === "text" ? <textarea rows={2} maxLength={500} value={a[qn.id] ?? ""} onChange={(e) => setA({ ...a, [qn.id]: e.target.value })} aria-label={qn.q} />
        : <div className="chips">{qn.options!.map((op) => { const on = qn.kind === "one" ? a[qn.id] === op.id : (a[qn.id] ?? []).includes(op.id);
          return <label key={op.id} className={"chip" + (on ? " on" : "")}><input type={qn.kind === "one" ? "radio" : "checkbox"} name={qn.id} checked={on}
            onChange={() => qn.kind === "one" ? setA({ ...a, [qn.id]: op.id }) : toggle(qn.id, op.id)} />{op.label}</label>; })}{qn.kind === "many" && <span className="tiny">Pick all that apply</span>}</div>}
    </fieldset>)}
    <fieldset><legend>Can we call you for a 10-minute chat? <span className="opt">(optional)</span></legend>
      <div className="chips">{[[true, "Yes, call me"], [false, "No thanks"]].map(([v, l]) => <label key={String(v)} className={"chip" + (interview === v ? " on" : "")}>
        <input type="radio" name="interview" checked={interview === v} onChange={() => setInterview(v as boolean)} />{l as string}</label>)}</div>
    </fieldset>
    {err && <p className="err" role="alert">{err}</p>}
    <button className="cta" type="button" onClick={send} disabled={busy}>{busy ? "Saving…" : "Send my answers"}</button>
  </div>;
}

function Share({ code }: { code: string }) {
  const link = `${shareBase()}?ref=${code}`;
  const [copied, setCopied] = useState(false);
  const text = "I joined the HeyBigTruck waitlist for verified truck repair, towing and tires. Join with my link:";
  return <div className="share">
    <div className="share-link"><input readOnly value={link} aria-label="Your invite link" onFocus={(e) => e.target.select()} />
      <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* select the field instead */ } }}>{copied ? "Copied" : "Copy"}</button></div>
    <div className="share-row">
      <a href={`sms:?&body=${encodeURIComponent(text + " " + link)}`}>Text a friend</a>
      <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`} target="_blank" rel="noopener noreferrer">Share on Facebook</a>
      <a href={`mailto:?subject=${encodeURIComponent("HeyBigTruck waitlist")}&body=${encodeURIComponent(text + " " + link)}`}>Email</a>
    </div>
  </div>;
}

function Joined({ me, token, stats, onUpdate, onReset }: { me: Me; token: string; stats: Stats | null; onUpdate: (m: Me) => void; onReset: () => void }) {
  const metro = stats?.metroName ?? "our launch city";
  return <div className="joined" id="you">
    <p className="kicker">{me.side === "client" ? "You're on the list" : "Application received"}, {me.firstName}.</p>
    {me.side === "client"
      ? <div className="big-num"><span className="n">#{me.position}</span><span className="l">your place in line</span></div>
      : <div className="founding"><b>Founding Provider application</b><span>We'll be in touch to check your documents (USDOT, insurance, licence) and your trucks. The first {stats?.providerGoal ?? 50} verified providers in {metro} get the free plan through the beta and a Founding Provider badge.</span></div>}
    {!me.inLaunchMetro && <p className="note">We're starting in {metro}. Your ZIP is outside it for now, and every sign-up from your area counts as a vote for where we open next.</p>}
    {stats?.show && <div className="counter"><div><b>{stats.metroProviders}</b> of {stats.providerGoal} providers</div><div><b>{stats.metroClients}</b> drivers and fleets</div><span>signed up in {metro}</span></div>}
    {!me.pollDone ? <Poll me={me} token={token} onDone={onUpdate} /> : <p className="thanks">Thanks for your answers. They decide what we launch first.</p>}
    <h3>{me.side === "client" ? `Move up ${REFERRAL_JUMP} places for every friend who joins` : "Know another good shop or tow operator? Send them your link"}</h3>
    <Share code={me.refCode} />
    <p className="tiny">{me.referrals ? `${me.referrals} ${me.referrals === 1 ? "person has" : "people have"} joined with your link.` : "Nobody has joined with your link yet."}
      {" "}<button className="linkish" type="button" onClick={onReset}>Not you? Start over</button></p>
  </div>;
}

/* ---------- Static sections ---------- */
const HOW: Record<Side, [string, string][]> = {
  client: [["Ask for help", "Tap the problem, share your spot. Urgent jobs alert nearby verified providers."],
    ["A provider accepts", "Urgent requests give providers 10 minutes to accept. You see who's coming, their trucks and a live ETA."],
    ["Approve the quote, pay in the app", "See the all-in price first. Pay in the app and get a receipt you can hand to your fleet."]],
  provider: [["Get alerted", "Jobs near you arrive with the truck, the problem and the distance. Pick the ones that fit."],
    ["Accept and go", "The customer's phone and exact pin unlock when you accept. Share your ETA, chat, send photos."],
    ["Quote and get paid", "Send the quote in the app. The customer approves and pays before you mark the job done."]],
};
const WHY: [string, string][] = [
  ["Verified, not just listed", "Every provider's documents and trucks are checked with live photos, and re-checked every 180 days."],
  ["Live alerts with a countdown", "Urgent jobs go out at once. No calling down a list at 2 a.m."],
  ["Your number stays private", "Providers see a rough area until they accept. Your phone and exact location unlock only for the one who takes the job."],
  ["Price before work starts", "Quotes and payment happen in the app, so there are no surprise totals."],
];
const FAQ: Record<Side, [string, string][]> = {
  client: [
    ["When does HeyBigTruck launch?", "We're starting with a beta in one metro, then opening to everyone there. Waitlist members get in first and hear the date before anyone else."],
    ["How much does it cost to join?", "Joining the waitlist is free. In the app you pay for the job itself; the price you approve is the all-in price."],
    ["Which services will be available?", "Repair, roadside, towing and tires first. The poll after you sign up helps us decide the order."],
    ["I'm outside the launch city. Should I still join?", "Yes. Sign-ups by ZIP code decide where we open next."],
    ["How do you check providers?", "We check business documents such as USDOT and insurance, and each truck or piece of equipment with live photos. Approvals expire and are re-checked."],
    ["Will my phone number be shared?", "No. Providers only see it after they accept your job. We never sell your details."],
    ["Can my fleet use one account?", "Fleet accounts are on the plan for the beta. Pick \"Fleet owner or manager\" when you join and we'll contact you."],
    ["How do I leave the list?", "Reply STOP to any text, use the unsubscribe link in any email, or contact us and we'll remove you."],
  ],
  provider: [
    ["What is a Founding Provider?", "One of the first verified providers in a launch city. You get the free plan through the beta and a Founding Provider badge on your profile."],
    ["What does it cost?", "Nothing during the beta for Founding Providers. Pricing after the beta will be announced well before it applies, and the poll helps us set it."],
    ["What documents do I need?", "Your business details, USDOT number if you have one, proof of insurance and, for towing, your licence where your state requires one. We'll walk you through it."],
    ["How do jobs reach me?", "You set your services and how far you'll drive. Matching jobs alert your phone with a countdown; you choose which to accept."],
    ["Who pays me, and when?", "Customers pay in the app after approving your quote. Payout timing will be confirmed before the beta starts."],
    ["Can my whole team use it?", "Yes. Owners can add dispatchers and technicians with their own sign-ins."],
    ["Do I have to take every job?", "No. Accept the jobs that fit. Your ratings and trust score show on your profile, so good work is visible."],
    ["I'm outside the launch city. Should I apply?", "Yes. Providers in an area are the main reason we open there next."],
  ],
};

function Faq({ side, setSide }: { side: Side; setSide: (s: Side) => void }) {
  return <section className="band" id="faq"><div className="inner">
    <h2>Questions</h2>
    <div className="seg small" role="tablist" aria-label="FAQ for">
      <button type="button" role="tab" aria-selected={side === "client"} className={side === "client" ? "on" : ""} onClick={() => setSide("client")}>Drivers and fleets</button>
      <button type="button" role="tab" aria-selected={side === "provider"} className={side === "provider" ? "on" : ""} onClick={() => setSide("provider")}>Providers</button>
    </div>
    <div className="faq">{FAQ[side].map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
  </div></section>;
}

function Privacy() {
  return <main className="privacy inner">
    <p><a href="/waitlist">← Back to the waitlist</a></p>
    <h1>Waitlist privacy notice</h1>
    <p className="tiny">Version 2026-12-05 · draft for legal review</p>
    <h2>Who we are</h2><p>HeyBigTruck is being set up as a US company. Until it is formed, the waitlist is run by HeyBigTruck's founder. Contact: {brand.supportEmail}.</p>
    <h2>What we collect</h2><p>Your name, ZIP code, email and/or mobile number, what describes you (for example owner-operator or tow company), your business name and services if you are a provider, your poll answers, who invited you, and when you agreed to texts or emails. We also keep a one-way scrambled version of your internet address to stop spam sign-ups.</p>
    <h2>Why</h2><p>To tell you about the launch and your place on the list, to plan which services and cities come first, and, if you said yes, to call you for a short interview. Providers' details are used to start verification.</p>
    <h2>Texts and emails</h2><p>We only text or email you if you ticked the box for it. Reply STOP to any text or use the unsubscribe link in any email, and we stop.</p>
    <h2>Sharing</h2><p>We don't sell your details. We share them only with services that help us run the list (hosting, email and text delivery), or when the law requires it.</p>
    <h2>Keeping and deleting</h2><p>We keep waitlist details until launch plus 12 months, or until you ask us to delete them. To see, change or delete your details, contact {brand.supportEmail}.</p>
  </main>;
}

/* ---------- Page ---------- */
function Page() {
  const [side, setSide] = useState<Side>(() => (new URLSearchParams(location.search).get("as") === "provider" ? "provider" : "client"));
  const [faqSide, setFaqSide] = useState<Side>(side);
  const [stats, setStats] = useState<Stats | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => { call<Stats>("/stats").then(setStats).catch(() => {}); }, []);
  useEffect(() => {
    const t = store.get();
    if (!t) return;
    call<Me>("/me", { token: t }).then((m) => { setMe(m); setToken(t); }).catch((e) => { if (e.status === 404) store.clear(); });
  }, []);
  useEffect(() => { setFaqSide(side); }, [side]);

  const joined = (m: Me & { token?: string }) => { setMe(m); if (m.token) setToken(m.token); requestAnimationFrame(() => document.getElementById("you")?.scrollIntoView({ behavior: "smooth", block: "start" })); };
  const reset = () => { store.clear(); setMe(null); setToken(null); };
  const metro = stats?.metroName ?? "Dallas–Fort Worth";
  const go = (s: Side) => { setSide(s); document.getElementById("join")?.scrollIntoView({ behavior: "smooth", block: "start" }); };

  return <>
    <header className="top"><div className="inner top-row">
      <a className="mark" href="/waitlist"><img src="/icon.svg" width={28} height={28} alt="" /><span>Hey<b>Big</b>Truck</span></a>
      <nav><a href="#how">How it works</a><a href="#founding">Providers</a><a href="#faq">FAQ</a></nav>
    </div></header>

    <section className="hero"><div className="inner hero-grid">
      <div className="hero-copy">
        <p className="kicker">{stats?.betaText || `Launching first in ${metro}`}</p>
        <h1>Broke down? Verified truck help that accepts in minutes.</h1>
        <p className="lede">Repair, towing and tires from checked providers near you, with live alerts, the price up front and payment in the app.</p>
        <div className="doors">
          <button className="door" type="button" onClick={() => go("client")}><b>I need truck service</b><span>Owner-operators, drivers, fleets</span></button>
          <button className="door alt" type="button" onClick={() => go("provider")}><b>I run a shop or tow truck</b><span>Become a Founding Provider</span></button>
        </div>
      </div>
      <AlertPhone />
    </div></section>

    <section className="band join-band" id="join"><div className="inner join-grid">
      <div className="join-copy">
        <h2>{me ? "Your spot" : side === "client" ? "Get early access" : "Become a Founding Provider"}</h2>
        {!me && <p>{side === "client" ? "Join free. You'll hear the launch date first, and you can move up the list by inviting other drivers." : `The first ${stats?.providerGoal ?? 50} verified providers in ${metro} get the free plan through the beta and a Founding Provider badge.`}</p>}
        {stats?.show && !me && <div className="counter"><div><b>{stats.metroProviders}</b> of {stats.providerGoal} providers</div><div><b>{stats.metroClients}</b> drivers and fleets</div><span>signed up in {metro}</span></div>}
      </div>
      <div className="card">{me && token ? <Joined me={me} token={token} stats={stats} onUpdate={setMe} onReset={reset} /> : <JoinForm side={side} setSide={setSide} onJoined={joined} />}</div>
    </div></section>

    <section className="band" id="how"><div className="inner">
      <h2>How it works</h2>
      <div className="how">{(["client", "provider"] as Side[]).map((s) => <div key={s} className="how-col"><h3>{s === "client" ? "For drivers and fleets" : "For providers"}</h3>
        <ol>{HOW[s].map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}</ol></div>)}</div>
    </div></section>

    <section className="band dark"><div className="inner">
      <h2>Why not just call around?</h2>
      <div className="why">{WHY.map(([t, d]) => <div key={t}><b>{t}</b><span>{d}</span></div>)}</div>
    </div></section>

    <section className="band" id="founding"><div className="inner founding-grid">
      <div><h2>Founding Provider offer</h2>
        <p>For repair shops, mobile mechanics, tow and tire operators in {metro}.</p>
        <ul className="ticks"><li>Free plan through the beta</li><li>Founding Provider badge on your profile</li><li>Jobs come to you with a countdown; take the ones that fit</li><li>Your say in pricing before it's set</li></ul>
        <p className="small">Limited to the first {stats?.providerGoal ?? 50} verified providers in {metro}.</p>
        <button className="cta inline" type="button" onClick={() => go("provider")}>Apply as a Founding Provider</button></div>
      <div className="checks"><h3>What we check</h3><ul><li>Business details and USDOT number</li><li>Proof of insurance, with its expiry date</li><li>Towing licence where the state requires one</li><li>Each truck and piece of equipment, by live photo</li><li>Re-check every 180 days</li></ul></div>
    </div></section>

    <Faq side={faqSide} setSide={setFaqSide} />

    <section className="band closing"><div className="inner"><h2>Be first when we launch in {metro}.</h2>
      <div className="doors center"><button className="door" type="button" onClick={() => go("client")}><b>Join as a driver or fleet</b></button><button className="door alt" type="button" onClick={() => go("provider")}><b>Apply as a provider</b></button></div></div></section>

    <footer className="foot"><div className="inner foot-row">
      <span>© {new Date().getFullYear()} {brand.name}</span>
      <span>Questions: {brand.supportEmail}</span>
      <a href="/waitlist/privacy">Privacy notice</a>
    </div></footer>
  </>;
}

function App(): ReactNode {
  return location.pathname.replace(/\/$/, "") === "/waitlist/privacy" ? <Privacy /> : <Page />;
}

const c = brand.colors;
Object.entries({ "--accent": c.accent, "--ink": c.ink, "--muted": c.muted, "--line": c.line }).forEach(([k, v]) => document.documentElement.style.setProperty(k, v));
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
