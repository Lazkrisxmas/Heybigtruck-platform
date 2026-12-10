import { useParams, Link } from "react-router-dom";
import { post, usd, when } from "../../api";
import { useApi } from "../../hooks";
import { ErrorBox, Loading, PayPanel, PriceBreakdown, serviceLabel, SERVICE_ICON, toast, Wordmark } from "../../components/ui";
import { getLang, setLang, t } from "../../i18n";
import { DISPUTE_WINDOW_DAYS } from "../../../../shared/constants";

export function LangSwitch() {
  const l = getLang();
  return <div className="row" style={{ gap: ".3rem" }} aria-label={t("Language")}>
    {(["en", "es"] as const).map((x) => <button key={x} type="button" className={`btn-sm ${l === x ? "btn-dark" : ""}`} aria-pressed={l === x}
      onClick={() => { setLang(x); location.reload(); }}>{x === "en" ? "English" : "Español"}</button>)}</div>;
}

/** H10 dispatcher pay page (Section 5, screen 2). Works without an account: the link is the key. */
export function PayPage() {
  const { token } = useParams();
  const { data, error, loading, reload } = useApi<any>(`/pay/${token}`);
  return <div className="auth-wrap" style={{ alignItems: "flex-start" }}><div className="page" style={{ maxWidth: 560, width: "100%" }}>
    <div className="row between"><Wordmark /><LangSwitch /></div>
    <h1 style={{ marginTop: "1rem" }}>{t("Approve and pay for a truck job")}</h1>
    <ErrorBox error={error} />
    {loading ? <Loading /> : data && <>
      <div className="card stack">
        <div className="bold">{SERVICE_ICON[data.job.service]} {serviceLabel(data.job.service)} · {data.job.provider_name}{data.job.provider_verified ? " ✓" : ""}</div>
        <div className="small muted">{data.job.provider_city}, {data.job.provider_state}</div>
        <div className="small">{t("Requested by")}: <b>{data.job.driver_first_name}</b>{data.job.company ? ` · ${data.job.company}` : ""}</div>
        <div className="small">{data.job.truck_type}{data.job.truck_details ? ` · ${data.job.truck_details}` : ""}</div>
        {(data.job.unit_number || data.job.vin) && <div className="small">{data.job.unit_number && <>{t("Unit #")}: <b>{data.job.unit_number}</b> </>}{data.job.vin && <>· VIN: <b>{data.job.vin}</b></>}</div>}
      </div>
      {data.state === "open" && <div className="card" style={{ marginTop: "1rem" }}>
        <PriceBreakdown b={data.quote} view="customer" />
        {data.quote.note && <p className="small">{t("Included:")} {data.quote.note}</p>}
        <PayPanel askName total={data.quote.total_cents} onPay={async (body) => {
          const out = await post(`/pay/${token}/pay`, body); toast(out.pending ? t("Payment sent. HeyBigTruck is checking the money code.") : t("Paid. Thank you!")); reload(); }} />
        <p className="tiny muted" style={{ marginTop: ".5rem" }}>Link expires {when(data.expires_at)}.</p>
      </div>}
      {data.state === "paid" && <div className="card" style={{ marginTop: "1rem" }}>
        <div className={`alert ${data.receipt?.payment.status === "pending_verification" ? "warn" : "ok"}`}>
          {data.receipt?.payment.status === "pending_verification" ? t("Payment sent. HeyBigTruck is checking the money code.") : t("Paid. Thank you!")}
          {" "}{data.receipt && <>{usd(data.receipt.payment.total_cents)} · {data.receipt.payment.card_brand} · {data.receipt.receipt_no}{data.receipt.payment.simulated ? " · DEMO, no real charge" : ""}</>}</div>
        <div className="row wrap"><a className="btn" href={`/api/pay/${token}/receipt.csv`} download>{t("⬇️ Download CSV")}</a>
          <button className="btn" onClick={() => window.print()}>{t("Print or save as PDF")}</button></div>
      </div>}
      {data.state === "expired" || data.state === "revoked" ? <div className="alert warn" style={{ marginTop: "1rem" }}>{t("This link has expired. Ask the driver to send a new one.")}</div> : null}
      {data.state === "replaced" && <div className="alert warn" style={{ marginTop: "1rem" }}>{t("The provider changed the price. Ask the driver to send a new link.")}</div>}
      <p className="tiny muted" style={{ marginTop: "1rem" }}><b>{t("🔒 Protected Payment")}</b> · {t("Pay through HeyBigTruck and your payment is covered by our Dispute & Refund Policy. Payments made outside the app are not protected.")}{" "}
        <Link to="/policy/disputes">{t("Dispute & Refund Policy")}</Link></p>
    </>}
  </div></div>;
}

