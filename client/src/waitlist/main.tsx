import { StrictMode, useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/montserrat/400.css";
import "@fontsource/montserrat/600.css";
import "@fontsource/montserrat/700.css";
import "@fontsource/montserrat/800.css";
import "./waitlist.css";
import { brand } from "../../../shared/brand";
import {
  CLIENT_ROLES, CONSENT_EMAIL, CONSENT_SMS, POLL, POLL_OPTIONAL, PROVIDER_ROLES, REFERRAL_JUMP, WAITLIST_SERVICES, type PollQuestion, type Side,
} from "../../../shared/waitlist";
import { COPY, SHOTS, type Copy, type Lang } from "./copy";

/*
 * Public landing page and waitlist (W1-W8, upgraded by LP1-LP14 on 2026-12-11).
 * Standalone bundle: no app sign-in, no app code, served outside the demo lock and on the public domain.
 * It names no city and shows no demo or pilot wording (LP17).
 */

const TOKEN_KEY = "hbt_waitlist_token";
const LANG_KEY = "hbt_lang"; // shared with the app, so the choice carries over
const store = {
  get: (k = TOKEN_KEY) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (t: string, k = TOKEN_KEY) => { try { localStorage.setItem(k, t); } catch { /* private mode */ } },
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

interface Stats { providerGoal: number; betaText: string; show: boolean; analyticsToken: string | null; metroProviders?: number; metroClients?: number }
interface Me { side: Side; firstName: string; refCode: string; referrals: number; position: number | null; pollDone: boolean; token?: string }
interface Recall { campaign: string; date: string; component: string; summary: string; consequence: string; remedy: string; parkIt: boolean }

const shareBase = () => location.origin + (location.pathname.startsWith("/waitlist") ? "/waitlist" : "/");
const refFromUrl = () => new URLSearchParams(location.search).get("ref")?.slice(0, 20) ?? "";
const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

/* Spanish labels for the shared role, service and poll lists (English is the source in shared/waitlist.ts). */
const ES_LABELS: Record<string, string> = {
  "Owner-operator": "Dueño-operador", "Fleet owner or manager": "Dueño o gerente de flota", "Company driver": "Chofer de compañía", "Dispatcher": "Despachador",
  "Repair shop": "Taller de reparación", "Mobile mechanic": "Mecánico móvil", "Towing / wrecker": "Grúa", "Tire service": "Servicio de llantas", "Parts supplier": "Venta de piezas",
  "Other truck service": "Otro servicio para camiones", "Repair": "Reparación", "Roadside / mobile repair": "Reparación en carretera / móvil", "Towing": "Grúa", "Tires": "Llantas", "Parts": "Piezas",
  "What cost you the most time or money in the last 12 months?": "¿Qué le costó más tiempo o dinero en los últimos 12 meses?",
  "Roadside breakdown": "Avería en carretera", "Finding a shop I trust": "Encontrar un taller de confianza", "Tire blowout": "Llanta reventada", "Towing price": "Precio de la grúa",
  "Waiting for parts": "Esperar piezas", "Something else": "Otra cosa", "How do you find help today?": "¿Cómo busca ayuda hoy?", "Fleet or dispatch": "Flota o despacho",
  "A truck service app": "Una app de servicio", "Facebook groups": "Grupos de Facebook", "A shop I already know": "Un taller que ya conozco", "How would you want to pay?": "¿Cómo le gustaría pagar?",
  "Card": "Tarjeta", "Fleet card or money code": "Tarjeta de flota o money code", "My company pays": "Paga mi compañía", "Cash": "Efectivo",
  "Where do most of your jobs come from today?": "¿De dónde vienen la mayoría de sus trabajos hoy?", "Repeat customers": "Clientes que regresan", "Directories or apps": "Directorios o apps",
  "Fleets or brokers": "Flotas o brokers", "What does it cost you to get one new job today?": "¿Cuánto le cuesta hoy conseguir un trabajo nuevo?",
  "Nothing, word of mouth": "Nada, de boca en boca", "Under $25": "Menos de $25", "$25 to $75": "De $25 a $75", "More than $75": "Más de $75", "Not sure": "No estoy seguro", "How far will you drive for a roadside job?": "¿Qué tan lejos maneja para un trabajo en carretera?",
  "What should we build that nobody does well today?": "¿Qué deberíamos construir que nadie hace bien hoy?",
};
const L = (lang: Lang, s: string) => (lang === "es" ? ES_LABELS[s] ?? s : s);

/* ---------- Phone frame with a real app screenshot (LP4) ---------- */
function Phone({ src, alt, label, eager }: { src: string; alt: string; label?: string; eager?: boolean }) {
  return <figure className="phone">
    <img src={src} alt={alt} width={390} height={844} loading={eager ? "eager" : "lazy"} decoding="async" />
    {label && <figcaption>{label}</figcaption>}
  </figure>;
}

/* ---------- Sign-up form (LP3 consent) ---------- */
function JoinForm({ c, lang, side, setSide, onJoined, idPrefix }: { c: Copy; lang: Lang; side: Side; setSide: (s: Side) => void; onJoined: (m: Me) => void; idPrefix: string }) {
  const [f, setF] = useState({ name: "", company: "", email: "", phone: "", zip: "", role: "", services: [] as string[], consentSms: false, consentEmail: false, website: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: any) => setF((x) => ({ ...x, [k]: v }));
  const roles = side === "client" ? CLIENT_ROLES : PROVIDER_ROLES;
  const id = (s: string) => `${idPrefix}-${s}`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr("");
    if (!f.email && !f.phone) return setErr(c.form.errContact);
    if (!f.role) return setErr(c.form.errRole);
    if (side === "provider" && !f.services.length) return setErr(c.form.errService);
    setBusy(true);
    try {
      const r = await call<Me & { token: string }>("/join", { body: { ...f, side, ref: refFromUrl() } });
      store.set(r.token);
      onJoined(r);
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  }

  return <form className="join" onSubmit={submit} noValidate>
    <div className="seg" role="tablist" aria-label={c.form.iAm}>
      <button type="button" role="tab" aria-selected={side === "client"} className={side === "client" ? "on" : ""} onClick={() => { setSide("client"); set("role", ""); }}>{c.form.client}</button>
      <button type="button" role="tab" aria-selected={side === "provider"} className={side === "provider" ? "on" : ""} onClick={() => { setSide("provider"); set("role", ""); }}>{c.form.provider}</button>
    </div>
    <div className="grid2">
      <label htmlFor={id("name")}>{c.form.name}<input id={id("name")} autoComplete="name" value={f.name} onChange={(e) => set("name", e.target.value)} required maxLength={80} /></label>
      <label htmlFor={id("zip")}>{c.form.zip}<input id={id("zip")} inputMode="numeric" autoComplete="postal-code" pattern="\d{5}" maxLength={5} value={f.zip} onChange={(e) => set("zip", e.target.value.replace(/\D/g, ""))} required aria-describedby={id("zipwhy")} /></label>
    </div>
    <p className="hint" id={id("zipwhy")}>{c.join.zipWhy}</p>
    {side === "provider" && <label htmlFor={id("company")}>{c.form.company}<input id={id("company")} autoComplete="organization" value={f.company} onChange={(e) => set("company", e.target.value)} maxLength={120} /></label>}
    <fieldset><legend>{side === "client" ? c.form.iAm : c.form.myBusiness}</legend>
      <div className="chips">{roles.map((r) => <label key={r.id} className={"chip" + (f.role === r.id ? " on" : "")}><input type="radio" name={id("role")} value={r.id} checked={f.role === r.id} onChange={() => set("role", r.id)} />{L(lang, r.label)}</label>)}</div>
    </fieldset>
    {side === "provider" && <fieldset><legend>{c.form.services}</legend>
      <div className="chips">{WAITLIST_SERVICES.map((s) => { const on = f.services.includes(s.id); return <label key={s.id} className={"chip" + (on ? " on" : "")}>
        <input type="checkbox" checked={on} onChange={() => set("services", on ? f.services.filter((x) => x !== s.id) : [...f.services, s.id])} />{L(lang, s.label)}</label>; })}</div>
    </fieldset>}
    <div className="grid2">
      <label htmlFor={id("phone")}>{c.form.phone}<input id={id("phone")} type="tel" inputMode="tel" autoComplete="tel" placeholder="(214) 555-0123" value={f.phone} onChange={(e) => set("phone", e.target.value)} maxLength={30} /></label>
      <label htmlFor={id("email")}>{c.form.email}<input id={id("email")} type="email" autoComplete="email" value={f.email} onChange={(e) => set("email", e.target.value)} maxLength={160} /></label>
    </div>
    <p className="hint">{c.form.hint}</p>
    {/* LP3: optional, unticked, separate boxes. The English wording is the legal text saved with the sign-up (CONSENT_VERSION). */}
    <div className="consents">
      <label className="check"><input type="checkbox" checked={f.consentSms} disabled={!f.phone} onChange={(e) => set("consentSms", e.target.checked)} />
        <span><b>{c.form.smsTitle}.</b> {CONSENT_SMS} <a href="/policy/privacy">{c.form.privacy}</a> · <a href="/policy/terms">{c.form.terms}</a></span></label>
      <label className="check"><input type="checkbox" checked={f.consentEmail} disabled={!f.email} onChange={(e) => set("consentEmail", e.target.checked)} />
        <span><b>{c.form.emailTitle}.</b> {CONSENT_EMAIL}</span></label>
    </div>
    <div className="hp" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => set("website", e.target.value)} /></label></div>
    {err && <p className="err" role="alert">{err}</p>}
    <button className="cta" type="submit" disabled={busy}>{busy ? c.form.busy : side === "client" ? c.form.submitClient : c.form.submitProvider}</button>
    <p className="tiny">{c.form.legalPrefix} <a href="/policy/privacy">{c.form.privacy}</a>. {c.form.legalSuffix}</p>
  </form>;
}

/* ---------- After sign-up ---------- */
function Poll({ c, lang, me, token, onDone }: { c: Copy; lang: Lang; me: Me; token: string; onDone: (m: Me) => void }) {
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
    <h3>{c.poll.title}</h3>
    {qs.map((qn) => <fieldset key={qn.id}><legend>{L(lang, qn.q)}{qn.optional && <span className="opt"> {c.poll.optional}</span>}</legend>
      {qn.kind === "text" ? <textarea rows={2} maxLength={500} value={a[qn.id] ?? ""} onChange={(e) => setA({ ...a, [qn.id]: e.target.value })} aria-label={L(lang, qn.q)} />
        : <div className="chips">{qn.options!.map((op) => { const on = qn.kind === "one" ? a[qn.id] === op.id : (a[qn.id] ?? []).includes(op.id);
          return <label key={op.id} className={"chip" + (on ? " on" : "")}><input type={qn.kind === "one" ? "radio" : "checkbox"} name={qn.id} checked={on}
            onChange={() => qn.kind === "one" ? setA({ ...a, [qn.id]: op.id }) : toggle(qn.id, op.id)} />{L(lang, op.label)}</label>; })}{qn.kind === "many" && <span className="tiny">{c.poll.pickAll}</span>}</div>}
    </fieldset>)}
    <fieldset><legend>{c.poll.interview} <span className="opt">{c.poll.optional}</span></legend>
      <div className="chips">{([[true, c.poll.yes], [false, c.poll.no]] as [boolean, string][]).map(([v, l]) => <label key={String(v)} className={"chip" + (interview === v ? " on" : "")}>
        <input type="radio" name="interview" checked={interview === v} onChange={() => setInterview(v)} />{l}</label>)}</div>
    </fieldset>
    {err && <p className="err" role="alert">{err}</p>}
    <button className="cta" type="button" onClick={send} disabled={busy}>{busy ? c.poll.busy : c.poll.send}</button>
  </div>;
}

function Share({ c, code }: { c: Copy; code: string }) {
  const link = `${shareBase()}?ref=${code}`;
  const [copied, setCopied] = useState(false);
  return <div className="share">
    <div className="share-link"><input readOnly value={link} aria-label={c.share.label} onFocus={(e) => e.target.select()} />
      <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* select instead */ } }}>{copied ? c.share.copied : c.share.copy}</button></div>
    <div className="share-row">
      <a href={`sms:?&body=${encodeURIComponent(c.share.text + " " + link)}`}>{c.share.sms}</a>
      <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`} target="_blank" rel="noopener noreferrer">{c.share.fb}</a>
      <a href={`mailto:?subject=${encodeURIComponent("HeyBigTruck")}&body=${encodeURIComponent(c.share.text + " " + link)}`}>{c.share.email}</a>
    </div>
  </div>;
}

function Joined({ c, lang, me, token, stats, onUpdate, onReset }: { c: Copy; lang: Lang; me: Me; token: string; stats: Stats | null; onUpdate: (m: Me) => void; onReset: () => void }) {
  return <div className="joined" id="you">
    <p className="kicker">{me.side === "client" ? c.joined.onList : c.joined.applied}, {me.firstName}.</p>
    {me.side === "client"
      ? <div className="big-num"><span className="n">#{me.position}</span><span className="l">{c.joined.place}</span></div>
      : <div className="founding"><b>{c.joined.founding}</b><span>{c.joined.foundingBody}</span></div>}
    {stats?.show && <p className="counter">{c.joined.counters(stats.metroProviders ?? 0, stats.metroClients ?? 0)}</p>}
    {!me.pollDone ? <Poll c={c} lang={lang} me={me} token={token} onDone={onUpdate} /> : <p className="thanks">{c.joined.pollThanks}</p>}
    <h3>{me.side === "client" ? c.joined.refClient(REFERRAL_JUMP) : c.joined.refProvider}</h3>
    <Share c={c} code={me.refCode} />
    <p className="tiny">{me.referrals ? c.joined.joinedN(me.referrals) : c.joined.nobody}{" "}<button className="linkish" type="button" onClick={onReset}>{c.joined.startOver}</button></p>
  </div>;
}

/* ---------- LP5: free recall check ---------- */
function RecallCheck({ c }: { c: Copy }) {
  const [f, setF] = useState({ year: "", make: "", model: "" });
  const [res, setRes] = useState<{ count: number; recalls: Recall[] } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(""); setRes(null); setBusy(true);
    try { setRes(await call(`/recalls?${new URLSearchParams(f)}`)); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return <section className="band recall" id="recalls"><div className="inner recall-grid">
    <div>
      <h2>{c.recall.title}</h2>
      <p className="lede-dark">{c.recall.lead}</p>
      <form className="recall-form" onSubmit={submit}>
        <label htmlFor="rc-year">{c.recall.year}<input id="rc-year" inputMode="numeric" maxLength={4} placeholder="2021" value={f.year} onChange={(e) => setF({ ...f, year: e.target.value.replace(/\D/g, "") })} required /></label>
        <label htmlFor="rc-make">{c.recall.make}<input id="rc-make" placeholder="Freightliner" value={f.make} onChange={(e) => setF({ ...f, make: e.target.value })} maxLength={40} required /></label>
        <label htmlFor="rc-model">{c.recall.model}<input id="rc-model" placeholder="Cascadia" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} maxLength={40} required /></label>
        <button className="cta" type="submit" disabled={busy}>{busy ? c.recall.busy : c.recall.go}</button>
      </form>
      {err && <p className="err" role="alert">{err}</p>}
      <p className="tiny">{c.recall.appNote}</p>
    </div>
    <div className="recall-out" aria-live="polite">
      {res && (res.count === 0 ? <p className="none">{c.recall.none}</p> : <>
        <p className="found"><b>{c.recall.found(res.count)}</b></p>
        <p className="may">{c.recall.mayApply}</p>
        <ul className="recalls">{res.recalls.map((r) => <li key={r.campaign}>
          <div className="rc-top"><b>{r.component || "Recall"}</b><span>{r.campaign}{r.date ? ` · ${r.date}` : ""}</span></div>
          {r.parkIt && <p className="park">{c.recall.parkIt}</p>}
          <p>{r.summary}</p>
          {r.remedy && <p className="tiny"><b>{c.recall.remedy}:</b> {r.remedy}</p>}
        </li>)}</ul>
        <p className="tiny">{c.recall.source}</p>
      </>)}
      {!res && <Phone src="/landing/c6-truck-file.webp" alt="" label={c.fleets.caption} />}
    </div>
  </div></section>;
}

/* ---------- LP11: ask a question ---------- */
function Ask({ c, lang, side, prefill }: { c: Copy; lang: Lang; side: Side; prefill?: { text: string; n: number } }) {
  const [f, setF] = useState({ name: "", contact: "", question: "", website: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  // AI8: "Talk to a person" in Big Earl's chat opens this form with the chat question filled in.
  useEffect(() => { if (prefill?.n) { setF((x) => ({ ...x, question: prefill.text })); setDone(false); } }, [prefill?.n]);
  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    try { await call("/question", { body: { ...f, side, lang } }); setDone(true); }
    catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return <div className="ask card" id="ask">
    <h3>{c.ask.title}</h3>
    <p className="small">{c.ask.lead}</p>
    {done ? <p className="thanks" role="status">{c.ask.done}</p> : <form onSubmit={submit} noValidate>
      <div className="grid2">
        <label htmlFor="ask-name">{c.ask.name}<input id="ask-name" autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={80} /></label>
        <label htmlFor="ask-contact">{c.ask.contact}<input id="ask-contact" autoComplete="email" value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} maxLength={160} /></label>
      </div>
      <label htmlFor="ask-q">{c.ask.question}<textarea id="ask-q" rows={3} maxLength={1000} value={f.question} onChange={(e) => setF({ ...f, question: e.target.value })} /></label>
      <div className="hp" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></label></div>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="cta secondary" type="submit" disabled={busy}>{busy ? c.ask.busy : c.ask.send}</button>
    </form>}
  </div>;
}

function Tabs({ value, onChange, a, b, label, small }: { value: Side; onChange: (s: Side) => void; a: string; b: string; label: string; small?: boolean }) {
  return <div className={"seg" + (small ? " small" : "")} role="tablist" aria-label={label}>
    <button type="button" role="tab" aria-selected={value === "client"} className={value === "client" ? "on" : ""} onClick={() => onChange("client")}>{a}</button>
    <button type="button" role="tab" aria-selected={value === "provider"} className={value === "provider" ? "on" : ""} onClick={() => onChange("provider")}>{b}</button>
  </div>;
}


/* ---------- Big Earl, AI helper (AI1-AI12). Hidden unless the owner switched him on and an AI key is set. ---------- */
const EARL = {
  en: { open: "Ask Big Earl", sub: "AI helper", title: "Big Earl", ai: "AI assistant · not a person or a licensed mechanic", close: "Close chat",
    notice: "Big Earl is an AI helper. He answers questions about HeyBigTruck and gives safe first checks for truck problems. Chats are saved for 90 days to improve answers. Don't share card numbers or passwords.",
    privacy: "Privacy Notice", sources: "Sources", start: "Start chat", hello: "Hey, I'm Big Earl, an AI helper for HeyBigTruck. Ask me about the app, or tell me what your truck is doing. If you're in danger or blocking traffic, call 911 first.",
    placeholder: "Type your question", send: "Send", busy: "Earl is typing…", person: "Talk to a person", unhelpful: "Not helpful", thanks: "Thanks. Staff will look at this answer.",
    join: "Join the waitlist", joined: "You're on the list.", already: "You're already on the list.", tryAgain: "Something went wrong. Try again." },
  es: { open: "Pregúntele a Big Earl", sub: "Asistente de IA", title: "Big Earl", ai: "Asistente de IA · no es una persona ni un mecánico certificado", close: "Cerrar chat",
    notice: "Big Earl es un asistente de inteligencia artificial. Responde preguntas sobre HeyBigTruck y da revisiones básicas y seguras para problemas del camión. Los chats se guardan 90 días para mejorar las respuestas. No comparta números de tarjeta ni contraseñas.",
    privacy: "Aviso de Privacidad", sources: "Fuentes", start: "Empezar chat", hello: "Hola, soy Big Earl, asistente de IA de HeyBigTruck. Pregúnteme sobre la app o cuénteme qué hace su camión. Si está en peligro o bloqueando el tráfico, llame primero al 911.",
    placeholder: "Escriba su pregunta", send: "Enviar", busy: "Earl está escribiendo…", person: "Hablar con una persona", unhelpful: "No me ayudó", thanks: "Gracias. El equipo revisará esta respuesta.",
    join: "Unirme a la lista", joined: "Ya está en la lista.", already: "Ya está en la lista.", tryAgain: "Algo salió mal. Intente de nuevo." },
};
interface EarlTurnView { reply: string; emergencyLine: string; stopLine: string; note: string; offerWaitlist: boolean; offerPerson: boolean; messageId: number;
  sources?: { n: number; title: string; ref: string; url: string }[] }
type EarlMsg = { who: "me"; text: string } | { who: "earl"; turn: EarlTurnView; flagged?: boolean };
const EARL_KEY = "hbt_earl";

function Earl({ c, lang, me, onJoined, onPerson }: { c: Copy; lang: Lang; me: Me | null; onJoined: (m: Me) => void; onPerson: (question: string) => void }) {
  const t = EARL[lang];
  const saved = (() => { try { return JSON.parse(sessionStorage.getItem(EARL_KEY) ?? "null"); } catch { return null; } })();
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [started, setStarted] = useState<boolean>(!!saved?.token);
  const [token, setToken] = useState<string>(saved?.token ?? "");
  const [msgs, setMsgs] = useState<EarlMsg[]>(saved?.msgs ?? []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinSide, setJoinSide] = useState<Side>("client");
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { call<{ available: boolean }>("/earl/status").then((r) => setAvailable(r.available)).catch(() => {}); }, []);
  useEffect(() => { try { sessionStorage.setItem(EARL_KEY, JSON.stringify({ token, msgs: msgs.slice(-40) })); } catch { /* private mode */ } }, [token, msgs]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [msgs, busy, joinOpen]);
  useEffect(() => { if (open && started) inputRef.current?.focus(); }, [open, started]);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [open]);
  if (!available) return null;

  async function send(e: FormEvent) {
    e.preventDefault();
    const m = text.trim();
    if (!m || busy) return;
    setErr(""); setBusy(true); setText(""); setMsgs((x) => [...x, { who: "me", text: m }]);
    try {
      const r = await call<{ token: string; turn: EarlTurnView }>("/earl/chat", { body: { ...(token ? { token } : {}), message: m, lang } });
      setToken(r.token);
      setMsgs((x) => [...x, { who: "earl", turn: r.turn }]);
    } catch (e: any) {
      if (e.code === "chat_not_found") setToken("");
      if (e.code === "earl_off") setAvailable(false);
      setErr(e.message || t.tryAgain); setText(m); setMsgs((x) => x.slice(0, -1));
    } finally { setBusy(false); }
  }
  const lastQuestion = (i: number) => { for (let j = i; j >= 0; j--) { const m = msgs[j]; if (m.who === "me") return m.text; } return ""; };
  const person = (i: number) => { if (token) call("/earl/outcome", { body: { token, outcome: "person" } }).catch(() => {}); setOpen(false); onPerson(lastQuestion(i)); };
  const flag = async (i: number, id: number) => {
    try { await call("/earl/feedback", { body: { token, messageId: id } }); setMsgs((x) => x.map((m, j) => (j === i && m.who === "earl" ? { ...m, flagged: true } : m))); } catch { /* ignore */ }
  };
  const joined = (m: Me) => { if (token) call("/earl/outcome", { body: { token, outcome: "signup" } }).catch(() => {}); setJoinOpen(false); onJoined(m); };

  return <>
    {!open && <button type="button" className="earl-fab" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={`${t.open}, ${t.sub}`}>
      <span className="earl-badge" aria-hidden="true">E</span><span><b>{t.open}</b><small>{t.sub}</small></span></button>}
    {open && <div className="earl" role="dialog" aria-modal="false" aria-label={`${t.title}, ${t.ai}`}>
      <div className="earl-head">
        <span className="earl-badge" aria-hidden="true">E</span>
        <div><b>{t.title}</b><small>{t.ai}</small></div>
        <button type="button" className="earl-x" onClick={() => setOpen(false)} aria-label={t.close}>×</button>
      </div>
      <div className="earl-body" aria-live="polite">
        {!started ? <div className="earl-notice">
          <p>{t.notice} <a href="/policy/privacy" target="_blank" rel="noopener">{t.privacy}</a>.</p>
          <button type="button" className="cta" onClick={() => setStarted(true)}>{t.start}</button>
        </div> : <>
          <div className="earl-msg earl-from"><p>{t.hello}</p></div>
          {msgs.map((m, i) => m.who === "me" ? <div key={i} className="earl-msg earl-me"><p>{m.text}</p></div> :
            <div key={i} className="earl-msg earl-from">
              {m.turn.emergencyLine && <p className="earl-alert" role="alert">{m.turn.emergencyLine}</p>}
              {m.turn.stopLine && <p className="earl-stop" role="alert">{m.turn.stopLine}</p>}
              {m.turn.reply.split(/\n{2,}/).map((para, k) => <p key={k}>{para}</p>)}
              {m.turn.note && <p className="earl-note">{m.turn.note}</p>}
              {!!m.turn.sources?.length && <div className="earl-sources"><span>{t.sources}</span>
                <ol>{m.turn.sources.map((x) => <li key={x.n}>{x.url ? <a href={x.url} target="_blank" rel="noopener noreferrer">{x.title}</a> : x.title}{x.ref ? `, ${x.ref}` : ""}</li>)}</ol></div>}
              <div className="earl-actions">
                {m.turn.offerWaitlist && !me && <button type="button" className="cta small" onClick={() => setJoinOpen(true)}>{t.join}</button>}
                <button type="button" className="earl-link" onClick={() => person(i)}>{t.person}</button>
                {m.turn.messageId > 0 && (m.flagged ? <span className="tiny">{t.thanks}</span> : <button type="button" className="earl-link muted" onClick={() => flag(i, m.turn.messageId)}>{t.unhelpful}</button>)}
              </div>
            </div>)}
          {busy && <div className="earl-msg earl-from"><p className="tiny">{t.busy}</p></div>}
          {joinOpen && <div className="earl-join">{me ? <p>{t.already}</p> : <JoinForm c={c} lang={lang} side={joinSide} setSide={setJoinSide} onJoined={joined} idPrefix="earl" />}</div>}
          <div ref={endRef} />
        </>}
      </div>
      {started && <form className="earl-input" onSubmit={send}>
        {err && <p className="err" role="alert">{err}</p>}
        <div className="row">
          <textarea ref={inputRef} rows={2} maxLength={800} value={text} placeholder={t.placeholder} aria-label={t.placeholder}
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(e as unknown as FormEvent); } }} />
          <button className="cta" type="submit" disabled={busy || !text.trim()}>{t.send}</button>
        </div>
      </form>}
    </div>}
  </>;
}

/* ---------- Page ---------- */
function Page() {
  const [lang, setLangState] = useState<Lang>(() => {
    const q = new URLSearchParams(location.search).get("lang");
    return q === "es" || q === "en" ? q : store.get(LANG_KEY) === "es" ? "es" : "en";
  });
  const c = COPY[lang];
  const [side, setSide] = useState<Side>(() => (new URLSearchParams(location.search).get("as") === "provider" ? "provider" : "client"));
  const [closingSide, setClosingSide] = useState<Side>(side);
  const [faqSide, setFaqSide] = useState<Side>(side);
  const [shotSide, setShotSide] = useState<Side>(side);
  const [stats, setStats] = useState<Stats | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [askPrefill, setAskPrefill] = useState({ text: "", n: 0 });

  const setLang = (l: Lang) => { setLangState(l); store.set(l, LANG_KEY); };
  useEffect(() => { document.documentElement.lang = lang; document.title = lang === "es" ? "HeyBigTruck: reparación, llantas y grúa para camiones. Muy pronto." : "HeyBigTruck: truck repair, tires and towing from screened shops. Launching soon."; }, [lang]);
  useEffect(() => { call<Stats>("/stats").then(setStats).catch(() => {}); }, []);
  useEffect(() => {
    const t = store.get();
    if (!t) return;
    call<Me>("/me", { token: t }).then((m) => { setMe(m); setToken(t); }).catch((e) => { if (e.status === 404) store.clear(); });
  }, []);
  useEffect(() => { setFaqSide(side); setShotSide(side); setClosingSide(side); }, [side]);

  // LP12: FAQ structured data for search (English, the indexed language).
  useEffect(() => {
    const s = document.createElement("script");
    s.type = "application/ld+json";
    s.text = JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage",
      mainEntity: [...COPY.en.faq.client, ...COPY.en.faq.provider].map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) });
    document.head.appendChild(s);
    return () => { s.remove(); };
  }, []);
  // LP12: cookieless Cloudflare Web Analytics, only when the owner sets CF_WEB_ANALYTICS_TOKEN.
  useEffect(() => {
    if (!stats?.analyticsToken || document.getElementById("cf-beacon")) return;
    const s = document.createElement("script");
    s.id = "cf-beacon"; s.defer = true; s.src = "https://static.cloudflareinsights.com/beacon.min.js";
    s.setAttribute("data-cf-beacon", JSON.stringify({ token: stats.analyticsToken }));
    document.body.appendChild(s);
  }, [stats?.analyticsToken]);

  const joined = (m: Me & { token?: string }) => { setMe(m); if (m.token) setToken(m.token); requestAnimationFrame(() => scrollTo("you")); };
  const reset = () => { store.clear(); setMe(null); setToken(null); };
  const go = (s: Side) => { setSide(s); scrollTo("join"); };

  const joinCard = me && token
    ? <Joined c={c} lang={lang} me={me} token={token} stats={stats} onUpdate={setMe} onReset={reset} />
    : <JoinForm c={c} lang={lang} side={side} setSide={setSide} onJoined={joined} idPrefix="wl" />;

  return <>
    <a className="skip" href="#join">{c.nav.join}</a>
    {/* 1 Header */}
    <header className="top"><div className="inner top-row">
      <a className="mark" href="/waitlist" aria-label="HeyBigTruck"><img src={brand.logo.onLight} width={44} height={44} alt="HeyBigTruck" /></a>
      <nav aria-label="Main"><a href="#how">{c.nav.how}</a><a href="#fleets">{c.nav.fleets}</a><a href="#shops">{c.nav.shops}</a><a href="#faq">{c.nav.faq}</a></nav>
      <div className="top-actions">
        <div className="lang" role="group" aria-label="Language / Idioma">
          <button type="button" aria-pressed={lang === "en"} className={lang === "en" ? "on" : ""} onClick={() => setLang("en")}>EN</button>
          <button type="button" aria-pressed={lang === "es"} className={lang === "es" ? "on" : ""} onClick={() => setLang("es")}>ES</button>
        </div>
        <a className="cta small" href="#join">{c.nav.join}</a>
      </div>
    </div></header>

    <main>
      {/* 2 Hero */}
      <section className="hero" id="top"><div className="inner hero-grid">
        <div className="hero-copy">
          <p className="kicker">{stats?.betaText || c.hero.kicker}</p>
          <h1>{c.hero.h1}</h1>
          <p className="lede">{c.hero.sub}</p>
          <p className="honesty">{c.hero.honesty}</p>
          <div className="doors">
            <button className="door" type="button" onClick={() => go("client")}><b>{c.hero.doorClient}</b><span>{c.hero.doorClientSub}</span></button>
            <button className="door alt" type="button" onClick={() => go("provider")}><b>{c.hero.doorProvider}</b><span>{c.hero.doorProviderSub}</span></button>
          </div>
        </div>
        <Phone src="/landing/c1-home.webp" alt={c.shots.client[0]} label={c.hero.phoneLabel} eager />
      </div></section>

      {/* 3 Join form */}
      <section className="band join-band" id="join"><div className="inner join-grid">
        <div className="join-copy">
          <h2>{me ? c.join.titleJoined : side === "client" ? c.join.titleClient : c.join.titleProvider}</h2>
          {!me && <p>{side === "client" ? c.join.leadClient : c.join.leadProvider}</p>}
          {stats?.show && !me && <p className="counter">{c.joined.counters(stats.metroProviders ?? 0, stats.metroClients ?? 0)}</p>}
        </div>
        <div className="card">{joinCard}</div>
      </div></section>

      {/* 4 Free recall check */}
      <RecallCheck c={c} />

      {/* 5 How it works */}
      <section className="band" id="how"><div className="inner">
        <h2>{c.how.title}</h2>
        <ol className="steps">{c.how.steps.map(([t, d, img], i) => <li key={t}>
          <Phone src={img} alt="" />
          <div><span className="num">{i + 1}</span><h3>{t}</h3><p>{d}</p></div>
        </li>)}</ol>
      </div></section>

      {/* 6 Why HeyBigTruck */}
      <section className="band dark" id="why"><div className="inner">
        <h2>{c.why.title}</h2>
        <div className="why">{c.why.cards.map(([t, d]) => <div key={t}><b>{t}</b><span>{d}</span></div>)}</div>
        {lang === "en" && <p className="whyfoot">{brand.honesty}</p>}
      </div></section>

      {/* 7 Fleets */}
      <section className="band" id="fleets"><div className="inner split">
        <div>
          <h2>{c.fleets.title}</h2>
          <p className="lede-dark">{c.fleets.lead}</p>
          <ul className="feature-list">{c.fleets.items.map(([t, d]) => <li key={t}><b>{t}</b><span>{d}</span></li>)}</ul>
          <button className="cta inline" type="button" onClick={() => go("client")}>{c.fleets.cta}</button>
        </div>
        <Phone src="/landing/c4-accepted.webp" alt={c.shots.client[3]} label={c.shots.client[3]} />
      </div></section>

      {/* 8 Shops and tow operators */}
      <section className="band shops" id="shops"><div className="inner split rev">
        <div className="phones-2">
          <Phone src="/landing/p2-job-alerts.webp" alt={c.shots.provider[1]} label={c.shots.provider[1]} />
          <Phone src="/landing/p1-documents.webp" alt={c.shots.provider[0]} label={c.shots.provider[0]} />
        </div>
        <div>
          <h2>{c.shops.title}</h2>
          <p className="lede-dark">{c.shops.lead}</p>
          <p className="money">{c.shops.money}</p>
          <div className="offer"><b>{c.shops.offerTitle}</b><span>{c.shops.offer}</span></div>
          <h3>{c.shops.needTitle}</h3>
          <ul className="ticks">{c.shops.needs.map((n) => <li key={n}>{n}</li>)}</ul>
          <button className="cta inline" type="button" onClick={() => go("provider")}>{c.shops.cta}</button>
        </div>
      </div></section>

      {/* 9 Screenshot strip */}
      <section className="band shots" id="screens"><div className="inner">
        <h2>{c.shots.title}</h2>
        <Tabs value={shotSide} onChange={setShotSide} a={c.shots.tabClient} b={c.shots.tabProvider} label={c.shots.title} small />
        <div className="strip" tabIndex={0} aria-label={c.shots.label}>
          {SHOTS[shotSide].map((name, i) => <Phone key={name} src={`/landing/${name}.webp`} alt={c.shots[shotSide][i]} label={c.shots[shotSide][i]} />)}
        </div>
        <p className="tiny center">{c.shots.label}</p>
      </div></section>

      {/* 10 FAQ + LP11 question form */}
      <section className="band" id="faq"><div className="inner faq-grid">
        <div>
          <h2>{c.faq.title}</h2>
          <Tabs value={faqSide} onChange={setFaqSide} a={c.faq.tabClient} b={c.faq.tabProvider} label={c.faq.title} small />
          <div className="faq">{(faqSide === "client" ? c.faq.client : c.faq.provider).map(([q, a], i) => <details key={q} open={i === 0}><summary>{q}</summary><p>{a}</p></details>)}</div>
        </div>
        <Ask c={c} lang={lang} side={faqSide} prefill={askPrefill} />
      </div></section>

      {/* 11 Final call to action */}
      <section className="band closing" id="closing"><div className="inner closing-grid">
        <div>
          <h2>{c.closing.title}</h2>
          <p className="lede">{c.closing.lead}</p>
          <div className="doors">
            <button className="door" type="button" onClick={() => go("client")}><b>{c.hero.doorClient}</b><span>{c.hero.doorClientSub}</span></button>
            <button className="door alt" type="button" onClick={() => go("provider")}><b>{c.hero.doorProvider}</b><span>{c.hero.doorProviderSub}</span></button>
          </div>
        </div>
        <div className="card">{me && token ? <div className="joined"><p className="kicker">{me.side === "client" ? c.joined.onList : c.joined.applied}, {me.firstName}.</p>
          <button className="cta" type="button" onClick={() => scrollTo("you")}>{c.join.titleJoined}</button></div>
          : <JoinForm c={c} lang={lang} side={closingSide} setSide={setClosingSide} onJoined={joined} idPrefix="wl2" />}</div>
      </div></section>
    </main>

    {/* 12 Footer */}
    <footer className="foot"><div className="inner foot-grid">
      <div><img src={brand.logo.onDark} width={56} height={56} alt="HeyBigTruck" /><p>{c.foot.honesty}</p></div>
      {/* TODO(Kris, LP14): real support email and staffed phone number. brand.supportEmail is still a placeholder. */}
      <div><b>{c.foot.support}</b><a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a><span>{c.foot.phone}</span></div>
      <div><a href="/policy/privacy">{c.foot.privacy}</a><a href="/policy/terms">{c.foot.terms}</a><a href="/policy/disputes">{c.foot.disputes}</a></div>
      <p className="copy">© {new Date().getFullYear()} {brand.name}</p>
    </div></footer>

    <a className="sticky-join" href="#join">{c.sticky}</a>
    <Earl c={c} lang={lang} me={me} onJoined={joined} onPerson={(text) => { setAskPrefill((x) => ({ text: text.slice(0, 1000), n: x.n + 1 })); requestAnimationFrame(() => scrollTo("ask")); }} />
  </>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><Page /></StrictMode>);
