import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, post } from "../../api";
import { useAuth } from "../../auth";
import { ErrorBox, Wordmark } from "../../components/ui";
import { brand } from "../../../../shared/brand";
import { BUSINESS_TYPES, PILOT_BUSINESS_TYPES } from "../../../../shared/constants";
import { LangSwitch } from "../public/Public";
import { PolicyLinks } from "../public/PublicPages";

interface Challenge { challenge: string; demoCode?: string; sentTo: string }

function CodeStep({ ch, onDone, onBack }: { ch: Challenge; onDone: () => void; onBack: () => void }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [askName, setAskName] = useState(false);
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  return <form onSubmit={async (e) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await post("/auth/verify", { challenge: ch.challenge, code, ...(askName ? { name, company } : {}) });
      if (r.needsName) setAskName(true); else onDone();
    } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  }}>
    {askName ? <>
      <h1>Welcome to HeyBigTruck</h1>
      <p className="muted">Your number is confirmed. What should providers call you?</p>
      <ErrorBox error={err} />
      <div className="field"><label htmlFor="nm">Your name</label><input id="nm" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} autoFocus /></div>
      <div className="field"><label htmlFor="co">Company or fleet (optional)</label><input id="co" value={company} onChange={(e) => setCompany(e.target.value)} /></div>
      <button className="btn-primary btn-block btn-big" disabled={busy || name.trim().length < 2}>{busy ? "Creating…" : "Create my account"}</button>
    </> : <>
    <h1>Enter your code</h1>
    <p className="muted">We sent a 6-digit code to {ch.sentTo}. It expires in 10 minutes.</p>
    {ch.demoCode && <div className="democode"><div className="tiny bold">DEMO CODE (no text is sent in the demo)</div><b>{ch.demoCode}</b></div>}
    <ErrorBox error={err} />
    <div className="field"><label htmlFor="code">Code</label>
      <input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus required /></div>
    <button className="btn-primary btn-block btn-big" disabled={busy || code.length !== 6}>{busy ? "Checking…" : "Verify and continue"}</button>
    <p className="tiny muted" role="note">🛡️ HeyBigTruck staff will never call or text to ask for this code. If someone asks, it's a scam: hang up and don't share it.</p>
    <p className="center small" style={{ marginTop: "1rem" }}><button type="button" className="btn-link" onClick={onBack}>Use a different number or resend</button></p>
    </>}
  </form>;
}

export function DemoPicker() {
  const { config, refresh } = useAuth();
  const nav = useNavigate();
  const [users, setUsers] = useState<any[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (config.demoMode) api("/auth/demo-users").then(setUsers).catch((e) => setErr(e.message)); }, [config.demoMode]);
  if (!config.demoMode) return null;
  const groups: [string, (u: any) => boolean][] = [
    ["Customers", (u) => u.kind === "customer"],
    ["Providers (approved)", (u) => u.kind === "provider" && u.provider_status === "approved"],
    ["Providers (pending or suspended)", (u) => u.kind === "provider" && u.provider_status !== "approved"],
    ["HeyBigTruck admin", (u) => u.kind === "admin"],
  ];
  return <div className="card" style={{ marginTop: "1.25rem" }}>
    <h3>Sign in as (demo)</h3>
    <p className="small muted">For testing only. Pick any sample account.</p>
    <ErrorBox error={err} />
    {users && groups.map(([title, f]) => {
      const list = users.filter(f);
      if (!list.length) return null;
      return <div key={title} className="field"><label>{title}</label>
        <select defaultValue="" onChange={async (e) => {
          if (!e.target.value) return;
          try { await post("/auth/demo", { userId: Number(e.target.value) }); await refresh(); nav("/"); } catch (x: any) { setErr(x.message); }
        }}><option value="">Choose…</option>
          {list.map((u) => <option key={u.id} value={u.id}>{u.name}{u.company ? ` · ${u.company}` : ""}{u.tier ? ` · ${u.tier}` : ""}{u.provider_role && u.provider_role !== "owner" ? ` · ${u.provider_role}` : ""}{u.admin_role ? ` · ${u.admin_role}` : ""}</option>)}
        </select></div>;
    })}
  </div>;
}

export function SignIn() {
  const { refresh } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<"customer" | "business">(params.get("as") === "business" ? "business" : "customer");
  const [ch, setCh] = useState<Challenge | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [needsName, setNeedsName] = useState(params.get("signup") === "1");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const done = async () => { await refresh(); nav("/"); };

  if (ch) return <div className="auth-wrap"><div style={{ marginBottom: "1.5rem" }}><Wordmark /></div><CodeStep ch={ch} onDone={done} onBack={() => setCh(null)} /></div>;

  return <div className="auth-wrap">
    <div className="row between" style={{ marginBottom: "1.25rem", width: "100%" }}><Wordmark /><LangSwitch /></div>
    <h1>{needsName && tab === "customer" ? "Create your account" : "Sign in"}</h1>
    <p className="bold" style={{ marginBottom: 0 }}>{brand.tagline}</p>
    <p className="muted">{brand.subline}</p>
    <p className="small honesty">{brand.honesty}</p>
    <div className="seg" role="tablist" style={{ margin: "1rem 0" }}>
      <button role="tab" aria-selected={tab === "customer"} className={tab === "customer" ? "on" : ""} onClick={() => { setTab("customer"); setErr(null); }}>I need truck help</button>
      <button role="tab" aria-selected={tab === "business"} className={tab === "business" ? "on" : ""} onClick={() => { setTab("business"); setErr(null); }}>Business or staff</button>
    </div>
    <ErrorBox error={err} />
    {tab === "customer" ? <form onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      try {
        const r = await post("/auth/customer/start", { phone, ...(needsName ? { name, company } : {}) });
        setCh(r);
      } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
    }}>
      <div className="field"><label htmlFor="phone">Mobile number (US)</label>
        <input id="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="(214) 555-0123" value={phone} onChange={(e) => setPhone(e.target.value)} required /></div>
      {needsName && <>
        <div className="field"><label htmlFor="name">Your name</label><input id="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} /></div>
        <div className="field"><label htmlFor="company">Company or fleet (optional)</label><input id="company" value={company} onChange={(e) => setCompany(e.target.value)} /></div>
      </>}
      <p className="small muted">We text you a code to prove a real person is behind this number. By continuing you agree to get a sign-in code and job updates by text at this number. Message and data rates may apply. Reply STOP to stop, HELP for help. See our <Link to="/policy/terms">Terms</Link> and <Link to="/policy/privacy">Privacy notice</Link>.</p>
      <button className="btn-primary btn-block btn-big" disabled={busy}>{busy ? "Sending…" : "Text me a code"}</button>
      <p className="center small" style={{ marginTop: ".75rem" }}>{needsName ? <button type="button" className="btn-link" onClick={() => setNeedsName(false)}>I already have an account</button>
        : <button type="button" className="btn-link" onClick={() => setNeedsName(true)}>New here? Create an account</button>}</p>
    </form> : <form onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      try { const r = await post("/auth/staff/signin", { email, password }); if (r.signedIn) await done(); else setCh(r); } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
    }}>
      <div className="field"><label htmlFor="email">Email</label><input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
      <div className="field"><label htmlFor="pw">Password</label><input id="pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
      <p className="small muted">New device? We'll also ask for a one-time code. HeyBigTruck staff get a code every time.</p>
      <button className="btn-dark btn-block btn-big" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      <p className="center small" style={{ marginTop: ".75rem" }}>Repair shop, tire shop or tow company? <Link to="/join">List your business</Link></p>
    </form>}
    <DemoPicker />
    <PolicyLinks />
  </div>;
}

export function ProviderSignup() {
  const { refresh, config } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ businessName: "", businessType: PILOT_BUSINESS_TYPES[0] as string, name: "", email: "", phone: "", password: "" });
  const [ch, setCh] = useState<Challenge | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });
  if (ch) return <div className="auth-wrap"><div style={{ marginBottom: "1.5rem" }}><Wordmark /></div><CodeStep ch={ch} onDone={async () => { await refresh(); nav("/"); }} onBack={() => setCh(null)} /></div>;
  return <div className="auth-wrap">
    <div style={{ marginBottom: "1.25rem" }}><Wordmark /></div>
    <h1>List your business</h1>
    <p className="muted">Get live job alerts from truck owners and fleets near you. {config.features.subscriptions ? "Start with a 30-day free trial of Pro. No per-lead fees." : "Pilot: $0 a month and no per-lead fees. Repair, tires and towing."}</p>
    <ErrorBox error={err} />
    <form onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setErr(null);
      try { setCh(await post("/auth/provider/signup", f)); } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
    }}>
      <div className="field"><label htmlFor="bn">Business name</label><input id="bn" value={f.businessName} onChange={set("businessName")} required minLength={2} /></div>
      <div className="field"><label htmlFor="bt">Business type</label><select id="bt" value={f.businessType} onChange={set("businessType")}>{(config.features.extraServices ? BUSINESS_TYPES : PILOT_BUSINESS_TYPES).map((t) => <option key={t}>{t}</option>)}</select></div>
      <div className="field"><label htmlFor="yn">Your name</label><input id="yn" autoComplete="name" value={f.name} onChange={set("name")} required /></div>
      <div className="field"><label htmlFor="em">Work email</label><input id="em" type="email" autoComplete="email" value={f.email} onChange={set("email")} required /></div>
      <div className="field"><label htmlFor="ph">Mobile number (US)</label><input id="ph" type="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} required /></div>
      <div className="field"><label htmlFor="pw">Password (10+ characters)</label><input id="pw" type="password" autoComplete="new-password" minLength={10} value={f.password} onChange={set("password")} required /></div>
      <p className="small muted">By continuing you agree to get a sign-in code and job updates by text at this number. Message and data rates may apply. Reply STOP to stop, HELP for help. See our <Link to="/policy/terms">Terms</Link> and <Link to="/policy/privacy">Privacy notice</Link>.</p>
      <button className="btn-primary btn-block btn-big" disabled={busy}>{busy ? "Sending code…" : "Create business account"}</button>
      <p className="center small" style={{ marginTop: ".75rem" }}>Already listed? <Link to="/signin?as=business">Sign in</Link></p>
    </form>
  </div>;
}
