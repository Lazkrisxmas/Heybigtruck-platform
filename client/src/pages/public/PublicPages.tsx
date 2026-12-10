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
    <p className="tiny muted" style={{ marginTop: "1rem" }}>We find the fix. We don't own the shops. {brand.name} connects you with independent providers; each provider is responsible for their work.</p>
  </PublicShell>;
}
