import { Link } from "react-router-dom";
import { DISPUTE_WINDOW_DAYS } from "../../../../shared/constants";
import { brand } from "../../../../shared/brand";
import { Wordmark } from "../../components/ui";

function PublicShell({ children }: { children: React.ReactNode }) {
  return <><header className="topbar"><Link to="/"><Wordmark /></Link></header><div className="page">{children}</div></>;
}

/** D2 Dispute & Refund Policy. Combines main's workflow (D2) with PR 2's formal wording (C1, approved 2026-12-10).
 *  Every statement must match the code (DISPUTE_WINDOW_DAYS, payout hold, one provider response, staff decision). Pre-launch version; attorney review pending. */
export function DisputePolicy() {
  return <PublicShell>
    <h1>Dispute & Refund Policy</h1>
    <p className="small muted">Effective date: {UPDATED}. This policy applies to jobs that are paid with Protected Payment in the {brand.name} app. It is a pre-launch version; full Terms of Service will replace it before general launch.</p>
    <div className="card stack">
      <Section title="Overview">
        <p style={{ margin: ".25rem 0" }}>When you approve a quote and pay through {brand.name}, your payment is covered by this policy. If something goes wrong, you may open a dispute within {DISPUTE_WINDOW_DAYS} days of payment. The provider's payout for that job is held while a member of our staff reviews the job record and both sides of the matter.</p>
      </Section>
      <Section title="Protected Payment">
        <p style={{ margin: ".25rem 0" }}>Protected Payment covers jobs paid in the app by card, Apple Pay, Google Pay or bank transfer (ACH), including payments made by a dispatcher through a pay link. Payments made outside the app, such as cash, Zelle or a card reader in the provider's vehicle, are not covered.</p>
      </Section>
      <Section title="What this policy covers">
        <ul style={ul}>
          <li>The provider did not arrive.</li>
          <li>The work you paid for was not done, or was not completed.</li>
          <li>You were charged more than the quote you approved. Every price change requires a new quote that you approve in the app.</li>
          <li>The same problem returned within {DISPUTE_WINDOW_DAYS} days of the job.</li>
          <li>You were charged twice for the same job.</li>
        </ul>
      </Section>
      <Section title="What this policy does not cover">
        <ul style={ul}>
          <li>Payments, or additional work, agreed outside the app.</li>
          <li>Work completed as quoted that you no longer want.</li>
          <li>Problems unrelated to the job.</li>
          <li>Damage to your vehicle or cargo. This is a claim against the provider's insurance (Garagekeepers coverage for repair and tire work, On-hook coverage for towing), which every provider must have on file. We will assist you in filing the claim.</li>
          <li>A part that fails after the dispute window. Please ask the provider about its parts and labor warranty before you approve the quote.</li>
        </ul>
      </Section>
      <Section title="How to open a dispute">
        <p style={{ margin: ".25rem 0" }}>Open the job in the app, select <b>Open a dispute</b>, choose the reason and describe what happened. If a dispatcher paid through a pay link, the driver may open the dispute in the app, or the dispatcher may contact {brand.supportEmail} with the receipt number.</p>
      </Section>
      <Section title="How we review a dispute">
        <ul style={ul}>
          <li>The provider's payout for the job is held until we decide.</li>
          <li>We review the job record: quotes and price changes, the timeline, chat messages, photos, the arrival check and location data.</li>
          <li>The provider is notified and may submit its response once.</li>
        </ul>
      </Section>
      <Section title="Our decision">
        <p style={{ margin: ".25rem 0" }}>We aim to decide within 5 business days. The decision is a full refund, a partial refund or no refund, with the reason, and both you and the provider see it in the app. Where the provider is at fault, the refund is recovered from the provider's payout.</p>
      </Section>
      <Section title="Your card issuer or bank">
        <p style={{ margin: ".25rem 0" }}>You may contact your card issuer or bank at any time. We recommend opening a dispute with us first, because it is usually faster.</p>
      </Section>
      <Section title="For providers">
        <p style={{ margin: ".25rem 0" }}>Providers may report a fake or abusive request from the job page. A customer who files false disputes may have their account blocked. Providers pay no sign-up or monthly fee. The {brand.name} commission on a job is deducted from the provider's payout and is shown on every quote and payout.</p>
      </Section>
      <Section title="Contact">
        <p style={{ margin: ".25rem 0" }}>For questions about this policy, contact {brand.supportEmail} with your receipt number.</p>
      </Section>
    </div>
    <p className="tiny muted" style={{ marginTop: "1rem" }}><Link to="/policy/privacy">Privacy notice</Link> · <Link to="/policy/terms">Terms of use</Link><br />{brand.name} connects you with independent providers. Each provider is responsible for its own work.</p>
  </PublicShell>;
}

const UPDATED = "December 19, 2026";
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <><h3 style={{ margin: ".6rem 0 0" }}>{title}</h3><div className="small">{children}</div></>;
}
const ul = { margin: ".25rem 0", paddingLeft: "1.1rem" };

/** L1: privacy notice. Every statement here must match what the code does; change both together. Pre-launch version, attorney review pending. */
export function PrivacyPolicy() {
  return <PublicShell>
    <h1>Privacy notice</h1>
    <p className="small muted">Effective date: {UPDATED}. This notice applies to the {brand.name} website and app. We will notify you in the app before any material change takes effect.</p>
    <div className="card stack">
      <Section title="Overview">
        <p style={{ margin: ".25rem 0" }}>{brand.name} collects only the information needed to connect you with a provider, process payment and keep the service safe. We do not sell personal data, share it for targeted advertising, or use advertising or tracking cookies. You may download or delete your data at any time from the Account page.</p>
      </Section>

      <Section title="What data we collect">
        <ul style={ul}>
          <li><b>Account information:</b> your name, mobile number and company, and, if you choose to add them, your fleet size and your dispatcher's name, phone number and email address. For business accounts, also email address, team members, business details, license, insurance documents by type with their expiry dates, and USDOT number.</li>
          <li><b>Job information:</b> the service requested, vehicle details (type, year, make, model, VIN and unit number), the problem description, photos you upload, chat messages, quotes, reviews and receipts.</li>
          <li><b>Location information:</b> the map pin and landmark you select for the vehicle and, with your device permission, your phone's location at the time you submit a request, which we use to detect fraudulent bookings. For providers, live location while traveling to a job, and the location and time recorded with arrival and vehicle photos.</li>
          <li><b>Payment information:</b> the amount, the payment method (card, Apple Pay, Google Pay or bank transfer), and the brand and last four digits. Full card and bank account numbers are handled by our payment processor; we do not receive or store them. When a dispatcher pays through a pay link, we record the name they provide.</li>
          <li><b>Pay link details:</b> the name and phone number or email address you enter when you send a pay link to a dispatcher.</li>
          <li><b>Disputes:</b> the reason and details you provide when you open a dispute, the provider's response, and our decision.</li>
          <li><b>Optional profile information:</b> ZIP code, fleet size, repair spending and preferred language (English or Spanish), collected only with your consent.</li>
          <li><b>Security information:</b> hashed device and network identifiers, sign-in records and fraud-prevention results.</li>
        </ul>
      </Section>

      <Section title="How we use your data">
        <ul style={ul}>
          <li>To send your request to nearby providers and connect you with the provider who accepts it.</li>
          <li>To process payments, issue receipts, and resolve disputes and refunds.</li>
          <li>To protect users and prevent fraud, including detecting fake accounts and bookings, deceptive links and requests to pay outside the app. Our systems review in-app chat messages for these purposes. Flagged activity is reviewed by our staff, and no account is blocked without staff review.</li>
          <li>To send sign-in codes, job updates and pay links by text message, and, for providers who opt in, urgent job alerts (see "Text messages" below).</li>
          <li>To show the app in your preferred language.</li>
          <li>To improve our service using aggregated information, such as jobs per week. We do not build advertising profiles.</li>
        </ul>
      </Section>

      <Section title="Who sees your data">
        <ul style={ul}>
          <li><b>Providers:</b> before a job is accepted, providers see only the general area, vehicle and problem. The provider who accepts the job sees your exact location, name and phone number.</li>
          <li><b>Pay link recipients:</b> the person you send a pay link to sees your first name and company, the job, the vehicle (including unit number and VIN), the provider and the price. They do not see your location or phone number.</li>
          <li><b>Disputes:</b> if you open a dispute, the provider on that job sees the reason and details you give, and both of you see our decision.</li>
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
          <li>Record of text messages sent (phone number and message): deleted after 90 days.</li>
          <li>The phone number or email address entered for a pay link: deleted 30 days after the link is created.</li>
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
        <p style={{ margin: ".25rem 0" }}>By registering with your mobile number, you agree to receive sign-in codes and messages about your jobs. When you send a pay link to a dispatcher's phone number, we send that person one text message containing the link. Providers receive automated urgent job alerts only if a business owner or dispatcher turns them on in the Account page and agrees to the text-message terms shown there; we record the time and the wording agreed to, and alerts can be turned off at any time. We do not send marketing text messages without your separate consent. Message and data rates may apply. Reply STOP to opt out or HELP for assistance.</p>
      </Section>

      <Section title="Security">
        <p style={{ margin: ".25rem 0" }}>Connections are encrypted. Sign-in and pay links use one-time codes and hashed tokens; a pay link can be paid once and expires after 24 hours. Staff access is limited by role (for example, only finance staff and the owner can change payment settings), and staff actions are logged. If a security incident affects your personal data, we will notify you as required by law.</p>
      </Section>

      <Section title="Waitlist and questions from our website">
        <p style={{ margin: ".25rem 0" }}>Before launch, our website lets you join a waitlist and ask us a question. This section applies to that information.</p>
        <ul style={ul}>
          <li><b>What we collect:</b> your name, ZIP code, email address and/or mobile number, whether you are a driver, fleet or provider, your business name and services if you are a provider, your answers to our optional poll, who invited you, and whether, when and with what wording you agreed to receive texts or emails. If you ask a question, we collect your name, the email or phone number you give us and your question. To prevent spam sign-ups we keep a one-way hashed form of your internet address.</li>
          <li><b>Why:</b> to tell you about the launch, to plan which services and areas we open first, to start provider screening, to answer your question and, if you agreed, to call you for a short interview.</li>
          <li><b>Texts and emails:</b> we send them only if you ticked the matching box. Consent to texts is not a condition of joining. Reply STOP to any text or use the unsubscribe link in any email, and we stop.</li>
          <li><b>Sharing:</b> we do not sell this information or share it for targeted advertising. We do not share mobile information with third parties for their promotional or marketing purposes. Service providers that host our website or send our messages process it for us under contract.</li>
          <li><b>Free recall check:</b> the year, make and model you type are sent to the U.S. National Highway Traffic Safety Administration (NHTSA) to look up recalls. We do not link the look-up to you.</li>
          <li><b>Website analytics:</b> if enabled, we use a cookieless analytics service that counts page views without identifying you.</li>
          <li><b>How long we keep it:</b> waitlist details are kept until 12 months after launch, and questions for 12 months, unless you ask us to delete them sooner.</li>
          <li><b>Your choices:</b> to see, correct or delete your waitlist details or question, contact {brand.supportEmail}.</li>
        </ul>
      </Section>

      <Section title="Big Earl, the AI chat on our website">
        <p style={{ margin: ".25rem 0" }}>Our website may offer "Big Earl", a chat helper run by artificial intelligence (AI). Big Earl is not a person and not a licensed mechanic. This section applies to chats with him.</p>
        <ul style={ul}>
          <li><b>Notice:</b> we tell you that chats are saved before your first message, and the chat is labeled as AI.</li>
          <li><b>What we collect:</b> the messages you type and Big Earl's answers, the language, whether you marked an answer "Not helpful", and whether the chat led to a waitlist sign-up or a question for our staff. We do not ask for your name or contact details in the chat. To limit misuse we keep a one-way hashed form of your internet address. Before saving a message or sending it to the AI service, we automatically remove anything that looks like a payment card number or Social Security number. Please do not share card numbers, passwords or other sensitive details in the chat.</li>
          <li><b>Why:</b> to answer your question, and to review answers Big Earl could not give or that were marked unhelpful so we can improve his knowledge.</li>
          <li><b>AI service:</b> your messages are sent to our AI provider, Anthropic, which processes them for us, under its commercial terms, to write the answer.</li>
          <li><b>Sharing:</b> we do not sell chats or use them for advertising, and the chat has no advertising trackers.</li>
          <li><b>How long we keep it:</b> chats are deleted automatically after 90 days.</li>
          <li><b>Your choices:</b> you can close the chat at any time. To ask us to delete a chat sooner, contact {brand.supportEmail} and tell us roughly when you chatted.</li>
        </ul>
      </Section>

      <Section title="Children">
        <p style={{ margin: ".25rem 0" }}>{brand.name} is intended for adults who operate or drive commercial vehicles. It is not directed to anyone under 18.</p>
      </Section>

      <Section title="Contact">
        <p style={{ margin: ".25rem 0" }}>For questions or privacy requests, contact {brand.supportEmail}.</p>
      </Section>
    </div>
    <p className="tiny muted" style={{ marginTop: "1rem" }}>See also: <Link to="/policy/terms">Terms of use</Link> · <Link to="/policy/disputes">Dispute & refund policy</Link></p>
  </PublicShell>;
}

/** L2: pre-launch terms of use. Short, formal, attorney review pending. */
export function TermsPage() {
  return <PublicShell>
    <h1>Terms of use</h1>
    <p className="small muted">Effective date: {UPDATED}. These are pre-launch terms for the {brand.name} website and app. Full Terms of Service will replace them before general launch, and we will notify you in the app before any material change takes effect.</p>
    <div className="card stack">
      <Section title="Overview">
        <p style={{ margin: ".25rem 0" }}>{brand.name} is a marketplace that connects truck owners, drivers and fleets with independent repair, tire and towing providers. By creating an account or using the service, you agree to these terms, our <Link to="/policy/privacy">privacy notice</Link> and our <Link to="/policy/disputes">dispute and refund policy</Link>.</p>
      </Section>
      <Section title="Our role">
        <p style={{ margin: ".25rem 0" }}>{brand.name} does not own repair shops or tow companies and does not perform repair, tire or towing work. Each provider is an independent business and is solely responsible for the work it performs, its pricing, and its compliance with applicable laws and licensing requirements.</p>
      </Section>
      <Section title="Pricing and payment">
        <ul style={ul}>
          <li>Providers set their own prices. Each quote shows the total price before you approve it. Customers pay no {brand.name} fee.</li>
          <li>Any price change requires a new quote that you approve in the app.</li>
          <li>Payments made in the app include a receipt, a job record and access to our dispute and refund policy. Payments made outside the app are not covered.</li>
          <li>Providers pay no sign-up or monthly fee. {brand.name} charges providers a commission on each job paid in the app. The commission is deducted from the provider's payout and is shown on every quote and payout.</li>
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
