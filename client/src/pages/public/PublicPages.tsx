import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { post, usd, when } from "../../api";
import { useApi } from "../../hooks";
import { brand } from "../../../../shared/brand";
import { Action, ErrorBox, Loading, PriceBreakdown, Wordmark } from "../../components/ui";

function PublicShell({ children }: { children: React.ReactNode }) {
  return <><header className="topbar"><Link to="/"><Wordmark /></Link></header><div className="page">{children}</div></>;
}

/**
 * Batch 1: dispatcher pay-link page. Opens without an account. Shows only what the payer needs:
 * who, which truck, which provider, the price. Never the location, address or phone numbers.
 */
export function PayLinkPage() {
  const { token } = useParams();
  const { data: d, error, loading, reload } = useApi<any>(`/public/pay/${token}`);
  const [name, setName] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (loading) return <PublicShell><Loading /></PublicShell>;
  if (error || !d) return <PublicShell><ErrorBox error={error ?? "This pay link isn't valid."} /></PublicShell>;
  const payer = name ?? d.payerName ?? "";
  return <PublicShell>
    <h1>Approve & pay: {d.service_label.toLowerCase()} job</h1>
    <p className="small muted">{d.customer} sent you this quote to pay through {brand.name}.</p>
    {d.state === "paid" && <div className="alert ok">✅ This job is paid. Thank you. The driver and provider can see it in the app.</div>}
    {d.state === "expired" && <div className="alert warn">This link expired. Ask the driver to send a new one from the app.</div>}
    {(d.state === "replaced" || d.state === "revoked") && <div className="alert warn">The provider changed the quote, or a newer link was sent, so this link no longer works. Ask the driver for the new link.</div>}
    <div className="card stack">
      <div className="small"><b>Job:</b> {d.service_label} · {d.truck_type}{d.truck_details ? ` · ${d.truck_details}` : ""}{d.unit_number ? ` · Unit #${d.unit_number}` : ""}</div>
      <div className="small"><b>Provider:</b> {d.provider_name} · {d.provider_city}, {d.provider_state} {d.provider_verified && <span className="badge verified">✓ License & insurance verified</span>}</div>
      <div className="small muted">Quoted {when(d.quoted_at)}</div>
      {d.note && <div className="small"><b>Included:</b> {d.note}</div>}
      <PriceBreakdown b={d} view="customer" />
    </div>
    {d.state === "open" && <div className="card" style={{ marginTop: "1rem" }}>
      <ErrorBox error={err} />
      <div className="field"><label htmlFor="payer">Your name</label><input id="payer" value={payer} maxLength={80} onChange={(e) => setName(e.target.value)} /></div>
      <Action className="btn-primary btn-block btn-big" disabled={payer.trim().length < 2} confirm={`Pay ${usd(d.total_cents)} now? (Demo: test card, no real charge)`} run={async () => {
        setErr(null);
        try { await post(`/public/pay/${token}/pay`, { expectedTotalCents: d.total_cents, payerName: payer }); reload(); }
        catch (x: any) { setErr(x.message); reload(); }
      }}>Approve & pay {usd(d.total_cents)}</Action>
      <p className="tiny muted" style={{ marginTop: ".5rem" }}>🔒 Protected payment: paid through {brand.name}, with a receipt and a job record. If something goes wrong, our <Link to="/policy/disputes">dispute & refund policy</Link> applies. Link expires {when(d.expiresAt)}.</p>
    </div>}
  </PublicShell>;
}

/** Batch 1: replaces "no refunds". Pilot policy, to be confirmed by a US attorney before live launch. */
export function DisputePolicy() {
  return <PublicShell>
    <h1>Dispute & refund policy</h1>
    <p className="small muted">Pilot version, Dallas–Fort Worth. This applies to jobs booked and paid in the {brand.name} app. Our full Terms of Service will replace this page before launch.</p>
    <div className="card stack">
      <h3 style={{ margin: 0 }}>When you get money back</h3>
      <ul className="small" style={{ margin: 0, paddingLeft: "1.1rem" }}>
        <li><b>Provider didn't show up.</b> You paid in the app and nobody came: full refund.</li>
        <li><b>Charged more than you approved.</b> Every price change needs a new quote that you approve in the app. If you were charged more than the quote you approved, we refund the difference.</li>
        <li><b>Work not done or not finished.</b> If we confirm the work you paid for wasn't done, you get a full or partial refund, depending on what was done.</li>
      </ul>
      <h3 style={{ margin: 0 }}>How we decide</h3>
      <p className="small" style={{ margin: 0 }}>A real person at {brand.name} looks at the job record: the quotes, the timeline, arrival photos and location, chat messages, and what both sides tell us. We contact the provider before we decide. When the provider is at fault, the refund comes out of the provider's payout.</p>
      <h3 style={{ margin: 0 }}>What this doesn't cover</h3>
      <ul className="small" style={{ margin: 0, paddingLeft: "1.1rem" }}>
        <li>Money paid outside the app (cash, Zelle, a card reader in the truck). We have no record of it, so we can't get it back.</li>
        <li>Damage to your truck or cargo. That's a claim on the provider's insurance (Garagekeepers for shops and tire work, On-hook for towing). Every provider must have it on file, and we help you file the claim.</li>
        <li>A part that fails later. Ask the provider about their parts and labor warranty before you approve the quote.</li>
      </ul>
      <h3 style={{ margin: 0 }}>How to open a dispute</h3>
      <p className="small" style={{ margin: 0 }}>Open the job in the app and tap <b>Report a problem</b>, or email {brand.supportEmail} with your receipt number. Please do it within 7 days of the job. We reply within 2 business days.</p>
      <h3 style={{ margin: 0 }}>For providers</h3>
      <p className="small" style={{ margin: 0 }}>You can report a fake or abusive request from the job page. If a customer disputes a job, we ask for your side and your photos before deciding. A customer who files false disputes can be blocked.</p>
    </div>
    <p className="tiny muted" style={{ marginTop: "1rem" }}><Link to="/policy/privacy">Privacy notice</Link> · <Link to="/policy/terms">Pilot terms</Link><br />We find the fix. We don't own the shops. {brand.name} connects you with independent providers; each provider is responsible for their work.</p>
  </PublicShell>;
}

const UPDATED = "December 10, 2026";
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <><h3 style={{ margin: ".6rem 0 0" }}>{title}</h3><div className="small">{children}</div></>;
}
const ul = { margin: ".25rem 0", paddingLeft: "1.1rem" };

/** L1: privacy notice. Every statement here must match what the code does; change both together. Pilot version, attorney review pending. */
export function PrivacyPolicy() {
  return <PublicShell>
    <h1>Privacy notice</h1>
    <p className="small muted">Effective date: {UPDATED}. This notice applies to the {brand.name} pilot in the Dallas–Fort Worth area. We will notify you in the app before any material change takes effect.</p>
    <div className="card stack">
      <Section title="Overview">
        <p style={{ margin: ".25rem 0" }}>{brand.name} collects only the information needed to connect you with a provider, process payment and keep the service safe. We do not sell personal data, share it for targeted advertising, or use advertising or tracking cookies. You may download or delete your data at any time from the Account page.</p>
      </Section>

      <Section title="What data we collect">
        <ul style={ul}>
          <li><b>Account information:</b> your name, mobile number and company. For business accounts, also email address, team members, business details, license, insurance documents and USDOT number.</li>
          <li><b>Job information:</b> the service requested, vehicle details (type, year, make, model, VIN and unit number), the problem description, photos you upload, chat messages, quotes, reviews and receipts.</li>
          <li><b>Location information:</b> the map pin and landmark you select for the vehicle and, with your device permission, your phone's location at the time you submit a request, which we use to detect fraudulent bookings. For providers, live location while traveling to a job, and the location and time recorded with arrival and vehicle photos.</li>
          <li><b>Payment information:</b> the amount, card brand and last four digits. Full card numbers are handled by our payment processor; we do not receive or store them. When a third party pays through a pay link, we record the name they provide.</li>
          <li><b>Optional profile information:</b> ZIP code, fleet size, repair spending and preferred language, collected only with your consent.</li>
          <li><b>Security information:</b> hashed device and network identifiers, sign-in records and fraud-prevention results.</li>
        </ul>
      </Section>

      <Section title="How we use your data">
        <ul style={ul}>
          <li>To send your request to nearby providers and connect you with the provider who accepts it.</li>
          <li>To process payments, issue receipts, and resolve disputes and refunds.</li>
          <li>To protect users and prevent fraud, including detecting fake accounts and bookings, deceptive links and requests to pay outside the app. Our systems review in-app chat messages for these purposes. Flagged activity is reviewed by our staff, and during the pilot no account is blocked without staff review.</li>
          <li>To send sign-in codes and job updates by text message (see "Text messages" below).</li>
          <li>To improve our service using aggregated information, such as jobs per week. We do not build advertising profiles.</li>
        </ul>
      </Section>

      <Section title="Who sees your data">
        <ul style={ul}>
          <li><b>Providers:</b> before a job is accepted, providers see only the general area, vehicle and problem. The provider who accepts the job sees your exact location, name and phone number.</li>
          <li><b>Pay link recipients:</b> the person you send a pay link to sees the job, vehicle, provider and price, but not your location or phone number.</li>
          <li><b>The public:</b> published reviews show your first name only.</li>
          <li><b>Service providers:</b> companies that provide hosting, database, payment and text-message services to {brand.name}, under contract and only to operate our service.</li>
          <li><b>Legal and safety:</b> when required by a valid legal request, or when necessary to protect the safety of any person.</li>
        </ul>
        <p style={{ margin: ".25rem 0" }}>We do not sell personal data. We do not share it for targeted advertising.</p>
      </Section>

      <Section title="How long we keep your data">
        <ul style={ul}>
          <li>Phone location recorded at request time, and device and network identifiers: deleted after 90 days.</li>
          <li>Provider live location: deleted when the trip ends.</li>
          <li>Job, payment and dispute records: retained for as long as tax, payment and dispute requirements apply. If you delete your account, these records are kept without your name.</li>
          <li>Blocked phone numbers: retained to prevent repeat fraud.</li>
        </ul>
      </Section>

      <Section title="Your data choices and rights">
        <ul style={ul}>
          <li><b>Access and deletion:</b> download your data or delete your account from the Account page. Business accounts may submit these requests from the Account page, and our staff will respond.</li>
          <li><b>Correction:</b> update your details in the app or contact support.</li>
          <li><b>Location:</b> you may turn off location access in your phone settings and place the map pin manually.</li>
          <li><b>State privacy rights:</b> residents of Texas and other states with consumer privacy laws may request access to, correction of, deletion of, and a portable copy of their personal data, and may opt out of the sale of personal data, targeted advertising and profiling. We do not engage in any of these activities. We respond to requests within 45 days. If we decline a request, you may appeal by replying to our response; if the appeal is denied, you may contact your state Attorney General.</li>
        </ul>
      </Section>

      <Section title="Text messages">
        <p style={{ margin: ".25rem 0" }}>By registering with your mobile number, you agree to receive sign-in codes and messages about your jobs. We do not send marketing text messages without your separate consent. Message and data rates may apply. Reply STOP to opt out or HELP for assistance.</p>
      </Section>

      <Section title="Security">
        <p style={{ margin: ".25rem 0" }}>Connections are encrypted. Sign-in and pay links use one-time codes and hashed tokens. Staff access is limited by role, and staff actions are logged. If a security incident affects your personal data, we will notify you as required by law.</p>
      </Section>

      <Section title="Children">
        <p style={{ margin: ".25rem 0" }}>{brand.name} is intended for adults who operate or drive commercial vehicles. It is not directed to anyone under 18.</p>
      </Section>

      <Section title="Contact">
        <p style={{ margin: ".25rem 0" }}>For questions or privacy requests, contact {brand.supportEmail}.</p>
      </Section>
    </div>
    <p className="tiny muted" style={{ marginTop: "1rem" }}>See also: <Link to="/policy/terms">Pilot terms</Link> · <Link to="/policy/disputes">Dispute & refund policy</Link></p>
  </PublicShell>;
}

/** L2: pilot terms. Short, plain, attorney review pending. */
export function TermsPage() {
  return <PublicShell>
    <h1>Pilot terms of use</h1>
    <p className="small muted">Effective date: {UPDATED}. These terms apply to the {brand.name} pilot in the Dallas–Fort Worth area. Full Terms of Service will replace them before general launch, and we will notify you in the app before any material change takes effect.</p>
    <div className="card stack">
      <Section title="Overview">
        <p style={{ margin: ".25rem 0" }}>{brand.name} is a marketplace that connects truck owners, drivers and fleets with independent repair, tire and towing providers. By creating an account or using the service, you agree to these terms, our <Link to="/policy/privacy">privacy notice</Link> and our <Link to="/policy/disputes">dispute and refund policy</Link>.</p>
      </Section>
      <Section title="Our role">
        <p style={{ margin: ".25rem 0" }}>{brand.name} does not own repair shops or tow companies and does not perform repair, tire or towing work. Each provider is an independent business and is solely responsible for the work it performs, its pricing, and its compliance with applicable laws and licensing requirements.</p>
      </Section>
      <Section title="Pricing and payment">
        <ul style={ul}>
          <li>Providers set their own prices. Each quote shows the total price, including the {brand.name} service fee, before you approve it.</li>
          <li>Any price change requires a new quote that you approve in the app.</li>
          <li>Payments made in the app include a receipt, a job record and access to our dispute and refund policy. Payments made outside the app are not covered.</li>
          <li>Providers are not charged a plan fee during the pilot.</li>
        </ul>
      </Section>
      <Section title="Safety and fraud prevention">
        <p style={{ margin: ".25rem 0" }}>To protect users and payments, we review sign-in activity, locations and photos, and our systems review in-app chat messages for phone numbers, outside payment requests and deceptive links. Flagged activity is reviewed by our staff. We may limit, suspend or close an account that violates these terms.</p>
      </Section>
      <Section title="Account responsibilities">
        <ul style={ul}>
          <li>Provide accurate information and keep your phone and sign-in codes secure.</li>
          <li>Providers must hold a valid business license and the insurance required for their services: general liability for all providers, Garagekeepers coverage for repair and tire services, and On-hook coverage for towing.</li>
          <li>Do not submit false requests, false reviews, or photos of vehicles you do not operate.</li>
          <li>You may delete your account at any time from the Account page.</li>
        </ul>
      </Section>
      <Section title="Text messages">
        <p style={{ margin: ".25rem 0" }}>By registering with your mobile number, you agree to receive sign-in codes and messages about your jobs. Message and data rates may apply. Reply STOP to opt out or HELP for assistance.</p>
      </Section>
      <Section title="Contact">
        <p style={{ margin: ".25rem 0" }}>For questions about these terms, contact {brand.supportEmail}.</p>
      </Section>
    </div>
  </PublicShell>;
}

/** L1/L2: small footer with the policy links, for sign-in and account pages. */
export function PolicyLinks() {
  return <p className="tiny muted center" style={{ marginTop: "1rem" }}>
    <Link to="/policy/privacy">Privacy</Link> · <Link to="/policy/terms">Terms</Link> · <Link to="/policy/disputes">Disputes & refunds</Link>
  </p>;
}
