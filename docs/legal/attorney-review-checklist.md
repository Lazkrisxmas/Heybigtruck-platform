# Attorney review checklist (L7)

For a US (Texas-licensed) attorney before HeyBigTruck takes real users. Prepared December 10, 2026. Each item points to the live page or code.

| # | Item | Where | Question for the attorney |
|---|---|---|---|
| 1 | Privacy notice | `/policy/privacy` (client/src/pages/public/PublicPages.tsx) | Does it meet the Texas Data Privacy and Security Act (TDPSA)? Are we a "small business" under it? Is the wording accurate under the FTC Act §5? |
| 2 | Pilot terms | `/policy/terms` | Enforceable with a click-through at sign-up? Do we need an arbitration clause or a limit of liability? Marketplace disclaimer ("we don't own the shops")? |
| 3 | Dispute & refund policy | `/policy/disputes` | Are the 7-day window and 2-business-day reply OK? Does it fit Texas Deceptive Trade Practices Act (DTPA) rules? |
| 4 | Chat scanning for phone numbers and links | server/lib/offapp.ts, Terms "Safety checks" | Is the notice in the Terms enough under federal and Texas wiretap laws (platform as a party)? |
| 5 | Fraud and risk scores (hashed device/IP), account limits | server/lib/risk.ts | Any FCRA or state rule on automated decisions? Staff review is on during the pilot. |
| 6 | Precise location (pin plus phone GPS), deleted after 90 days | Request form notice, server/lib/privacy.ts | Is consent needed for sensitive data under TDPSA? Is the notice in the form enough, or do we need a checkbox? |
| 7 | Text messages: sign-in codes and job updates | Sign-up consent line | TCPA consent wording; A2P 10DLC brand and campaign registration before Twilio goes live. |
| 8 | Account deletion and data copy | Account page, Admin > Settings > Privacy requests | Is the 45-day response time correct? How long must job and payment records be kept for tax and disputes? |
| 9 | Breach plan | docs/legal/breach-response-plan.md | Confirm the Texas §521.053 deadlines and the AG threshold. Do we need cyber insurance? |
| 10 | Service fee shown to customers (8% + $15) | server/lib/pricing.ts | All-in price display; any Texas towing fee rules (Occupations Code ch. 2308) for non-consent tows? |
| 11 | Dispatcher pay-link | `/pay/<token>` | A third party pays without an account: any money-transmitter or chargeback issue once Stripe is live? |
| 12 | Insurance requirements for providers | constants.ts `INSURANCE_TYPES` | Are GL, Garagekeepers and On-hook the right minimums? Do we need minimum limits and to be named as additional insured? |
| 13 | Entity | (not built) | US LLC (Delaware or Wyoming) with Texas foreign registration, per the Dec 4 decision. |
| 14 | Possible Texas automobile club rule for a paid tow plan (Plus) | Transp. Code 722.003 | Already open from Dec 5. |

Owner rule (Kris, 2026-12-10): no feature may require the owner to create government logins. Use public no-login data sources only.
