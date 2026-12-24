import { StrictMode, useState, type ReactNode } from "react";
import { InstallPrompt } from "./components/InstallPrompt";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes } from "react-router-dom";
import "@fontsource/montserrat/400.css";
import "@fontsource/montserrat/600.css";
import "@fontsource/montserrat/700.css";
import "@fontsource/montserrat/800.css";
import "./styles.css";
import { brand } from "../../shared/brand";
import { AuthProvider, useAuth } from "./auth";
import { useApi } from "./hooks";
import { ago } from "./api";
import { Action, Empty, Loading, serviceLabel, toast, Toaster, Wordmark } from "./components/ui";
import { ProviderSignup, SignIn } from "./pages/auth/SignIn";
import { CustomerHome, MyRequests, NewRequest, ProviderProfile, Receipt, RequestDetail, Search } from "./pages/customer/Customer";
import { BusinessProfile, Fleet, JobDetail, MyReviews, PlanBilling, ProviderHome, ProviderJobs, ProviderRequests, Team } from "./pages/provider/Provider";
import * as A from "./pages/admin/Admin";
import { FairPrice, SafeSpot, TowBillCheck, TruckDetail, Trucks } from "./pages/customer/FreeTools";
import { FreeTier } from "./pages/admin/FreeTier";
import * as Pricing from "./pages/admin/Pricing";
import * as Trust from "./pages/admin/Trust";
import { api, post } from "./api";
import { Waitlist } from "./pages/admin/Waitlist";
import { Earl } from "./pages/admin/Earl";
const api_delete = (path: string, body: unknown) => api(path, { method: "DELETE", body });
import { DisputePolicy, PolicyLinks, PrivacyPolicy, TermsPage } from "./pages/public/PublicPages";
import { t } from "./i18n";
import { LangSwitch, PayPage } from "./pages/public/Public";

// Brand colors -> CSS variables (one file to rebrand: shared/brand.ts)
const c = brand.colors;
Object.entries({ "--accent": c.accent, "--accent-text": c.accentText, "--ink": c.ink, "--muted": c.muted, "--line": c.line, "--surface": c.surface, "--bg": c.background,
  "--good": c.good, "--bad": c.bad, "--warn": c.warn, "--preferred": c.preferred, "--link": c.link }).forEach(([k, v]) => document.documentElement.style.setProperty(k, v));

function DemoStrip() {
  const { config } = useAuth();
  if (!config.demoMode) return null;
  return <div className="demo-strip" role="note">DEMO · sample data · no real texts or charges</div>;
}

function TopBar() {
  const { me, signOut } = useAuth();
  return <header className="topbar"><Link to="/"><Wordmark /></Link>
    <div className="row"><span className="small muted hide-sm">{me?.name}</span><button className="btn-sm" onClick={signOut}>{t("Sign out")}</button></div></header>;
}

function BottomNav({ items }: { items: [string, string, string, number?][] }) {
  return <nav className="bottomnav" aria-label="Main">{items.map(([to, ico, label, badge]) =>
    <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => isActive ? "active" : ""}><span className="ico" aria-hidden>{ico}</span>{label}{badge ? <span className="dot">{badge}</span> : null}</NavLink>)}</nav>;
}

function Shell({ nav, children }: { nav: [string, string, string, number?][]; children: ReactNode }) {
  return <><TopBar />{children}<BottomNav items={nav} /></>;
}

/* Shared: conversations + account */
function Threads({ base }: { base: string }) {
  const { me } = useAuth();
  const { data, loading } = useApi<any[]>("/threads", ["message"]);
  return <div className="page"><h1>Messages</h1>
    {loading ? <Loading /> : !data?.length ? <Empty icon="💬" title="No messages yet">Messages open once a provider accepts a request.</Empty>
      : <div className="list">{data.map((t) => <Link key={t.id} to={`${base}/${t.id}`} className="card link tight">
        <div className="row between"><span className="bold">{me?.kind === "customer" ? t.provider_name : t.customer_name} · {serviceLabel(t.service)}</span><span className="tiny muted">{ago(t.last_at)}</span></div>
        <div className="small muted" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.last_body}</div></Link>)}</div>}
  </div>;
}

function Account() {
  const { me, signOut } = useAuth();
  return <div className="page"><h1>{t("Account")}</h1>
    <div className="card stack">
      <div><div className="small muted">{t("Name")}</div><div className="bold">{me?.name}</div></div>
      {me?.company && <div><div className="small muted">{t("Company")}</div><div>{me.company}</div></div>}
      {me?.phone && <div><div className="small muted">{t("Verified phone")}</div><div>{me.phone} ✓</div></div>}
      {me?.email && <div><div className="small muted">Email</div><div>{me.email}</div></div>}
      {me?.kind === "provider" && <div><div className="small muted">Team role</div><div>{me.provider_role}</div></div>}
      <div><div className="small muted">{t("Language")}</div><LangSwitch /></div>
    </div>
    {me?.kind === "customer" && <FleetDetails />}
    {me?.kind === "provider" && <SmsConsent />}
    <div className="stack" style={{ marginTop: "1rem" }}>
      {me?.kind === "provider" && <><Link className="btn" to="/business">Business profile</Link><Link className="btn" to="/fleet">Trucks & equipment</Link><Link className="btn" to="/plan">Pricing & payouts</Link><Link className="btn" to="/team">Team</Link><Link className="btn" to="/my-reviews">Reviews</Link></>}
      <Action className="btn" run={async () => { await post("/auth/signout"); location.href = "/signin"; }}>{t("Sign out of this device")}</Action>
      <button className="btn-link" onClick={signOut}>{t("Sign out")}</button>
      <Link className="btn-link small" to="/policy/disputes">{t("Dispute & Refund Policy")}</Link>
    </div>
    <PrivacyControls />
    <p className="tiny muted center" style={{ marginTop: "1.5rem" }}>{brand.honesty}<br />{brand.name} · {brand.domain} · Help: {brand.supportEmail}</p>
    <PolicyLinks />
  </div>;
}

/** L4: download or delete my data. Customers do it themselves; business accounts send a request to staff. */
function PrivacyControls() {
  const { me } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  if (!me || me.kind === "admin") return null;
  return <div className="card stack" style={{ marginTop: "1rem" }}>
    <h3 style={{ margin: 0 }}>Your data</h3>
    {me.kind === "customer" ? <>
      <a className="btn" href="/api/customer/my-data" download>⬇️ Download my data</a>
      {!confirming ? <button className="btn-link" style={{ color: "var(--bad)" }} onClick={() => setConfirming(true)}>Delete my account</button>
        : <div className="stack">
          <div className="small">This removes your name, phone, trucks and saved contacts, and signs you out. Job and payment records stay without your name, as tax and dispute rules require. This can't be undone.</div>
          <input aria-label="Type DELETE to confirm" placeholder="Type DELETE to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <Action className="btn-bad" disabled={typed !== "DELETE"} run={async () => { await api_delete("/customer/me", { confirm: "DELETE" }); location.href = "/signin"; }}>Delete my account</Action>
        </div>}
    </> : <>
      <div className="small muted">Business accounts have jobs, payouts and tax records, so a person at HeyBigTruck handles these requests.</div>
      <div className="row wrap">
        <Action className="btn btn-sm" run={async () => { await post("/provider/data-request", { kind: "access" }); toast("Request sent. Support will contact you."); }}>Request a copy of my data</Action>
        <Action className="btn btn-sm btn-bad" confirm="Ask HeyBigTruck to delete your business account?" run={async () => { await post("/provider/data-request", { kind: "delete" }); toast("Request sent. Support will contact you."); }}>Request account deletion</Action>
      </div>
    </>}
  </div>;
}

/** H12: fleet details; the dispatcher prefills "Send to dispatcher". */
function FleetDetails() {
  const { me, refresh } = useAuth();
  const [f, setF] = useState({ company: me?.company ?? "", fleetSize: me?.fleet_size ? String(me.fleet_size) : "", dispatcherName: me?.dispatcher_name ?? "", dispatcherPhone: me?.dispatcher_phone ?? "", dispatcherEmail: me?.dispatcher_email ?? "" });
  const set = (k: keyof typeof f) => (e: any) => setF({ ...f, [k]: e.target.value });
  return <div className="card stack" style={{ marginTop: "1rem" }}><h3 style={{ margin: 0 }}>{t("Fleet details")}</h3>
    <div className="row"><div className="field grow" style={{ margin: 0 }}><label htmlFor="fc">{t("Company")}</label><input id="fc" value={f.company} onChange={set("company")} maxLength={80} /></div>
      <div className="field" style={{ width: 120, margin: 0 }}><label htmlFor="fs">{t("Trucks in your fleet")}</label><input id="fs" type="number" min={1} value={f.fleetSize} onChange={set("fleetSize")} /></div></div>
    <div className="field" style={{ margin: 0 }}><label htmlFor="fdn">{t("Dispatcher name")}</label><input id="fdn" value={f.dispatcherName} onChange={set("dispatcherName")} maxLength={80} /></div>
    <div className="row"><div className="field grow" style={{ margin: 0 }}><label htmlFor="fdp">{t("Dispatcher mobile")}</label><input id="fdp" type="tel" value={f.dispatcherPhone} onChange={set("dispatcherPhone")} maxLength={30} /></div>
      <div className="field grow" style={{ margin: 0 }}><label htmlFor="fde">{t("Dispatcher email")}</label><input id="fde" type="email" value={f.dispatcherEmail} onChange={set("dispatcherEmail")} maxLength={120} /></div></div>
    <Action className="btn-dark" run={async () => { await api("/customer/me", { method: "PATCH", body: { name: me!.name, company: f.company, fleetSize: f.fleetSize ? Number(f.fleetSize) : null,
      dispatcherName: f.dispatcherName, dispatcherPhone: f.dispatcherPhone, dispatcherEmail: f.dispatcherEmail } }); toast(t("Saved")); refresh(); }}>{t("Save")}</Action>
  </div>;
}

/** H17: provider staff opt in to urgent-request texts (TCPA consent, saved with time and the exact words). */
const SMS_CONSENT_TEXT = "I agree that HeyBigTruck may send automated text messages about urgent job requests to my phone number. Message frequency varies. Message and data rates may apply. Reply STOP to stop, HELP for help. Consent is not a condition of using HeyBigTruck.";
function SmsConsent() {
  const { me, refresh, config } = useAuth();
  const [agree, setAgree] = useState(false);
  if (!["owner", "dispatcher"].includes(me?.provider_role ?? "")) return null;
  return <div className="card stack" style={{ marginTop: "1rem" }}><h3 style={{ margin: 0 }}>📱 Text me urgent requests</h3>
    <p className="small muted" style={{ margin: 0 }}>A text the moment an urgent request (10-minute window) reaches your business, so you don't miss it when the app is closed.{!config.features.smsAlerts && " (Turned off by HeyBigTruck right now.)"}</p>
    {me?.sms_alerts ? <><div className="alert ok small" style={{ margin: 0 }}>On for {me.phone}.{config.demoMode ? " Demo: texts are logged, not sent." : ""}</div>
      <Action className="btn" run={async () => { await post("/provider/sms-consent", { on: false }); toast("Texts turned off"); refresh(); }}>Turn off</Action></>
      : <><label className="check small" style={{ alignItems: "flex-start" }}><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> <span>{SMS_CONSENT_TEXT}</span></label>
        <Action className="btn-dark" disabled={!agree} run={async () => { await post("/provider/sms-consent", { on: true, agreedText: SMS_CONSENT_TEXT }); toast("Texts turned on"); refresh(); }}>Turn on texts</Action></>}
  </div>;
}

function CustomerApp() {
  const { data } = useApi<any[]>("/customer/requests", ["request"]);
  const active = data?.filter((r) => ["open", "accepted", "on_the_way", "in_progress"].includes(r.status)).length;
  return <Shell nav={[["/", "🏠", t("Home")], ["/search", "🔍", t("Search")], ["/requests", "🧾", t("My requests"), active], ["/messages", "💬", t("Messages")], ["/account", "👤", t("Account")]]}>
    <Routes>
      <Route path="/" element={<CustomerHome />} />
      <Route path="/search" element={<Search />} />
      <Route path="/providers/:id" element={<ProviderProfile />} />
      <Route path="/request" element={<NewRequest />} />
      <Route path="/requests" element={<MyRequests />} />
      <Route path="/requests/:id" element={<RequestDetail />} />
      <Route path="/requests/:id/receipt" element={<Receipt />} />
      <Route path="/trucks" element={<Trucks />} />
      <Route path="/trucks/:id" element={<TruckDetail />} />
      <Route path="/tow-bill" element={<TowBillCheck />} />
      <Route path="/fair-price" element={<FairPrice />} />
      <Route path="/safe-spot" element={<SafeSpot />} />
      <Route path="/messages" element={<Threads base="/requests" />} />
      <Route path="/account" element={<Account />} />
      <Route path="/policy/disputes" element={<DisputePolicy />} />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  </Shell>;
}

function ProviderApp() {
  const { data } = useApi<any>("/provider/offers", ["offer", "taken"]);
  return <Shell nav={[["/", "🏠", "Home"], ["/requests", "📡", "Requests", data?.offers?.length], ["/jobs", "🧰", "Jobs"], ["/messages", "💬", "Messages"], ["/business", "🏪", "Profile"]]}>
    <Routes>
      <Route path="/" element={<ProviderHome />} />
      <Route path="/requests" element={<ProviderRequests />} />
      <Route path="/jobs" element={<ProviderJobs />} />
      <Route path="/jobs/:id" element={<JobDetail />} />
      <Route path="/messages" element={<Threads base="/jobs" />} />
      <Route path="/business" element={<BusinessProfile />} />
      <Route path="/plan" element={<PlanBilling />} />
      <Route path="/team" element={<Team />} />
      <Route path="/fleet" element={<Fleet />} />
      <Route path="/my-reviews" element={<MyReviews />} />
      <Route path="/providers/:id" element={<ProviderProfile />} />
      <Route path="/account" element={<Account />} />
      <Route path="/policy/disputes" element={<DisputePolicy />} />
      <Route path="*" element={<Navigate to="/" />} />
    </Routes>
  </Shell>;
}

const ADMIN_NAV: [string, string][] = [["/admin", "Overview"], ["/admin/requests", "Requests"], ["/admin/providers", "Providers"], ["/admin/verification", "Verification"], ["/admin/flags", "Flags"], ["/admin/risk", "Risk"], ["/admin/customers", "Customers"], ["/admin/free-tier", "Free tier"], ["/admin/waitlist", "Waitlist"], ["/admin/earl", "Big Earl (AI)"],
  ["/admin/reports", "Reports"], ["/admin/disputes", "Disputes"], ["/admin/reviews", "Reviews"], ["/admin/plans", "Plans & pricing"], ["/admin/discounts", "Discounts"], ["/admin/markup", "Commission"], ["/admin/payments", "Payments"], ["/admin/texts", "Texts sent"], ["/admin/staff", "Staff & roles"], ["/admin/audit", "Audit log"], ["/admin/lab", "Attack lab"], ["/admin/settings", "Settings"]];

function AdminApp() {
  const { me, signOut } = useAuth();
  return <div className="admin">
    <aside className="sidenav"><div className="wordmark"><img className="logo-dark" src={brand.logo.onDark} alt="HeyBigTruck" /><span className="badge">Admin</span></div>
      {ADMIN_NAV.map(([to, l]) => <NavLink key={to} to={to} end={to === "/admin"}>{l}</NavLink>)}
      <div className="small" style={{ padding: "1rem .75rem", color: "#94A3B8" }}>{me?.name} · {me?.admin_role}<br /><button className="btn-link" style={{ color: "#fff" }} onClick={signOut}>Sign out</button></div></aside>
    <div className="admin-main">
      <div className="hide-lg"><TopBar /><nav className="admin-tabs">{ADMIN_NAV.map(([to, l]) => <NavLink key={to} to={to} end={to === "/admin"}>{l}</NavLink>)}</nav></div>
      <Routes>
        <Route path="/admin" element={<A.Overview />} />
        <Route path="/admin/requests" element={<A.Requests />} />
        <Route path="/admin/requests/:id" element={<A.RequestAdmin />} />
        <Route path="/admin/providers" element={<A.Providers />} />
        <Route path="/admin/customers" element={<A.Customers />} />
        <Route path="/admin/free-tier" element={<FreeTier />} />
        <Route path="/admin/waitlist" element={<Waitlist />} />
        <Route path="/admin/earl" element={<Earl />} />
        <Route path="/admin/reports" element={<A.Reports />} />
        <Route path="/admin/reviews" element={<A.Reviews />} />
        <Route path="/admin/plans" element={<A.Plans />} />
        <Route path="/admin/discounts" element={<Pricing.Discounts />} />
        <Route path="/admin/markup" element={<Pricing.Markup />} />
        <Route path="/admin/payments" element={<Pricing.Payments />} />
        <Route path="/admin/disputes" element={<A.Disputes />} />
        <Route path="/admin/texts" element={<A.Texts />} />
        <Route path="/policy/disputes" element={<DisputePolicy />} />
        <Route path="/admin/staff" element={<A.Staff />} />
        <Route path="/admin/verification" element={<Trust.Verification />} />
        <Route path="/admin/flags" element={<Trust.Flags />} />
        <Route path="/admin/risk" element={<Trust.Risk />} />
        <Route path="/admin/lab" element={<Trust.Lab />} />
        <Route path="/admin/audit" element={<A.Audit />} />
        <Route path="/admin/settings" element={<A.Settings />} />
        <Route path="/providers/:id" element={<div className="page"><ProviderProfile /></div>} />
        <Route path="*" element={<Navigate to="/admin" />} />
      </Routes>
    </div>
  </div>;
}

function Root() {
  const { me, ready, config } = useAuth();
  if (!ready) return <div className="auth-wrap"><Loading /></div>;
  // H10: the dispatcher's pay link works for anyone with the link, signed in or not.
  if (location.pathname.startsWith("/pay/")) return <div className={config.demoMode ? "demo-on" : ""}><DemoStrip /><Routes><Route path="/pay/:token" element={<PayPage />} /></Routes><Toaster /></div>;
  return <div className={config.demoMode ? "demo-on" : ""}>
    <DemoStrip />
    <InstallPrompt />
    {/* Public pages that work with or without an account (policies). The pay link is handled above. */}
    <Routes>
      <Route path="/policy/disputes" element={<DisputePolicy />} />
      <Route path="/policy/privacy" element={<PrivacyPolicy />} />
      <Route path="/policy/terms" element={<TermsPage />} />
      <Route path="*" element={<SignedInOrOut />} />
    </Routes>
    <Toaster />
  </div>;
}

function SignedInOrOut() {
  const { me } = useAuth();
  return <>
    {!me ? <Routes>
      <Route path="/signin" element={<SignIn />} />
      <Route path="/join" element={<ProviderSignup />} />
      <Route path="/policy/disputes" element={<div className="auth-wrap" style={{ alignItems: "flex-start" }}><DisputePolicy /></div>} />
      <Route path="*" element={<Navigate to="/signin" />} />
    </Routes> : me.kind === "customer" ? <CustomerApp /> : me.kind === "provider" ? <ProviderApp /> : <AdminApp />}
  </>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><AuthProvider><Root /></AuthProvider></BrowserRouter></StrictMode>);
if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("/sw.js").catch(() => {});
